"""SupplySync AI — Safe Backup, Demo Cleanup & 3-User Provisioning Script.

Usage (PowerShell):
  $env:USER_ABC_PASSWORD="<password>"
  $env:USER_DEF_PASSWORD="<password>"
  $env:USER_XYZ_PASSWORD="<password>"
  .\\ai_backend\\.venv\\Scripts\\python.exe scripts\\setup_three_users.py

Reads Firebase Admin credentials from `ai_backend/service-account.json` (or
`GOOGLE_APPLICATION_CREDENTIALS`). NEVER hardcodes passwords or secrets.
Creates a full timestamped JSON backup in `backups/` BEFORE deleting any record.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ai_backend"))

os.environ.setdefault(
    "GOOGLE_APPLICATION_CREDENTIALS",
    str(ROOT / "ai_backend" / "service-account.json"),
)

from firebase_admin import auth as fb_auth
from google.cloud import firestore

from app.core.firebase import get_firestore_client

ALL_COLLECTIONS = [
    "users",
    "businesses",
    "businessMemberships",
    "products",
    "orders",
    "warehouses",
    "inventory",
    "shipments",
    "shipmentEvents",
    "transporters",
    "notifications",
    "disputes",
    "auditLogs",
    "aiRecommendations",
    "agentRuns",
    "kpiSnapshots",
    "disruptionScenarios",
]

ROLE_PERMISSIONS = {
    "retailer": [
        "business:read", "business:update", "products:read",
        "orders:create", "orders:read", "orders:confirm", "orders:cancel",
        "inventory:read", "inventory:write", "warehouses:read",
        "shipments:read", "shipments:receive",
        "disputes:create", "disputes:read",
        "notifications:read", "notifications:write",
        "ai:read", "ai:action", "audit:read",
    ],
    "supplier": [
        "business:read", "business:update", "members:manage",
        "products:create", "products:read", "products:update", "products:delete",
        "orders:create", "orders:read", "orders:respond", "orders:confirm", "orders:cancel",
        "inventory:read", "inventory:write", "warehouses:read", "warehouses:manage",
        "shipments:create", "shipments:read", "shipments:update", "shipments:dispatch",
        "disputes:create", "disputes:read",
        "notifications:read", "notifications:write",
        "ai:read", "ai:action", "audit:read",
    ],
    "transporter": [
        "business:read", "business:update", "transporters:manage",
        "orders:read",
        "shipments:read", "shipments:update", "shipments:dispatch",
        "warehouses:read",
        "disputes:create", "disputes:read",
        "notifications:read", "notifications:write",
        "ai:read", "ai:action", "audit:read",
    ],
}


def serialize_value(val: Any) -> Any:
    if isinstance(val, datetime):
        return val.isoformat()
    if hasattr(val, "isoformat"):
        return val.isoformat()
    if isinstance(val, dict):
        return {k: serialize_value(v) for k, v in val.items()}
    if isinstance(val, list):
        return [serialize_value(v) for v in val]
    return val


def backup_all_data(db: firestore.Client) -> Path:
    backup_dir = ROOT / "backups"
    backup_dir.mkdir(exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_path = backup_dir / f"backup_{ts}.json"

    auth_users = []
    for u in fb_auth.list_users().iterate_all():
        auth_users.append({
            "uid": u.uid,
            "email": u.email,
            "display_name": u.display_name,
            "phone_number": u.phone_number,
            "disabled": u.disabled,
        })

    fs_data: dict[str, dict[str, Any]] = {}
    for col in ALL_COLLECTIONS:
        docs = list(db.collection(col).stream())
        fs_data[col] = {d.id: serialize_value(d.to_dict() or {}) for d in docs}

    payload = {
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "projectId": os.getenv("FIREBASE_PROJECT_ID", "supplysyncai-fb81d"),
        "authUsers": auth_users,
        "collections": fs_data,
    }
    backup_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"[BACKUP] Saved {len(auth_users)} Auth users and {sum(len(v) for v in fs_data.values())} Firestore docs -> {backup_path}")
    return backup_path


def delete_old_data(db: firestore.Client) -> None:
    deleted_auth = 0
    for u in list(fb_auth.list_users().iterate_all()):
        fb_auth.delete_user(u.uid)
        deleted_auth += 1
    print(f"[CLEANUP] Deleted {deleted_auth} obsolete Firebase Auth user(s).")

    for col in ALL_COLLECTIONS:
        docs = list(db.collection(col).stream())
        batch = db.batch()
        count = 0
        for d in docs:
            batch.delete(d.reference)
            count += 1
            if count % 400 == 0:
                batch.commit()
                batch = db.batch()
        if count % 400 != 0:
            batch.commit()
        if count:
            print(f"[CLEANUP] Deleted {count} doc(s) from '{col}'.")


def provision_three_users(db: firestore.Client) -> None:
    pw_abc = os.environ.get("USER_ABC_PASSWORD")
    pw_def = os.environ.get("USER_DEF_PASSWORD")
    pw_xyz = os.environ.get("USER_XYZ_PASSWORD")
    if not (pw_abc and pw_def and pw_xyz):
        raise SystemExit(
            "Missing password env vars. Set USER_ABC_PASSWORD, USER_DEF_PASSWORD, and USER_XYZ_PASSWORD."
        )

    now = firestore.SERVER_TIMESTAMP
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    common_address = {
        "street": "Indira Circle",
        "city": "Rajkot",
        "state": "Gujarat",
        "country": "India",
        "postalCode": "360001",
    }

    # 1. Create the 3 Firebase Auth users
    u_abc = fb_auth.create_user(email="abc@gmail.com", password=pw_abc, display_name="abc")
    u_def = fb_auth.create_user(email="def@gmail.com", password=pw_def, display_name="def")
    u_xyz = fb_auth.create_user(email="xyz@gmail.com", password=pw_xyz, display_name="xyz")

    # 2. Create 3 Businesses
    biz_abc_id = "biz-abc-retail"
    biz_def_id = "biz-jash-cotton"
    biz_xyz_id = "biz-xyz-transport"

    db.collection("businesses").document(biz_abc_id).set({
        "businessId": biz_abc_id,
        "businessName": "abc Retail Store",
        "businessType": "Retailer",
        "address": common_address,
        "contactDetails": {
            "phone": "1234567890",
            "email": "abc@gmail.com",
            "contactPerson": "abc",
            "operatingHours": "Mon-Sat, 9:00 AM - 7:00 PM IST",
        },
        "description": "Retail partner sourcing cotton textiles from Jash's Cotton Textiles.",
        "businessStatus": "active",
        "ownerUserId": u_abc.uid,
        "roles": ["retailer"],
        "createdAt": now,
        "updatedAt": now,
    })

    db.collection("businesses").document(biz_def_id).set({
        "businessId": biz_def_id,
        "businessName": "Jash's Cotton Textiles",
        "businessType": "Supplier",
        "address": common_address,
        "contactDetails": {
            "phone": "1234567890",
            "email": "def@gmail.com",
            "contactPerson": "def",
            "operatingHours": "Mon-Sat, 9:00 AM - 7:00 PM IST",
        },
        "description": "Cotton textile supplier operating Jash Warehouse in Rajkot, Gujarat.",
        "businessStatus": "active",
        "ownerUserId": u_def.uid,
        "roles": ["supplier"],
        "roleDetails": {
            "suppliedCategories": ["Raw Cotton & Textiles", "Yarn & Fabrics"],
        },
        "createdAt": now,
        "updatedAt": now,
    })

    db.collection("businesses").document(biz_xyz_id).set({
        "businessId": biz_xyz_id,
        "businessName": "xyz Transport Services",
        "businessType": "Transporter",
        "address": common_address,
        "contactDetails": {
            "phone": "1234567890",
            "email": "xyz@gmail.com",
            "contactPerson": "xyz",
            "operatingHours": "24 x 7 Operations",
        },
        "description": "Logistics & fleet partner operating Truck 1, Truck 2, and Tempo 1 in Gujarat.",
        "businessStatus": "active",
        "ownerUserId": u_xyz.uid,
        "roles": ["transporter"],
        "roleDetails": {
            "vehicleTypes": ["Heavy Truck", "Medium Truck", "Light Commercial Vehicle"],
            "fleetSize": 3,
            "serviceAreas": ["Rajkot", "Gujarat"],
        },
        "createdAt": now,
        "updatedAt": now,
    })

    # 3. Create 3 Memberships (`${uid}__${businessId}`)
    for u, biz_id, role in [
        (u_abc, biz_abc_id, "retailer"),
        (u_def, biz_def_id, "supplier"),
        (u_xyz, biz_xyz_id, "transporter"),
    ]:
        mem_id = f"{u.uid}__{biz_id}"
        db.collection("businessMemberships").document(mem_id).set({
            "membershipId": mem_id,
            "userId": u.uid,
            "businessId": biz_id,
            "roles": [role],
            "permissions": ROLE_PERMISSIONS[role],
            "membershipStatus": "active",
            "joinedAt": now,
            "updatedAt": now,
        })

    # 4. Create 3 Users docs (`users/${uid}`)
    for u, name, email, biz_id, role in [
        (u_abc, "abc", "abc@gmail.com", biz_abc_id, "retailer"),
        (u_def, "def", "def@gmail.com", biz_def_id, "supplier"),
        (u_xyz, "xyz", "xyz@gmail.com", biz_xyz_id, "transporter"),
    ]:
        db.collection("users").document(u.uid).set({
            "uid": u.uid,
            "fullName": name,
            "email": email,
            "phone": "1234567890",
            "activeBusinessId": biz_id,
            "activeRole": role,
            "accountStatus": "active",
            "createdAt": now,
            "updatedAt": now,
        })

    # 5. Create Jash Warehouse for Supplier def
    wh_id = "wh-jash-1"
    db.collection("warehouses").document(wh_id).set({
        "warehouseId": wh_id,
        "businessId": biz_def_id,
        "warehouseName": "Jash Warehouse",
        "operatorName": "Jash's Cotton Textiles",
        "address": common_address,
        "location": {
            "label": "Jash Warehouse",
            "address": "Indira Circle",
            "city": "Rajkot",
            "state": "Gujarat",
            "country": "India",
        },
        "capacity": 2000,
        "usedCapacityTonnes": 1000,
        "availableCapacityTonnes": 1000,
        "storageType": "Ambient",
        "productCategories": ["Raw Cotton & Textiles", "Yarn & Fabrics"],
        "contactDetails": {
            "phone": "1234567890",
            "email": "def@gmail.com",
            "contactPerson": "def",
            "operatingHours": "Mon-Sat, 9:00 AM - 7:00 PM IST",
        },
        "warehouseStatus": "active",
        "incomingCount": 0,
        "outgoingCount": 0,
        "createdAt": now,
        "updatedAt": now,
    })

    # 6. Create ONLY the 3 initial products & matching inventory items in Jash Warehouse
    initial_stock = [
        {
            "productId": "prod-raw-cotton-bales",
            "productName": "Raw Cotton Bales",
            "sku": "JCT-RCB-001",
            "category": "Raw Cotton & Textiles",
            "description": "High-grade raw cotton bales stocked at Jash Warehouse, Rajkot.",
            "quantity": 500,
            "unit": "bags",
            "price": 1500,
            "dispatchTime": 2,
        },
        {
            "productId": "prod-cotton-yarn",
            "productName": "Cotton Yarn",
            "sku": "JCT-CYN-002",
            "category": "Yarn & Fabrics",
            "description": "Combed cotton yarn available for bulk retail orders from Jash Warehouse.",
            "quantity": 300,
            "unit": "kg",
            "price": 260,
            "dispatchTime": 2,
        },
        {
            "productId": "prod-cotton-fabric-rolls",
            "productName": "Cotton Fabric Rolls",
            "sku": "JCT-CFR-003",
            "category": "Yarn & Fabrics",
            "description": "Finished cotton fabric rolls ready for dispatch from Jash Warehouse.",
            "quantity": 200,
            "unit": "rolls",
            "price": 4200,
            "dispatchTime": 3,
        },
    ]

    for item in initial_stock:
        pid = item["productId"]
        qty = item["quantity"]
        db.collection("products").document(pid).set({
            "productId": pid,
            "businessId": biz_def_id,
            "businessName": "Jash's Cotton Textiles",
            "ownerId": u_def.uid,
            "ownerRole": "supplier",
            "productName": item["productName"],
            "category": item["category"],
            "description": item["description"],
            "price": item["price"],
            "unit": item["unit"],
            "physicalQuantity": qty,
            "availableQuantity": qty,
            "reservedQuantity": 0,
            "MOQ": 1,
            "dispatchTime": item["dispatchTime"],
            "listingStatus": "active",
            "sku": item["sku"],
            "locationCity": "Rajkot",
            "locationState": "Gujarat",
            "createdAt": now,
            "updatedAt": now,
        })

        inv_id = f"{biz_def_id}__{wh_id}__{pid}"
        db.collection("inventory").document(inv_id).set({
            "inventoryId": inv_id,
            "businessId": biz_def_id,
            "warehouseId": wh_id,
            "warehouseName": "Jash Warehouse",
            "productId": pid,
            "productName": item["productName"],
            "sku": item["sku"],
            "category": item["category"],
            "currentQuantity": qty,
            "reservedQuantity": 0,
            "availableQuantity": qty,
            "incomingStock": 0,
            "outgoingStock": 0,
            "unit": item["unit"],
            "reorderLevel": max(10, round(qty * 0.2)),
            "safetyStock": max(5, round(qty * 0.1)),
            "unitCost": item["price"],
            "batches": [
                {
                    "id": f"bat-{pid}",
                    "batchCode": f"INIT-{item['sku']}",
                    "productName": item["productName"],
                    "quantity": qty,
                    "unit": item["unit"],
                    "manufacturedDate": today_str,
                    "qualityGrade": "Standard",
                    "warehouseId": wh_id,
                    "status": "available",
                }
            ],
            "lastUpdatedAt": now,
        })

    # 7. Create ONLY 1 Transporter: xyz Transport Services with 3 vehicles
    trn_id = "trn-xyz"
    vehicles = [
        {
            "id": "veh-truck-1",
            "transporterId": trn_id,
            "registrationNumber": "Truck 1",
            "vehicleType": "Heavy Truck",
            "capacityValue": 2000,
            "capacityUnit": "tonnes",
            "pricePerKm": 45,
            "flatTripCharge": 1500,
            "additionalChargesNote": "Heavy load transport (2,000 tonnes capacity)",
            "estimatedDeliveryDays": 2,
            "serviceAreas": ["Rajkot", "Gujarat"],
            "available": True,
            "currentCity": "Rajkot",
            "driverName": "xyz Fleet Driver 1",
            "driverPhone": "1234567890",
            "conditions": "Available for immediate assignment",
        },
        {
            "id": "veh-truck-2",
            "transporterId": trn_id,
            "registrationNumber": "Truck 2",
            "vehicleType": "Medium Truck",
            "capacityValue": 500,
            "capacityUnit": "tonnes",
            "pricePerKm": 30,
            "flatTripCharge": 900,
            "additionalChargesNote": "Medium load transport (500 tonnes capacity)",
            "estimatedDeliveryDays": 1,
            "serviceAreas": ["Rajkot", "Gujarat"],
            "available": True,
            "currentCity": "Rajkot",
            "driverName": "xyz Fleet Driver 2",
            "driverPhone": "1234567890",
            "conditions": "Available for immediate assignment",
        },
        {
            "id": "veh-tempo-1",
            "transporterId": trn_id,
            "registrationNumber": "Tempo 1",
            "vehicleType": "Light Commercial Vehicle",
            "capacityValue": 250,
            "capacityUnit": "tonnes",
            "pricePerKm": 18,
            "flatTripCharge": 500,
            "additionalChargesNote": "Local/express delivery (250 tonnes capacity)",
            "estimatedDeliveryDays": 1,
            "serviceAreas": ["Rajkot", "Gujarat"],
            "available": True,
            "currentCity": "Rajkot",
            "driverName": "xyz Fleet Driver 3",
            "driverPhone": "1234567890",
            "conditions": "Available for immediate assignment",
        },
    ]

    db.collection("transporters").document(trn_id).set({
        "transporterId": trn_id,
        "businessId": biz_xyz_id,
        "transporterName": "xyz Transport Services",
        "contactDetails": {
            "phone": "1234567890",
            "email": "xyz@gmail.com",
            "contactPerson": "xyz",
            "operatingHours": "24 x 7 Operations",
        },
        "vehicleInformation": vehicles,
        "transporterStatus": "active",
        "headquartersCity": "Rajkot",
        "state": "Gujarat",
        "serviceAreas": ["Rajkot", "Gujarat"],
        "description": "Official transport partner for Rajkot textile deliveries.",
        "completedTripsCount": 0,
        "createdAt": now,
        "updatedAt": now,
    })

    print("[PROVISIONED] 3 users, 3 businesses, 3 memberships, 1 warehouse, 3 products/inventory, 1 transporter (3 vehicles).")
    print(f"  Retailer    : abc@gmail.com -> uid={u_abc.uid}, businessId={biz_abc_id}")
    print(f"  Supplier    : def@gmail.com -> uid={u_def.uid}, businessId={biz_def_id}, warehouseId={wh_id}")
    print(f"  Transporter : xyz@gmail.com -> uid={u_xyz.uid}, businessId={biz_xyz_id}, transporterId={trn_id}")


def verify_clean_state(db: firestore.Client) -> None:
    print("\n=== POST-SETUP VERIFICATION ===")
    auth_list = [u.email for u in fb_auth.list_users().iterate_all()]
    print(f"Auth users ({len(auth_list)}): {sorted(auth_list)}")
    for col in ALL_COLLECTIONS:
        cnt = len(list(db.collection(col).stream()))
        print(f"  {col}: {cnt}")


def main() -> None:
    db = get_firestore_client()
    backup_all_data(db)
    delete_old_data(db)
    provision_three_users(db)
    verify_clean_state(db)


if __name__ == "__main__":
    main()
