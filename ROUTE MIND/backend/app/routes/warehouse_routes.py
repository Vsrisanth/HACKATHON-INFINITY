from flask import Blueprint, request, jsonify, g
from pymongo.errors import DuplicateKeyError
from app.extensions import get_db
from app.middleware.auth import require_roles, log_activity, push_notification, get_allowed_warehouse_ids
from app.utils.helpers import (
    serialize_doc,
    to_object_id,
    utc_now,
    is_valid_coord,
    make_geojson_point,
    safe_float,
    safe_ratio_pct,
)

warehouse_bp = Blueprint("warehouses", __name__, url_prefix="/api/warehouses")


def _enrich_warehouse(db, w: dict, cid: str) -> dict:
    wid = str(w["_id"])
    vehicles = list(db.vehicles.find({"company_id": cid, "warehouse_id": wid}))
    drivers = list(db.drivers.find({"company_id": cid, "warehouse_id": wid}))
    pending_orders = db.orders.count_documents({
        "company_id": cid,
        "status": {"$in": ["pending", "approved", "ready_for_dispatch", "assigned"]},
        "$or": [{"assigned_warehouse_id": wid}, {"eligible_warehouses": wid}],
    })
    assigned_weight = sum(
        float(o.get("weight_kg", 0) or 0)
        for o in db.orders.find({"company_id": cid, "assigned_warehouse_id": wid, "status": {"$in": ["assigned", "dispatched", "in_transit"]}})
    )
    cap = float(w.get("storage_capacity_kg", 0) or 0)
    managers = [
        {"id": str(u["_id"]), "name": u.get("name"), "email": u.get("email")}
        for u in db.users.find({"company_id": cid, "role": "warehouse_manager", "assigned_warehouses": wid})
    ]
    doc = serialize_doc(w)
    doc.update({
        "vehicle_count": len(vehicles),
        "available_vehicle_count": sum(1 for v in vehicles if v.get("status") == "available"),
        "driver_count": len(drivers),
        "assigned_managers": managers,
        "assigned_manager_ids": [m["id"] for m in managers],
        "pending_orders": pending_orders,
        "utilization_pct": safe_ratio_pct(assigned_weight, cap),
        "assigned_weight_kg": round(assigned_weight, 2),
    })
    return doc


def _validate_company_manager_ids(db, cid: str, raw_ids) -> tuple[list[dict] | None, str | None]:
    if not isinstance(raw_ids, list):
        return None, "assigned_manager_ids must be a list of Warehouse Manager user IDs."
    seen: set[str] = set()
    managers: list[dict] = []
    for raw_id in raw_ids:
        uid = str(raw_id or "").strip()
        if not uid or uid in seen:
            continue
        u_oid = to_object_id(uid)
        u = db.users.find_one({"_id": u_oid, "company_id": cid, "role": "warehouse_manager"}) if u_oid else None
        if not u:
            return None, f"Invalid or unauthorized Warehouse Manager ID: {uid}"
        seen.add(uid)
        managers.append(u)
    return managers, None


@warehouse_bp.get("")
@require_roles("admin", "warehouse_manager", "driver", require_company=True)
def list_warehouses():
    db = get_db()
    cid = g.current_company_id
    q: dict = {"company_id": cid}
    if g.current_role == "driver":
        my_did = str(g.current_user.get("driver_id") or "")
        veh = db.vehicles.find_one({"company_id": cid, "driver_id": my_did}) if my_did else None
        if not veh or not veh.get("warehouse_id"):
            return jsonify({"warehouses": []})
        q["_id"] = to_object_id(veh["warehouse_id"])
    elif g.current_role == "warehouse_manager":
        allowed_wh = get_allowed_warehouse_ids()
        if allowed_wh is not None:
            wh_oids = [to_object_id(wid) for wid in allowed_wh if to_object_id(wid)]
            if not wh_oids:
                return jsonify({"warehouses": []})
            q["_id"] = {"$in": wh_oids}
    warehouses = list(db.warehouses.find(q).sort("warehouse_code", 1))
    return jsonify({"warehouses": [_enrich_warehouse(db, w, cid) for w in warehouses]})


@warehouse_bp.get("/<warehouse_id>")
@require_roles("admin", "warehouse_manager", "driver", require_company=True)
def get_warehouse(warehouse_id):
    db = get_db()
    allowed_wh = get_allowed_warehouse_ids()
    if allowed_wh is not None and warehouse_id not in allowed_wh:
        return jsonify({"error": "You do not have access to this warehouse."}), 403
    oid = to_object_id(warehouse_id)
    w = db.warehouses.find_one({"_id": oid, "company_id": g.current_company_id}) if oid else None
    if not w:
        return jsonify({"error": "Warehouse not found."}), 404
    return jsonify({"warehouse": _enrich_warehouse(db, w, g.current_company_id)})


@warehouse_bp.post("")
@require_roles("admin", require_company=True)
def create_warehouse():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    code = str(data.get("warehouse_code", "")).strip().upper()
    lat = safe_float(data.get("lat"))
    lng = safe_float(data.get("lng"))
    if not name or not code:
        return jsonify({"error": "Warehouse name and code are required."}), 400
    if not is_valid_coord(lat, lng):
        return jsonify({"error": "Valid latitude (-90 to 90) and longitude (-180 to 180) are required."}), 400

    db = get_db()
    cid = g.current_company_id
    assigned_managers: list[dict] = []
    if "assigned_manager_ids" in data:
        mgrs, err = _validate_company_manager_ids(db, cid, data.get("assigned_manager_ids"))
        if err:
            return jsonify({"error": err}), 400
        assigned_managers = mgrs or []
    else:
        # When omitted in a single-manager company, assign the sole active manager so new depots appear immediately.
        active_wms = list(db.users.find({"company_id": cid, "role": "warehouse_manager", "is_active": True}))
        if len(active_wms) == 1:
            assigned_managers = active_wms

    manager_name_val = str(data.get("manager_name", "")).strip()
    if not manager_name_val and assigned_managers:
        manager_name_val = ", ".join(m.get("name") or m.get("email") or "" for m in assigned_managers if (m.get("name") or m.get("email")))

    doc = {
        "company_id": cid,
        "warehouse_code": code,
        "name": name,
        "locality": str(data.get("locality", name)).strip(),
        "address": str(data.get("address", "")).strip(),
        "lat": float(lat),
        "lng": float(lng),
        "location": make_geojson_point(lat, lng),
        "manager_name": manager_name_val,
        "storage_capacity_kg": max(0.0, safe_float(data.get("storage_capacity_kg"), 10000.0)),
        "contact_phone": str(data.get("contact_phone", "")).strip(),
        "contact_email": str(data.get("contact_email", "")).strip(),
        "status": str(data.get("status", "active")).lower(),
        "color": str(data.get("color", "#203B32")),
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    try:
        res = db.warehouses.insert_one(doc)
        doc["_id"] = res.inserted_id
    except DuplicateKeyError:
        return jsonify({"error": f"Warehouse code '{code}' already exists in this company."}), 409

    wid = str(doc["_id"])
    now = utc_now()
    for mgr in assigned_managers:
        db.users.update_one(
            {"_id": mgr["_id"], "company_id": cid, "role": "warehouse_manager"},
            {"$addToSet": {"assigned_warehouses": wid}, "$set": {"updated_at": now}},
        )
        push_notification(
            cid,
            f"Warehouse assigned: {code}",
            f"You have been assigned to manage {name} ({code}).",
            level="info",
            category="warehouse",
            target_roles=["warehouse_manager"],
            target_warehouse_id=wid,
            target_user_id=str(mgr["_id"]),
            link_path="/warehouses",
        )

    log_activity("warehouse_created", "warehouse", wid, f"Created warehouse {code} - {name}")
    return jsonify({"warehouse": _enrich_warehouse(db, doc, cid)}), 201


@warehouse_bp.put("/<warehouse_id>")
@require_roles("admin", "warehouse_manager", require_company=True)
def update_warehouse(warehouse_id):
    oid = to_object_id(warehouse_id)
    if not oid:
        return jsonify({"error": "Invalid warehouse ID."}), 400
    allowed_wh = get_allowed_warehouse_ids()
    if allowed_wh is not None and warehouse_id not in allowed_wh:
        return jsonify({"error": "You do not have access to modify this warehouse."}), 403
    db = get_db()
    existing = db.warehouses.find_one({"_id": oid, "company_id": g.current_company_id})
    if not existing:
        return jsonify({"error": "Warehouse not found."}), 404

    data = request.get_json(silent=True) or {}
    updates = {"updated_at": utc_now()}
    for field in ["name", "locality", "address", "manager_name", "contact_phone", "contact_email", "color"]:
        if field in data:
            updates[field] = str(data[field]).strip()
    if "status" in data:
        new_st = str(data["status"]).strip().lower()
        if new_st == "inactive" and g.current_role != "admin":
            return jsonify({"error": "Only the central Admin can deactivate a warehouse."}), 403
        if new_st == "inactive" and existing.get("status") != "inactive":
            active_trips = db.routes.count_documents({
                "company_id": g.current_company_id,
                "warehouse_id": warehouse_id,
                "status": {"$in": ["dispatched", "in_transit"]},
            })
            if active_trips > 0:
                return jsonify({"error": f"Cannot deactivate warehouse with {active_trips} active dispatched/in-transit trip(s). Complete or recover them first."}), 409
        updates["status"] = new_st
    if "storage_capacity_kg" in data:
        updates["storage_capacity_kg"] = max(0.0, safe_float(data["storage_capacity_kg"], existing.get("storage_capacity_kg", 10000)))
    if "lat" in data or "lng" in data:
        lat = safe_float(data.get("lat", existing["lat"]))
        lng = safe_float(data.get("lng", existing["lng"]))
        if not is_valid_coord(lat, lng):
            return jsonify({"error": "Invalid coordinates."}), 400
        updates["lat"] = float(lat)
        updates["lng"] = float(lng)
        updates["location"] = make_geojson_point(lat, lng)

    cid = g.current_company_id
    new_managers: list[dict] | None = None
    if "assigned_manager_ids" in data:
        if g.current_role != "admin":
            return jsonify({"error": "Only the central Admin can change warehouse manager assignments."}), 403
        mgrs, err = _validate_company_manager_ids(db, cid, data.get("assigned_manager_ids"))
        if err:
            return jsonify({"error": err}), 400
        new_managers = mgrs or []
        if "manager_name" not in data:
            updates["manager_name"] = ", ".join(m.get("name") or m.get("email") or "" for m in new_managers if (m.get("name") or m.get("email")))

    db.warehouses.update_one({"_id": oid, "company_id": cid}, {"$set": updates})
    if new_managers is not None:
        now = utc_now()
        old_mgr_ids = {
            str(u["_id"])
            for u in db.users.find({"company_id": cid, "role": "warehouse_manager", "assigned_warehouses": warehouse_id}, {"_id": 1})
        }
        new_mgr_ids = [mgr["_id"] for mgr in new_managers]
        new_mgr_id_strs = {str(x) for x in new_mgr_ids}
        db.users.update_many(
            {"company_id": cid, "role": "warehouse_manager", "_id": {"$nin": new_mgr_ids}},
            {"$pull": {"assigned_warehouses": warehouse_id}, "$set": {"updated_at": now}},
        )
        for mgr in new_managers:
            db.users.update_one(
                {"_id": mgr["_id"], "company_id": cid, "role": "warehouse_manager"},
                {"$addToSet": {"assigned_warehouses": warehouse_id}, "$set": {"updated_at": now}},
            )
            if str(mgr["_id"]) not in old_mgr_ids:
                push_notification(
                    cid,
                    f"Warehouse assigned: {existing.get('warehouse_code', '')}",
                    f"You have been assigned to manage {updates.get('name', existing.get('name', ''))}.",
                    level="info",
                    category="warehouse",
                    target_roles=["warehouse_manager"],
                    target_warehouse_id=warehouse_id,
                    target_user_id=str(mgr["_id"]),
                    link_path="/warehouses",
                )
        if not new_mgr_id_strs and "manager_name" not in data:
            db.warehouses.update_one({"_id": oid, "company_id": cid}, {"$set": {"manager_name": ""}})

    updated = db.warehouses.find_one({"_id": oid})
    if updates.get("status") == "inactive" and existing.get("status") != "inactive":
        affected = db.routes.count_documents({"company_id": g.current_company_id, "warehouse_id": warehouse_id, "status": "planned"})
        if affected > 0:
            push_notification(
                g.current_company_id,
                f"Warehouse {updated['warehouse_code']} deactivated",
                f"{affected} planned route(s) from this depot are now blocked from dispatch until re-optimized.",
                level="warning",
                category="warehouse",
                target_roles=["admin", "warehouse_manager"],
                target_warehouse_id=warehouse_id,
                link_path="/routes",
            )
    log_activity("warehouse_updated", "warehouse", warehouse_id, f"Updated {updated['warehouse_code']}")
    return jsonify({"warehouse": _enrich_warehouse(db, updated, g.current_company_id)})


@warehouse_bp.delete("/<warehouse_id>")
@require_roles("admin", require_company=True)
def delete_warehouse(warehouse_id):
    oid = to_object_id(warehouse_id)
    if not oid:
        return jsonify({"error": "Invalid warehouse ID."}), 400
    db = get_db()
    assigned_vehicles = db.vehicles.count_documents({"company_id": g.current_company_id, "warehouse_id": warehouse_id, "status": {"$ne": "inactive"}})
    if assigned_vehicles > 0:
        return jsonify({"error": f"Cannot delete warehouse with {assigned_vehicles} active vehicles assigned. Reassign or deactivate them first."}), 409
    res = db.warehouses.delete_one({"_id": oid, "company_id": g.current_company_id})
    if res.deleted_count == 0:
        return jsonify({"error": "Warehouse not found."}), 404
    db.users.update_many(
        {"company_id": g.current_company_id},
        {"$pull": {"assigned_warehouses": warehouse_id}},
    )
    log_activity("warehouse_deleted", "warehouse", warehouse_id, "Deleted warehouse")
    return jsonify({"message": "Warehouse deleted successfully."})
