"""Firestore read helpers scoped to the 14 canonical SupplySync AI collections."""

from __future__ import annotations

from typing import Any
from app.core.firebase import get_firestore_client


def fetch_business_orders(business_id: str) -> list[dict[str, Any]]:
    db = get_firestore_client()
    buyer_docs = [
        d.to_dict()
        for d in db.collection("orders")
        .where("buyerBusinessId", "==", business_id)
        .stream()
    ]
    supplier_docs = [
        d.to_dict()
        for d in db.collection("orders")
        .where("supplierBusinessId", "==", business_id)
        .stream()
    ]
    by_id: dict[str, dict[str, Any]] = {}
    for doc in buyer_docs + supplier_docs:
        if doc and doc.get("orderId"):
            by_id[doc["orderId"]] = doc
    return list(by_id.values())


def fetch_business_inventory(business_id: str) -> list[dict[str, Any]]:
    db = get_firestore_client()
    return [
        d.to_dict()
        for d in db.collection("inventory")
        .where("businessId", "==", business_id)
        .stream()
        if d.to_dict()
    ]


def fetch_active_products() -> list[dict[str, Any]]:
    db = get_firestore_client()
    return [
        d.to_dict()
        for d in db.collection("products")
        .where("listingStatus", "==", "active")
        .stream()
        if d.to_dict()
    ]


def fetch_active_warehouses() -> list[dict[str, Any]]:
    db = get_firestore_client()
    return [
        d.to_dict()
        for d in db.collection("warehouses")
        .where("warehouseStatus", "==", "active")
        .stream()
        if d.to_dict()
    ]


def fetch_business_shipments(business_id: str) -> list[dict[str, Any]]:
    db = get_firestore_client()
    by_id: dict[str, dict[str, Any]] = {}
    for field in ("buyerBusinessId", "supplierBusinessId", "currentResponsibleBusinessId"):
        for d in db.collection("shipments").where(field, "==", business_id).stream():
            data = d.to_dict()
            if data and data.get("shipmentId"):
                by_id[data["shipmentId"]] = data
    return list(by_id.values())


def fetch_shipment_events(shipment_ids: list[str]) -> list[dict[str, Any]]:
    if not shipment_ids:
        return []
    db = get_firestore_client()
    events: list[dict[str, Any]] = []
    # Firestore `in` supports up to 30 items per query
    for i in range(0, len(shipment_ids), 30):
        chunk = shipment_ids[i : i + 30]
        for d in db.collection("shipmentEvents").where("shipmentId", "in", chunk).stream():
            data = d.to_dict()
            if data:
                events.append(data)
    return events


def fetch_business_disputes(business_id: str) -> list[dict[str, Any]]:
    db = get_firestore_client()
    by_id: dict[str, dict[str, Any]] = {}
    for field in ("initiatedByBusinessId", "targetBusinessId"):
        for d in db.collection("disputes").where(field, "==", business_id).stream():
            data = d.to_dict()
            if data and data.get("disputeId"):
                by_id[data["disputeId"]] = data
    return list(by_id.values())


def fetch_active_businesses() -> list[dict[str, Any]]:
    db = get_firestore_client()
    return [
        d.to_dict()
        for d in db.collection("businesses")
        .where("businessStatus", "==", "active")
        .stream()
        if d.to_dict()
    ]


def fetch_agent_run(run_id: str) -> dict[str, Any] | None:
    db = get_firestore_client()
    snap = db.collection("agentRuns").document(run_id).get()
    return snap.to_dict() if snap.exists else None


def fetch_agent_runs_for_business(business_id: str, limit_count: int = 20) -> list[dict[str, Any]]:
    db = get_firestore_client()
    docs = [
        d.to_dict()
        for d in db.collection("agentRuns")
        .where("businessId", "==", business_id)
        .stream()
        if d.to_dict()
    ]
    docs.sort(key=lambda d: str(d.get("updatedAt") or d.get("createdAt") or ""), reverse=True)
    return docs[:limit_count]


def fetch_recommendations(business_id: str) -> list[dict[str, Any]]:
    db = get_firestore_client()
    return [
        d.to_dict()
        for d in db.collection("aiRecommendations")
        .where("businessId", "==", business_id)
        .stream()
        if d.to_dict()
    ]
