"""
Isolated mongomock regression tests for vehicle status synchronization
across pre-delivery and post-delivery inspections, WM physical check,
submit-vehicle ordering, WM receipt, Admin trip closure, and operational holds.
Never touches live MongoDB records.
"""
import io
import os
import sys
import pytest
from PIL import Image

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.extensions import reset_db_for_tests, get_db
from app.config import Config
from app.authentication.security import hash_password
from app.utils.helpers import utc_now, to_object_id
from app.utils.security_utils import reset_rate_limits_for_tests


def _jpeg_file(name="photo.jpg"):
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (40, 120, 80)).save(buf, format="JPEG")
    buf.seek(0)
    return (buf, name)


def _login(client, email, password, company_id=None):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.get_data(as_text=True)
    d = r.get_json()
    h = {"Authorization": f"Bearer {d['token']}", "X-CSRF-Token": d["csrf_token"]}
    if company_id:
        h["X-Company-Id"] = company_id
    return h


@pytest.fixture()
def world():
    reset_rate_limits_for_tests()
    Config.IS_PRODUCTION = False
    Config.USE_MOCK_DB = True
    reset_db_for_tests()
    app = create_app({"TESTING": True})
    db = get_db()
    now = utc_now()

    db.users.insert_one({
        "name": "Central Admin",
        "email": "admin@insp.test",
        "password_hash": hash_password("AdminPass@123"),
        "role": "admin",
        "is_active": True,
        "status": "active",
        "token_version": 1,
        "created_at": now,
    })
    cid = str(db.companies.insert_one({
        "company_code": "RM-INSP",
        "name": "Inspection Sync Logistics",
        "email": "ops@insp.test",
        "status": "approved",
        "plan_version": 0,
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    wid = str(db.warehouses.insert_one({
        "company_id": cid,
        "warehouse_code": "WH-1",
        "name": "Main Depot",
        "locality": "Vadapalem",
        "latitude": 16.95,
        "longitude": 82.22,
        "status": "active",
        "created_at": now,
    }).inserted_id)
    db.users.insert_one({
        "company_id": cid,
        "name": "Warehouse Mgr",
        "email": "wm@insp.test",
        "password_hash": hash_password("WmPass@123"),
        "role": "warehouse_manager",
        "assigned_warehouses": [wid],
        "is_active": True,
        "status": "active",
        "token_version": 1,
        "created_at": now,
    })

    t1_id = str(db.vehicles.insert_one({
        "company_id": cid,
        "vehicle_code": "T1",
        "vehicle_name": "Truck T1",
        "registration_number": "AP-01-T1",
        "vehicle_type": "van",
        "ownership_type": "company_owned",
        "max_weight_kg": 800.0,
        "warehouse_id": wid,
        "warehouse_code": "WH-1",
        "driver_id": None,
        "status": "available",
        "inspection_status": "pending",
        "created_at": now,
        "updated_at": now,
    }).inserted_id)

    drv_id = str(db.drivers.insert_one({
        "company_id": cid,
        "driver_code": "EMP-001",
        "name": "Test Driver",
        "email": "driver@insp.test",
        "phone": "9000000001",
        "warehouse_id": wid,
        "licence_number": "DL-TEST-01",
        "licence_expiry": "2030-12-31",
        "verification_status": "verified",
        "availability": "assigned",
        "created_at": now,
    }).inserted_id)
    t2_id = str(db.vehicles.insert_one({
        "company_id": cid,
        "vehicle_code": "T2",
        "vehicle_name": "Truck T2",
        "registration_number": "AP-01-T2",
        "vehicle_type": "van",
        "ownership_type": "company_owned",
        "max_weight_kg": 800.0,
        "warehouse_id": wid,
        "warehouse_code": "WH-1",
        "driver_id": drv_id,
        "status": "awaiting_inspection",
        "inspection_status": "pending",
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    db.drivers.update_one({"_id": to_object_id(drv_id)}, {"$set": {"vehicle_id": t2_id}})
    db.users.insert_one({
        "company_id": cid,
        "name": "Test Driver",
        "email": "driver@insp.test",
        "password_hash": hash_password("DrvPass@123"),
        "role": "driver",
        "driver_id": drv_id,
        "assigned_warehouses": [wid],
        "is_active": True,
        "status": "active",
        "token_version": 1,
        "created_at": now,
    })

    client = app.test_client()
    return {
        "client": client,
        "db": db,
        "cid": cid,
        "wid": wid,
        "drv_id": drv_id,
        "t1_id": t1_id,
        "t2_id": t2_id,
        "admin_h": _login(client, "admin@insp.test", "AdminPass@123", cid),
        "wm_h": _login(client, "wm@insp.test", "WmPass@123", cid),
        "drv_h": _login(client, "driver@insp.test", "DrvPass@123", cid),
    }


def test_post_inspection_lifecycle_transitions_without_blockers(world):
    c, db = world["client"], world["db"]

    # 1. Driver submits post_delivery inspection -> vehicle status becomes under_review
    r_sub = c.post("/api/inspections", data={
        "vehicle_id": "T2",
        "stage": "post_delivery",
        "odometer_km": "12000",
        "condition": "good",
        "action": "submit",
        "photos": [_jpeg_file("post_front.jpg")],
        "photo_labels": ["front_view"],
    }, headers=world["drv_h"], content_type="multipart/form-data")
    assert r_sub.status_code == 201, r_sub.get_data(as_text=True)
    insp_id = r_sub.get_json()["inspection"]["id"]
    assert r_sub.get_json()["vehicle_status"] == "under_review"
    assert db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})["status"] == "under_review"

    # 2. WM submits physical checklist -> stays under_review, inspection_status becomes under_review
    r_wm = c.patch(f"/api/inspections/{insp_id}/wm-check", json={
        "brakes_ok": True, "tyres_ok": True, "lights_ok": True,
        "cargo_securing_ok": True, "cleanliness_ok": True,
        "observations": "Clean return.", "recommendation": "approve",
    }, headers=world["wm_h"])
    assert r_wm.status_code == 200
    t2 = db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})
    assert t2["status"] == "under_review"
    assert t2["inspection_status"] == "under_review"

    # 3. Admin requests corrections -> awaiting_inspection
    r_corr = c.patch(f"/api/inspections/{insp_id}/verify", json={
        "status": "needs_corrections", "reason": "Add rear photo",
    }, headers=world["admin_h"])
    assert r_corr.status_code == 200
    assert r_corr.get_json()["vehicle_status"] == "awaiting_inspection"
    assert db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})["status"] == "awaiting_inspection"

    # 4. Driver resubmits -> under_review
    r_re = c.put(f"/api/inspections/{insp_id}", data={
        "action": "submit",
        "photos": [_jpeg_file("post_rear.jpg")],
        "photo_labels": ["rear_view"],
    }, headers=world["drv_h"], content_type="multipart/form-data")
    assert r_re.status_code == 200
    assert db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})["status"] == "under_review"

    # 5. Admin rejects -> inspection_rejected (and blocks dispatch!)
    r_rej = c.patch(f"/api/inspections/{insp_id}/verify", json={
        "status": "rejected", "reason": "Tyre puncture found",
    }, headers=world["admin_h"])
    assert r_rej.status_code == 200
    t2 = db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})
    assert t2["status"] == "inspection_rejected"
    assert t2["inspection_status"] == "rejected"

    route_id = str(db.routes.insert_one({
        "company_id": world["cid"],
        "warehouse_id": world["wid"],
        "vehicle_id": world["t2_id"],
        "vehicle_code": "T2",
        "driver_id": world["drv_id"],
        "assigned_weight_kg": 100.0,
        "stop_count": 1,
        "stops": [{"order_id": "ORD-X"}],
        "status": "planned",
        "created_at": utc_now(),
    }).inserted_id)
    r_dsp = c.post(f"/api/routes/{route_id}/dispatch", json={}, headers=world["admin_h"])
    assert r_dsp.status_code in (400, 409)

    # 6. Driver resubmits fixed vehicle & Admin approves -> available! (T1 untouched!)
    assert c.put(f"/api/inspections/{insp_id}", data={"action": "submit"}, headers=world["drv_h"], content_type="multipart/form-data").status_code == 200
    r_ok = c.patch(f"/api/inspections/{insp_id}/verify", json={
        "status": "approved", "notes": "Tyre replaced and verified",
    }, headers=world["admin_h"])
    assert r_ok.status_code == 200
    assert r_ok.get_json()["vehicle_status"] == "available"
    assert r_ok.get_json()["availability_blockers"] == []
    t2 = db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})
    assert t2["status"] == "available"
    assert t2["inspection_status"] == "approved"
    # T1 untouched
    t1 = db.vehicles.find_one({"_id": to_object_id(world["t1_id"])})
    assert t1["status"] == "available" and t1["inspection_status"] == "pending"


def test_post_approval_before_submit_vehicle_respects_closure_gates(world):
    c, db = world["client"], world["db"]
    now = utc_now()

    # Active trip returning_to_warehouse on T2
    route_id = str(db.routes.insert_one({
        "company_id": world["cid"],
        "warehouse_id": world["wid"],
        "vehicle_id": world["t2_id"],
        "vehicle_code": "T2",
        "driver_id": world["drv_id"],
        "status": "in_transit",
        "created_at": now,
    }).inserted_id)
    trip_id = str(db.trips.insert_one({
        "company_id": world["cid"],
        "trip_code": "TRP-TEST-001",
        "warehouse_id": world["wid"],
        "vehicle_id": world["t2_id"],
        "driver_id": world["drv_id"],
        "route_id": route_id,
        "order_ids": [],
        "status": "returning_to_warehouse",
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    db.routes.update_one({"_id": to_object_id(route_id)}, {"$set": {"trip_id": trip_id}})
    db.vehicles.update_one({"_id": to_object_id(world["t2_id"])}, {"$set": {"status": "returning", "current_trip_id": trip_id}})

    # Driver submits post-trip inspection and Admin approves it BEFORE submit-vehicle
    r_post = c.post("/api/inspections", data={
        "vehicle_id": "T2",
        "trip_id": trip_id,
        "stage": "post_delivery",
        "odometer_km": "35558",
        "condition": "good",
        "action": "submit",
        "photos": [_jpeg_file("cargo.jpg")],
        "photo_labels": ["cargo_compartment"],
    }, headers=world["drv_h"], content_type="multipart/form-data")
    assert r_post.status_code == 201
    insp_id = r_post.get_json()["inspection"]["id"]

    r_ok = c.patch(f"/api/inspections/{insp_id}/verify", json={"status": "approved", "notes": "Verified"}, headers=world["admin_h"])
    assert r_ok.status_code == 200
    assert r_ok.get_json()["vehicle_status"] == "returning"
    assert r_ok.get_json()["availability_blockers"]

    # Driver clicks Submit Vehicle AFTER inspection was already approved -> must NOT revert to awaiting_inspection!
    r_sv = c.post(f"/api/trips/{trip_id}/submit-vehicle", json={"odometer_km": 35558, "remarks": "Delivered"}, headers=world["drv_h"])
    assert r_sv.status_code == 200
    assert r_sv.get_json()["vehicle_status"] == "under_review"

    v_list = c.get("/api/vehicles", headers=world["admin_h"]).get_json()["vehicles"]
    t2_api = next(v for v in v_list if v["vehicle_code"] == "T2")
    assert t2_api["status"] == "under_review"
    assert t2_api["inspection_status"] == "approved"
    assert t2_api["latest_post_inspection_status"] == "approved"
    assert any("Warehouse Manager" in b for b in t2_api["availability_blockers"])
    assert any("Admin final trip closure" in b for b in t2_api["availability_blockers"])

    # WM confirms physical receipt -> still non-available until Admin closes trip
    assert c.post(f"/api/trips/{trip_id}/wm-receive-vehicle", json={"notes": "Received ok", "defects_found": False}, headers=world["wm_h"]).status_code == 200
    v_list2 = c.get("/api/vehicles", headers=world["admin_h"]).get_json()["vehicles"]
    t2_api2 = next(v for v in v_list2 if v["vehicle_code"] == "T2")
    assert t2_api2["status"] == "under_review"
    assert not any("Warehouse Manager" in b for b in t2_api2["availability_blockers"])
    assert any("Admin final trip closure" in b for b in t2_api2["availability_blockers"])

    # Admin closes trip -> vehicle transitions cleanly to available with zero blockers!
    r_cl = c.post(f"/api/trips/{trip_id}/admin-close", json={"notes": "Closed"}, headers=world["admin_h"])
    assert r_cl.status_code == 200
    assert r_cl.get_json()["vehicle_status"] == "available"
    v_list3 = c.get("/api/vehicles", headers=world["admin_h"]).get_json()["vehicles"]
    t2_api3 = next(v for v in v_list3 if v["vehicle_code"] == "T2")
    assert t2_api3["status"] == "available"
    assert t2_api3["availability_blockers"] == []


def test_unresolved_breakdown_and_rejected_post_inspection_prevent_available(world):
    c, db = world["client"], world["db"]
    now = utc_now()

    # Open breakdown on T2 must block transitioning to available on inspection approval
    db.vehicles.update_one({"_id": to_object_id(world["t2_id"])}, {"$set": {"status": "breakdown"}})
    db.breakdowns.insert_one({
        "company_id": world["cid"],
        "vehicle_id": world["t2_id"],
        "resolved": False,
        "created_at": now,
    })
    r_post = c.post("/api/inspections", data={
        "vehicle_id": "T2",
        "stage": "post_delivery",
        "action": "submit",
        "photos": [_jpeg_file("brk.jpg")],
        "photo_labels": ["front_view"],
    }, headers=world["drv_h"], content_type="multipart/form-data")
    assert r_post.status_code == 201
    insp_id = r_post.get_json()["inspection"]["id"]

    r_ok = c.patch(f"/api/inspections/{insp_id}/verify", json={"status": "approved", "notes": "Photos ok"}, headers=world["admin_h"])
    assert r_ok.status_code == 200
    assert r_ok.get_json()["vehicle_status"] == "breakdown"
    assert any("breakdown" in b.lower() for b in r_ok.get_json()["availability_blockers"])
    assert db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})["status"] == "breakdown"

    # Also test rejected post-inspection blocks admin-close from marking vehicle available
    trip_id = str(db.trips.insert_one({
        "company_id": world["cid"],
        "trip_code": "TRP-REJ-001",
        "warehouse_id": world["wid"],
        "vehicle_id": world["t2_id"],
        "driver_id": world["drv_id"],
        "order_ids": [],
        "status": "awaiting_final_inspection",
        "created_at": now,
    }).inserted_id)
    db.vehicle_returns.insert_one({
        "company_id": world["cid"],
        "trip_id": trip_id,
        "wm_received": True,
        "defects_found": False,
        "admin_final_approved": False,
    })
    db.vehicle_inspections.insert_one({
        "company_id": world["cid"],
        "vehicle_id": "T2",
        "vehicle_doc_id": world["t2_id"],
        "trip_id": trip_id,
        "stage": "post_delivery",
        "verification_status": "rejected",
        "verified": False,
        "safety_hold": False,
        "created_at": now,
        "updated_at": now,
    })
    r_cl = c.post(f"/api/trips/{trip_id}/admin-close", json={"notes": "Close record"}, headers=world["admin_h"])
    assert r_cl.status_code == 200
    assert r_cl.get_json()["vehicle_status"] == "inspection_rejected"
    assert db.vehicles.find_one({"_id": to_object_id(world["t2_id"])})["status"] == "inspection_rejected"
