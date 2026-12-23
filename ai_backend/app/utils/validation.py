"""Input and data sufficiency validation helpers."""

from __future__ import annotations

from typing import Any


def require_non_empty_id(value: str, label: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        raise ValueError(f"{label} must be a non-empty string.")
    return cleaned


def filter_valid_orders(orders: list[dict[str, Any]]) -> list[dict[str, Any]]:
    valid_statuses = {
        "confirmed",
        "preparing_for_dispatch",
        "dispatched",
        "in_transit",
        "arrived_at_warehouse",
        "verification_pending",
        "delivered",
        "completed",
    }
    return [
        o for o in orders
        if str(o.get("orderStatus", "")).lower() in valid_statuses
        and float(o.get("quantity") or 0) > 0
    ]
