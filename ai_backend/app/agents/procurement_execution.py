"""Agent 4 — Procurement & Execution Coordinator Agent.

Analyzes actual Firestore marketplace records:
  - Product unit price
  - Available quantities & MOQ
  - Dispatch times
  - Existing orders for the business

SAFETY GUARANTEE:
  - Never automatically places orders or mutates transactions.
  - Produces explainable supplier rankings & cost comparisons for human approval.
"""

from __future__ import annotations

from typing import Any

from app.schemas.recommendation import AIRecommendationRecord
from app.services.recommendation_service import make_rec_id
from app.utils.calculations import estimate_dispatch_days, safe_float


def run_procurement_execution(
    business_id: str,
    products: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    target_product_id: str | None = None,
    target_quantity: float | None = None,
) -> tuple[list[AIRecommendationRecord], list[str]]:
    limitations: list[str] = [
        "Freight/delivery charges are not included unless recorded on supplier quotations; comparisons reflect unit product cost and dispatch time."
    ]

    # Exclude the business's own listings when sourcing externally
    external_products = [
        p for p in products
        if str(p.get("businessId") or "") != business_id
        and str(p.get("listingStatus") or "") == "active"
        and safe_float(p.get("availableQuantity")) > 0
    ]

    if not external_products:
        limitations.append("No external active supplier products found in Firestore.")
        return [], limitations

    # Decide which categories / SKUs to compare
    if target_product_id:
        ref_prod = next(
            (p for p in products if str(p.get("productId")) == target_product_id),
            None,
        )
        candidates = (
            [p for p in external_products if p.get("category") == ref_prod.get("category")]
            if ref_prod
            else external_products
        )
        desired_qty = float(target_quantity or 100.0)
    else:
        # Focus on low-stock inventory categories when present
        low_stock_cats = {
            str(i.get("category"))
            for i in inventory
            if safe_float(i.get("availableQuantity")) <= safe_float(i.get("reorderLevel"))
            and i.get("category")
        }
        candidates = (
            [p for p in external_products if str(p.get("category")) in low_stock_cats]
            or external_products
        )
        desired_qty = float(target_quantity or 100.0)

    # Filter feasible by stock & MOQ and score transparently (normalized price + dispatch time)
    ranked: list[dict[str, Any]] = []
    for p in candidates:
        avail = safe_float(p.get("availableQuantity"))
        moq = max(1.0, safe_float(p.get("MOQ"), 1.0))
        price = safe_float(p.get("price"))
        if price <= 0 or avail < moq:
            continue
        order_qty = min(avail, max(moq, desired_qty))
        dispatch_days = estimate_dispatch_days(p.get("dispatchTime"), 3)
        ranked.append(
            {
                "productId": p.get("productId"),
                "productName": p.get("productName"),
                "supplierBusinessId": p.get("businessId"),
                "supplierName": p.get("businessName") or p.get("businessId"),
                "unitPrice": price,
                "unit": p.get("unit") or "units",
                "availableQuantity": avail,
                "moq": moq,
                "dispatchTimeDays": dispatch_days,
                "recommendedQuantity": round(order_qty, 2),
                "estimatedProductCost": round(order_qty * price, 2),
            }
        )

    if not ranked:
        limitations.append("No suppliers met MOQ and available quantity constraints.")
        return [], limitations

    max_price = max(r["unitPrice"] for r in ranked) or 1.0
    max_days = max(r["dispatchTimeDays"] for r in ranked) or 1

    for r in ranked:
        price_score = r["unitPrice"] / max_price  # lower is better
        speed_score = r["dispatchTimeDays"] / max_days  # lower is better
        r["compositeScore"] = round(0.7 * price_score + 0.3 * speed_score, 4)

    ranked.sort(key=lambda r: r["compositeScore"])
    best = ranked[0]
    top_options = ranked[:3]

    options_payload = [
        {
            "id": f"opt-{idx}",
            "label": f"Option {chr(65 + idx)}: {opt['supplierName']}",
            "description": f"{opt['productName']} · MOQ {opt['moq']:.0f} {opt['unit']} · Dispatch {opt['dispatchTimeDays']}d",
            "transporterOrSource": opt["supplierName"],
            "costInr": opt["estimatedProductCost"],
            "estimatedDays": opt["dispatchTimeDays"],
            "delayRecoveryDays": max(0, max_days - opt["dispatchTimeDays"]),
            "inventoryAvailability": "High" if opt["availableQuantity"] >= desired_qty * 1.5 else "Medium",
            "slaCompliancePercent": max(70, min(98, 98 - opt["dispatchTimeDays"] * 3)),
            "riskLevel": "Low" if idx == 0 else "Medium",
            "recommended": idx == 0,
        }
        for idx, opt in enumerate(top_options)
    ]

    rec_id = make_rec_id("proc", business_id, str(best["productId"]))
    rec = AIRecommendationRecord(
        recommendationId=rec_id,
        agentName="procurement_execution",
        businessId=business_id,
        relatedRecordIds=[str(opt["productId"]) for opt in top_options if opt.get("productId")],
        recommendation=(
            f"Consider requesting a quotation from {best['supplierName']} for "
            f"{best['recommendedQuantity']:.0f} {best['unit']} of {best['productName']} "
            f"at ₹{best['unitPrice']}/{best['unit']} (est. ₹{best['estimatedProductCost']:.0f}, "
            f"dispatch {best['dispatchTimeDays']}d). Human approval required before ordering."
        ),
        explanation=(
            f"Ranked {len(ranked)} eligible supplier listing(s) using 70% unit-price / 30% dispatch-time weighting. "
            "No order has been placed automatically."
        ),
        supportingData={
            "title": f"Procurement Option: {best['productName']}",
            "detectedIssue": f"Compared {len(ranked)} active supplier options",
            "estimatedCostInr": best["estimatedProductCost"],
            "estimatedDeliveryDays": best["dispatchTimeDays"],
            "confidencePercent": 82,
            "severity": "low",
            "relatedReference": str(best["productId"]),
            "options": options_payload,
            "limitations": limitations,
        },
    )
    return [rec], limitations
