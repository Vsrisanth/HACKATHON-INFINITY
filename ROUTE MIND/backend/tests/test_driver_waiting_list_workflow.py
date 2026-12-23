"""
Isolated mongomock acceptance suite for Driver Registration Waiting List,
Team & Logins integration, Assign Driver eligibility, duplicate prevention,
and Pending/Approved/Rejected driver login restrictions.
Never touches live MongoDB records.
"""
import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.extensions import reset_db_for_tests, get_db
from app.config import Config
from app.authentication.security import hash_password
from app.utils.helpers import utc_now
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
        "email": "admin@drvflow.test",
        "password_hash": hash_password("AdminPass@123"),
        "role": "admin",
        "is_active": True,
        "status": "active",
        "token_version": 1,
        "created_at": now,
    })
    cid = str(db.companies.insert_one({
        "company_code": "RM-FLOW",
        "name": "Flow Logistics",
        "email": "flow@drvflow.test",
        "status": "approved",
        "plan_version": 0,
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    wid = str(db.warehouses.insert_one({
        "company_id": cid,
        "warehouse_code": "WH-1",
        "name": "Primary Depot",
        "address": "Vizag",
        "lat": 17.72,
        "lng": 83.30,
        "storage_capacity_kg": 10000,
        "status": "active",
        "created_at": now,
    }).inserted_id)
    db.users.insert_one({
        "company_id": cid,
        "name": "Manager One",
        "email": "wm@drvflow.test",
        "password_hash": hash_password("WmPass@12345"),
        "role": "warehouse_manager",
        "assigned_warehouses": [wid],
        "is_active": True,
        "status": "active",
        "token_version": 1,
        "created_at": now,
    })
    db.orders.insert_one({
        "company_id": cid,
        "order_id": "ORD-DRV-1",
        "customer_name": "Test Customer",
        "delivery_address": "MVP Colony",
        "lat": 17.74,
        "lng": 83.33,
        "weight_kg": 40,
        "category": "General goods",
        "warehouse_id": wid,
        "status": "pending",
        "created_at": now,
    })
    vid = str(db.vehicles.insert_one({
        "company_id": cid,
        "warehouse_id": wid,
        "warehouse_code": "WH-1",
        "vehicle_code": "T1",
        "vehicle_name": "Van 1",
        "registration_number": "AP39AA1111",
        "vehicle_type": "van",
        "max_weight_kg": 1000,
        "driver_id": None,
        "status": "available",
        "created_at": now,
    }).inserted_id)
    return app.test_client(), db, cid, wid, vid


def test_driver_registration_waiting_list_approval_assignment_and_login_guards(env):
    c, db, cid, wid, vid = env
    admin_hdr, _ = _login(c, "admin@drvflow.test", "AdminPass@123", company_id=cid)
    wm_hdr, _ = _login(c, "wm@drvflow.test", "WmPass@12345")

    # 1. Public driver registers -> Pending (NOT auto-approved, NO active user account)
    reg_res = c.post("/api/registrations/driver", json={
        "full_name": "Arjun Rao",
        "email": "arjun@drvflow.test",
        "mobile": "9876543210",
        "password": "DriverPass@123",
        "confirm_password": "DriverPass@123",
        "licence_number": "AP39AR12345",
        "licence_category": "HMV",
        "licence_expiry_date": "2030-12-31",
        "experience_years": 4,
    })
    assert reg_res.status_code == 201, reg_res.get_data(as_text=True)
    reg_id = reg_res.get_json()["registration"]["id"]
    assert reg_res.get_json()["registration"]["status"] == "pending_verification"
    assert db.users.find_one({"email": "arjun@drvflow.test"}) is None

    # 2. Pending driver cannot log in
    r_pend_login = c.post("/api/auth/login", json={"email": "arjun@drvflow.test", "password": "DriverPass@123"})
    assert r_pend_login.status_code == 403
    assert "pending" in r_pend_login.get_json()["error"].lower()

    # 3. WM adds another driver profile directly -> also starts pending & prevents duplicate email
    drv_create = c.post("/api/drivers", headers=wm_hdr, json={
        "name": "Kiran Kumar",
        "employee_id": "EMP-501",
        "email": "kiran@drvflow.test",
        "phone": "9000012345",
        "licence_number": "AP39KK55555",
        "licence_expiry_date": "2030-12-31",
        "warehouse_id": wid,
        "vehicle_id": vid,
    })
    assert drv_create.status_code == 201, drv_create.get_data(as_text=True)
    kiran_id = drv_create.get_json()["driver"]["id"]
    assert drv_create.get_json()["driver"]["verification_status"] == "pending"

    dup_drv = c.post("/api/drivers", headers=wm_hdr, json={
        "name": "Kiran Dup",
        "employee_id": "EMP-502",
        "email": "kiran@drvflow.test",
        "warehouse_id": wid,
    })
    assert dup_drv.status_code == 409

    # Public registration with existing driver profile email is blocked (no duplicates)
    dup_reg = c.post("/api/registrations/driver", json={
        "full_name": "Kiran Self",
        "email": "kiran@drvflow.test",
        "mobile": "9000012345",
        "password": "DriverPass@123",
        "confirm_password": "DriverPass@123",
        "licence_number": "AP39KK55555",
        "licence_expiry_date": "2030-12-31",
    })
    assert dup_reg.status_code == 409

    # 4. Both pending drivers appear in Team & Logins Waiting List (no duplicates), NOT eligible for assignment
    ov = c.get("/api/company/driver-overview", headers=admin_hdr).get_json()
    wait_emails = [x["email"] for x in ov["waiting_list"]]
    assert wait_emails.count("arjun@drvflow.test") == 1
    assert wait_emails.count("kiran@drvflow.test") == 1
    assert len(ov["approved_drivers"]) == 0
    assert c.get("/api/drivers?eligible_only=true", headers=wm_hdr).get_json()["drivers"] == []

    # 5. Creating a trip using vehicle T1 (whose default driver Kiran is still pending) does NOT silently assign Kiran
    t_draft = c.post("/api/trips", headers=wm_hdr, json={
        "warehouse_id": wid,
        "vehicle_id": vid,
        "order_ids": ["ORD-DRV-1"],
    })
    assert t_draft.status_code == 201, t_draft.get_data(as_text=True)
    assert t_draft.get_json()["trip"]["driver_id"] is None

    # 6. Admin approves Arjun from Waiting List -> moves to Approved Drivers, eligible for assignment, NO duplicates
    appr = c.post(f"/api/admin/registrations/{reg_id}/approve", headers=admin_hdr, json={
        "company_id": cid,
        "warehouse_id": wid,
        "note": "Verified documents",
    })
    assert appr.status_code == 200, appr.get_data(as_text=True)
    arjun_driver_id = appr.get_json()["driver_id"]
    assert db.drivers.count_documents({"email": "arjun@drvflow.test"}) == 1

    ov2 = c.get("/api/company/driver-overview", headers=admin_hdr).get_json()
    assert "arjun@drvflow.test" not in [x["email"] for x in ov2["waiting_list"]]
    assert "arjun@drvflow.test" in [x["email"] for x in ov2["approved_drivers"]]

    elig = c.get(f"/api/drivers?eligible_only=true&warehouse_id={wid}", headers=wm_hdr).get_json()["drivers"]
    assert [(d["id"], d["name"]) for d in elig] == [(arjun_driver_id, "Arjun Rao")]

    # 7. Assign Arjun to a new trip and verify ID & name saved and displayed
    now = utc_now()
    db.orders.insert_one({
        "company_id": cid,
        "order_id": "ORD-DRV-2",
        "customer_name": "Customer Two",
        "delivery_address": "Siripuram",
        "lat": 17.72,
        "lng": 83.31,
        "weight_kg": 30,
        "category": "General goods",
        "warehouse_id": wid,
        "status": "pending",
        "created_at": now,
    })
    t_arjun = c.post("/api/trips", headers=wm_hdr, json={
        "warehouse_id": wid,
        "driver_id": arjun_driver_id,
        "order_ids": ["ORD-DRV-2"],
    })
    assert t_arjun.status_code == 201, t_arjun.get_data(as_text=True)
    created_trip = t_arjun.get_json()["trip"]
    assert created_trip["driver_id"] == arjun_driver_id
    assert created_trip["driver"]["name"] == "Arjun Rao"

    listed_trips = c.get("/api/trips", headers=wm_hdr).get_json()["trips"]
    arjun_trip_row = next(t for t in listed_trips if t["id"] == created_trip["id"])
    assert arjun_trip_row["driver_id"] == arjun_driver_id
    assert arjun_trip_row["driver_name"] == "Arjun Rao"

    # 8. Approved driver Arjun can log in normally & access driver dashboard endpoint
    arjun_hdr, arjun_login = _login(c, "arjun@drvflow.test", "DriverPass@123")
    assert arjun_login["user"]["driver_id"] == arjun_driver_id
    assert c.get("/api/drivers/my-trip", headers=arjun_hdr).status_code == 200

    # 9. Admin rejects Arjun -> removed from approved/eligible, login blocked, session invalidated, history preserved
    rej_arjun = c.post(f"/api/drivers/{arjun_driver_id}/verify", headers=admin_hdr, json={
        "status": "rejected",
        "reason": "Document mismatch",
    })
    assert rej_arjun.status_code == 200
    assert c.get("/api/drivers/my-trip", headers=arjun_hdr).status_code in (401, 403)
    r_rej_login = c.post("/api/auth/login", json={"email": "arjun@drvflow.test", "password": "DriverPass@123"})
    assert r_rej_login.status_code == 403
    assert "reject" in r_rej_login.get_json()["error"].lower()
    assert db.registration_requests.find_one({"_id": db.registration_requests.find_one({"email": "arjun@drvflow.test"})["_id"]})["status"] == "rejected"

    ov3 = c.get("/api/company/driver-overview", headers=admin_hdr).get_json()
    assert "arjun@drvflow.test" not in [x["email"] for x in ov3["approved_drivers"]]
    assert "arjun@drvflow.test" in [x["email"] for x in ov3["rejected_drivers"]]
    assert c.get("/api/drivers?eligible_only=true", headers=wm_hdr).get_json()["drivers"] == []

    # 10. Rejecting a pending registration preserves registration history and blocks login
    reg2 = c.post("/api/registrations/driver", json={
        "full_name": "Vikram Das",
        "email": "vikram@drvflow.test",
        "mobile": "9111122222",
        "password": "DriverPass@123",
        "confirm_password": "DriverPass@123",
        "licence_number": "AP39VD99999",
        "licence_expiry_date": "2030-12-31",
    })
    assert reg2.status_code == 201
    reg2_id = reg2.get_json()["registration"]["id"]
    assert c.post(f"/api/admin/registrations/{reg2_id}/reject", headers=admin_hdr, json={"reason": "Blurry ID"}).status_code == 200
    r_vikram = c.post("/api/auth/login", json={"email": "vikram@drvflow.test", "password": "DriverPass@123"})
    assert r_vikram.status_code == 403
    assert "rejected" in r_vikram.get_json()["error"].lower()
    assert "Blurry ID" in r_vikram.get_json()["error"]
    assert db.registration_requests.find_one({"email": "vikram@drvflow.test"})["review_note"] == "Blurry ID"

    # Admin verifies Kiran's profile directly -> appears in approved_drivers and eligible dropdown
    assert c.post(f"/api/drivers/{kiran_id}/verify", headers=admin_hdr, json={"status": "verified"}).status_code == 200
    elig2 = c.get(f"/api/drivers?eligible_only=true&warehouse_id={wid}", headers=wm_hdr).get_json()["drivers"]
    assert [(d["id"], d["name"]) for d in elig2] == [(kiran_id, "Kiran Kumar")]
