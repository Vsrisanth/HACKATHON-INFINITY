"""
Isolated mongomock tests for Admin <-> Warehouse Manager warehouse synchronization,
explicit manager assignment, multi-manager scoping, cross-company isolation,
and dangling-assignment cleanup on delete.
Never touches live MongoDB or Railway records.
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
        "email": "admin@whsync.test",
        "password_hash": hash_password("AdminPass@123"),
        "role": "admin",
        "is_active": True,
        "token_version": 1,
        "created_at": now,
    })

    cid_a = str(db.companies.insert_one({
        "company_code": "RM-A",
        "name": "Company A",
        "email": "a@whsync.test",
        "status": "approved",
        "created_at": now,
        "updated_at": now,
    }).inserted_id)
    cid_b = str(db.companies.insert_one({
        "company_code": "RM-B",
        "name": "Company B",
        "email": "b@whsync.test",
        "status": "approved",
        "created_at": now,
        "updated_at": now,
    }).inserted_id)

    wh1_id = str(db.warehouses.insert_one({
        "company_id": cid_a,
        "warehouse_code": "WH-1",
        "name": "Hub One",
        "lat": 17.70,
        "lng": 83.20,
        "storage_capacity_kg": 10000.0,
        "status": "active",
        "created_at": now,
    }).inserted_id)
    wm1_id = str(db.users.insert_one({
        "company_id": cid_a,
        "name": "WM One",
        "email": "wm1@whsync.test",
        "password_hash": hash_password("WmPass@123"),
        "role": "warehouse_manager",
        "assigned_warehouses": [wh1_id],
        "is_active": True,
        "token_version": 1,
        "created_at": now,
    }).inserted_id)
    wmb_id = str(db.users.insert_one({
        "company_id": cid_b,
        "name": "WM B",
        "email": "wmb@whsync.test",
        "password_hash": hash_password("WmPass@123"),
        "role": "warehouse_manager",
        "assigned_warehouses": [],
        "is_active": True,
        "token_version": 1,
        "created_at": now,
    }).inserted_id)

    client = app.test_client()
    return {
        "client": client,
        "db": db,
        "cid_a": cid_a,
        "cid_b": cid_b,
        "wh1_id": wh1_id,
        "wm1_id": wm1_id,
        "wmb_id": wmb_id,
        "admin_a": _login(client, "admin@whsync.test", "AdminPass@123", cid_a),
        "wm1": _login(client, "wm1@whsync.test", "WmPass@123"),
        "wmb": _login(client, "wmb@whsync.test", "WmPass@123"),
    }


def test_sole_manager_sees_newly_created_warehouse_and_explicit_multi_manager_scoping(world):
    c, db = world["client"], world["db"]

    # 1. Company A has 1 active WM; Admin creates WH-2 omitting assigned_manager_ids -> auto-assigned to WM1
    r2 = c.post("/api/warehouses", headers=world["admin_a"], json={
        "warehouse_code": "WH-2",
        "name": "Sheela Nagar Hub",
        "lat": 17.72,
        "lng": 83.22,
        "storage_capacity_kg": 8000,
    })
    assert r2.status_code == 201, r2.get_data(as_text=True)
    wh2 = r2.get_json()["warehouse"]
    assert wh2["company_id"] == world["cid_a"]
    assert wh2["assigned_manager_ids"] == [world["wm1_id"]]

    wm1_whs = c.get("/api/warehouses", headers=world["wm1"]).get_json()["warehouses"]
    assert {w["warehouse_code"] for w in wm1_whs} == {"WH-1", "WH-2"}

    # Company B's WM never sees Company A's warehouses
    assert c.get("/api/warehouses", headers=world["wmb"]).get_json()["warehouses"] == []

    # Cross-company manager assignment rejected (400)
    r_bad = c.post("/api/warehouses", headers=world["admin_a"], json={
        "warehouse_code": "WH-BAD",
        "name": "Bad Hub",
        "lat": 17.73,
        "lng": 83.23,
        "assigned_manager_ids": [world["wmb_id"]],
    })
    assert r_bad.status_code == 400

    # 2. Add a second WM to Company A -> explicit assignment scopes visibility cleanly
    wm2_res = c.post("/api/company/users", headers=world["admin_a"], json={
        "name": "WM Two",
        "email": "wm2@whsync.test",
        "password": "WmPass@123",
        "role": "warehouse_manager",
        "assigned_warehouses": [],
    })
    assert wm2_res.status_code == 201
    wm2_id = wm2_res.get_json()["user"]["id"]
    wm2_h = _login(c, "wm2@whsync.test", "WmPass@123")

    r3 = c.post("/api/warehouses", headers=world["admin_a"], json={
        "warehouse_code": "WH-3",
        "name": "IT SEZ Hub",
        "lat": 17.79,
        "lng": 83.35,
        "assigned_manager_ids": [world["wm1_id"]],
    })
    assert r3.status_code == 201
    wh3_id = r3.get_json()["warehouse"]["id"]

    assert "WH-3" in {w["warehouse_code"] for w in c.get("/api/warehouses", headers=world["wm1"]).get_json()["warehouses"]}
    assert c.get("/api/warehouses", headers=wm2_h).get_json()["warehouses"] == []

    # 3. Non-admin WM cannot change assigned_manager_ids (403)
    assert c.put(f"/api/warehouses/{wh3_id}", headers=world["wm1"], json={
        "assigned_manager_ids": [wm2_id],
    }).status_code == 403

    # 4. Admin reassigns WH-3 to WM2 -> immediately updates both managers' views
    r_upd = c.put(f"/api/warehouses/{wh3_id}", headers=world["admin_a"], json={
        "assigned_manager_ids": [wm2_id],
    })
    assert r_upd.status_code == 200
    assert r_upd.get_json()["warehouse"]["assigned_manager_ids"] == [wm2_id]
    assert "WH-3" not in {w["warehouse_code"] for w in c.get("/api/warehouses", headers=world["wm1"]).get_json()["warehouses"]}
    assert {w["warehouse_code"] for w in c.get("/api/warehouses", headers=wm2_h).get_json()["warehouses"]} == {"WH-3"}

    # 5. Deleting WH-3 removes dangling ID from WM2's assigned_warehouses
    assert c.delete(f"/api/warehouses/{wh3_id}", headers=world["admin_a"]).status_code == 200
    wm2_doc = db.users.find_one({"_id": to_object_id(wm2_id)})
    assert wh3_id not in (wm2_doc.get("assigned_warehouses") or [])
