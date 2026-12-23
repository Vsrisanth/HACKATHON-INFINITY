"""
Isolated end-to-end mongomock test reproducing the exact Driver Login Linking,
T1/T2 Dispatch Verification mismatch, Fix Assignment (reassign), Workspace Setup 8/8,
and Driver Dashboard synchronization workflow. Never touches live MongoDB records.
"""
import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.extensions import reset_db_for_tests, get_db
from app.config import Config
from app.authentication.security import hash_password
from app.utils.helpers import utc_now, to_object_id
from app.utils.security_utils import reset_rate_limits_for_tests


def _login(client, email, password, company_id=None):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.get_data(as_text=True)
    d = r.get_json()
    h = {"Authorization": f"Bearer {d['token']}", "X-CSRF-Token": d["csrf_token"]}
    if company_id:
        h["X-Company-Id"] = company_id
    return h, d


@pytest.fixture()
def env():
    reset_rate_limits_for_tests()
    Config.IS_PRODUCTION = False
    Config.USE_MOCK_DB = True
    reset_db_for_tests()
    app = create_app({"TESTING": True})
    db = get_db()
    now = utc_now()

    db.users.insert_one({
        "name": "Central Admin",
        "email": "admin@e2e.test",
        "password_hash": hash_password("AdminPass@123"),
        "role": "admin",
        "is_active": True,
        "token_version": 1,
        "created_at": now,
    })
    cid = str(db.companies.insert_one({
        "company_code": "RM-E2E",
        "name": "E2E Logistics",
        "email": "e2e@e2e.test",
        "status": "approved",
        "plan_version": 0,
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    wid = str(db.warehouses.insert_one({
        "company_id": cid,
        "warehouse_code": "WH-1",
        "name": "WAREHOUSE-1",
        "address": "Vizag",
        "lat": 17.777459,
        "lng": 83.375225,
        "storage_capacity_kg": 10000,
        "status": "active",
        "created_at": now,
    }).inserted_id)
    db.users.insert_one({
        "company_id": cid,
        "name": "WM One",
        "email": "wm@e2e.test",
        "password_hash": hash_password("WmPass@12345"),
        "role": "warehouse_manager",
        "assigned_warehouses": [wid],
        "is_active": True,
        "token_version": 1,
        "created_at": now,
    })
    # Disable inspection requirement in this isolated test to focus on dispatch & linking lifecycle
    db.platform_settings.update_one(
        {"_id": "global"},
        {"$set": {"require_inspection_for_start": False, "require_post_trip_inspection": False, "require_verified_driver_for_dispatch": True}},
        upsert=True,
    )
    return app.test_client(), db, cid, wid


def test_full_linking_mismatch_reassign_dispatch_and_setup_8_of_8(env):
    c, db, cid, wid = env
    admin_hdr, _ = _login(c, "admin@e2e.test", "AdminPass@123", company_id=cid)
    wm_hdr, _ = _login(c, "wm@e2e.test", "WmPass@12345")

    # 1. Add T1 and T2 vehicles
    v1 = c.post("/api/vehicles", headers=wm_hdr, json={
        "vehicle_code": "T1", "registration_number": "AP39T1001", "max_weight_kg": 800, "warehouse_id": wid,
    }).get_json()["vehicle"]
    v2 = c.post("/api/vehicles", headers=wm_hdr, json={
        "vehicle_code": "T2", "registration_number": "AP39T2002", "max_weight_kg": 800, "warehouse_id": wid,
    }).get_json()["vehicle"]

    # 2. Add driver profile linked to T1 (pending initially) -> approve -> login NOT linked yet
    drv = c.post("/api/drivers", headers=wm_hdr, json={
        "name": "Driver One", "employee_id": "EMP-001", "email": "drv1@e2e.test",
        "phone": "9000000001", "licence_number": "AP39LIC001", "licence_expiry_date": "2029-12-31",
        "warehouse_id": wid, "vehicle_id": v1["id"],
    }).get_json()["driver"]
    assert drv["verification_status"] == "pending"

    # Cannot link login before approval
    pre_link = c.post("/api/company/users", headers=admin_hdr, json={
        "name": "Driver One", "email": "drv1@e2e.test", "password": "DriverPass@123",
        "role": "driver", "driver_id": drv["id"],
    })
    assert pre_link.status_code == 409

    # Approve driver
    assert c.post(f"/api/drivers/{drv['id']}/verify", headers=admin_hdr, json={"status": "verified"}).status_code == 200

    # Link driver login (bidirectional sync users.driver_id <-> drivers.user_id)
    link_res = c.post("/api/company/users", headers=admin_hdr, json={
        "name": "Driver One", "email": "drv1@e2e.test", "password": "DriverPass@123",
        "role": "driver", "driver_id": drv["id"],
    })
    assert link_res.status_code == 201, link_res.get_data(as_text=True)
    user_id = link_res.get_json()["user"]["id"]
    assert db.drivers.find_one({"_id": to_object_id(drv["id"])})["user_id"] == user_id
    assert db.users.find_one({"_id": to_object_id(user_id)})["driver_id"] == drv["id"]

    # Duplicate link blocked
    dup_link = c.post("/api/company/users", headers=admin_hdr, json={
        "name": "Driver Dup", "email": "drvdup@e2e.test", "password": "DriverPass@123",
        "role": "driver", "driver_id": drv["id"],
    })
    assert dup_link.status_code == 409

    # Driver can log in immediately
    drv_hdr, drv_login = _login(c, "drv1@e2e.test", "DriverPass@123")
    assert drv_login["user"]["driver_id"] == drv["id"]

    # 3. Create 2 orders + draft trip on T1 with Driver One + optimize (use_osrm=False for offline determinism)
    assert c.post("/api/orders", headers=wm_hdr, json={
        "order_id": "ORD-001", "customer_name": "A", "delivery_address": "Addr A",
        "lat": 17.740138, "lng": 83.338878, "weight_kg": 65, "category": "Groceries", "warehouse_id": wid,
    }).status_code == 201
    assert c.post("/api/orders", headers=wm_hdr, json={
        "order_id": "ORD-002", "customer_name": "B", "delivery_address": "Addr B",
        "lat": 17.734072, "lng": 83.318095, "weight_kg": 90, "category": "Food products", "warehouse_id": wid,
    }).status_code == 201

    trip = c.post("/api/trips", headers=wm_hdr, json={
        "warehouse_id": wid, "vehicle_id": v1["id"], "driver_id": drv["id"],
        "order_ids": ["ORD-001", "ORD-002"], "objective": "min_distance",
    }).get_json()["trip"]

    opt = c.post("/api/optimize", headers=wm_hdr, json={
        "objective": "min_distance", "use_osrm": False, "persist": True,
    })
    assert opt.status_code == 200, opt.get_data(as_text=True)

    # Setup should be 7/8 (everything except Dispatch verified routes)
    setup_pre = c.get("/api/company/setup-status", headers=admin_hdr).get_json()
    assert setup_pre["complete_count"] == 7 and setup_pre["total_steps"] == 8
    steps_map = {s["key"]: s["done"] for s in setup_pre["steps"]}
    assert steps_map["users"] is True and steps_map["dispatch"] is False

    # 4. Simulate exact legacy mismatch (route on T2 carrying Driver One who is linked to T1)
    route_doc = db.routes.find_one({"company_id": cid, "status": "planned"})
    rid = str(route_doc["_id"])
    db.routes.update_one(
        {"_id": route_doc["_id"]},
        {"$set": {"vehicle_id": v2["id"], "vehicle_code": "T2", "driver_id": drv["id"], "driver_name": "Driver One"}},
    )
    # GET /api/routes surfaces validation_issues proactively
    listed = c.get("/api/routes", headers=wm_hdr).get_json()["routes"]
    assert listed[0]["driver_login_linked"] is True
    assert any("T1" in m and "T2" in m for m in listed[0]["validation_issues"])

    # Dispatch MUST fail with actionable error naming T1 & T2
    d_fail = c.post("/api/routes/dispatch-all", headers=wm_hdr)
    assert d_fail.status_code == 409
    errs = d_fail.get_json()["errors"]
    assert any("T1" in e and "T2" in e and "Driver One" in e for e in errs)

    # 5. Reassign route back to T1 via /api/routes/<id>/reassign -> resolves mismatch cleanly
    reass = c.post(f"/api/routes/{rid}/reassign", headers=wm_hdr, json={
        "vehicle_id": v1["id"], "driver_id": drv["id"],
    })
    assert reass.status_code == 200, reass.get_data(as_text=True)
    listed2 = c.get("/api/routes", headers=wm_hdr).get_json()["routes"]
    assert listed2[0]["vehicle_code"] == "T1"
    assert listed2[0]["validation_issues"] == []

    # 6. Dispatch succeeds atomically, prevents duplicate dispatch, syncs trip & orders & 8/8 setup
    d_ok = c.post("/api/routes/dispatch-all", headers=wm_hdr)
    assert d_ok.status_code == 200, d_ok.get_data(as_text=True)
    assert d_ok.get_json()["dispatched_count"] == 1

    # Duplicate dispatch blocked
    d_dup = c.post(f"/api/routes/{rid}/dispatch", headers=wm_hdr)
    assert d_dup.status_code in (400, 409)

    assert db.routes.find_one({"_id": route_doc["_id"]})["status"] == "dispatched"
    assert db.trips.find_one({"_id": to_object_id(trip["id"])})["status"] == "dispatched"
    assert db.vehicles.find_one({"_id": to_object_id(v1["id"])})["status"] == "on_delivery"
    assert db.orders.count_documents({"company_id": cid, "status": "dispatched"}) == 2

    setup_post = c.get("/api/company/setup-status", headers=admin_hdr).get_json()
    assert setup_post["complete_count"] == 8 and setup_post["total_steps"] == 8

    # 7. Driver Dashboard sees dispatched route, starts trip, marks both orders delivered, closes trip
    my_trip = c.get("/api/drivers/my-trip", headers=drv_hdr).get_json()
    assert my_trip["route"]["id"] == rid
    assert my_trip["vehicle"]["vehicle_code"] == "T1"
    assert c.post(f"/api/drivers/trip/{rid}/start", headers=drv_hdr).status_code == 200
    assert c.post(f"/api/drivers/trip/{rid}/stops/ORD-001/status", headers=drv_hdr, json={"status": "delivered"}).status_code == 200
    assert c.post(f"/api/drivers/trip/{rid}/stops/ORD-002/status", headers=drv_hdr, json={"status": "delivered"}).status_code == 200
    assert c.post(f"/api/drivers/trip/{rid}/confirm-return", headers=drv_hdr).status_code == 200
    assert c.post(f"/api/drivers/trip/{rid}/complete", headers=drv_hdr).status_code == 200
    assert db.orders.count_documents({"company_id": cid, "status": "delivered"}) == 2
    assert db.routes.find_one({"_id": route_doc["_id"]})["status"] == "completed"
