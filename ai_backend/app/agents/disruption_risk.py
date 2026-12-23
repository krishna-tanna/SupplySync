"""Agent 2 — Disruption & Risk Sensing Agent.

Analyzes actual Firestore records:
  - `shipments` (delayed, disputed, overdue estimatedDeliveryTime)
  - `shipmentEvents` (delayed / flagged events)
  - `disputes` (open quantity mismatch / missing goods disputes)
  - `orders` (supplier rejection/cancellation rates ONLY when >= 3 orders exist)

No external paid APIs or invented reliability scores.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.schemas.recommendation import AIRecommendationRecord
from app.services.recommendation_service import make_rec_id
from app.utils.calculations import parse_timestamp


def run_disruption_risk(
    business_id: str,
    shipments: list[dict[str, Any]],
    shipment_events: list[dict[str, Any]],
    disputes: list[dict[str, Any]],
    orders: list[dict[str, Any]],
) -> tuple[list[AIRecommendationRecord], list[str]]:
    limitations: list[str] = []
    recommendations: list[AIRecommendationRecord] = []
    now = datetime.now(timezone.utc)

    # 1. Active shipment delay / overdue detection
    for shp in shipments:
        sid = str(shp.get("shipmentId") or "")
        code = str(shp.get("shipmentCode") or sid)
        status = str(shp.get("currentStatus") or "").lower()
        eta = parse_timestamp(shp.get("estimatedDeliveryTime"))

        is_delayed = status == "delayed"
        is_overdue = (
            eta is not None
            and eta < now
            and status not in ("delivered", "completed", "cancelled")
        )

        if is_delayed or is_overdue:
            delay_hours = (
                round((now - eta).total_seconds() / 3600.0, 1)
                if is_overdue and eta is not None
                else None
            )
            reason = (
                f"Shipment {code} is marked '{status}'."
                + (f" Past ETA by ~{delay_hours} hours." if delay_hours else "")
            )
            recommendations.append(
                AIRecommendationRecord(
                    recommendationId=make_rec_id("risk", business_id, sid),
                    agentName="disruption_risk",
                    businessId=business_id,
                    relatedRecordIds=[sid, str(shp.get("orderId") or "")],
                    recommendation=(
                        f"Escalate delayed shipment {code} with transporter "
                        f"'{shp.get('assignedTransporterName') or 'assigned partner'}' or evaluate alternate routing."
                    ),
                    explanation=reason,
                    supportingData={
                        "title": f"Shipment Delay Risk: {code}",
                        "detectedIssue": reason,
                        "shipmentStatus": status,
                        "overdueHours": delay_hours,
                        "severity": "high" if (delay_hours or 0) > 24 or is_delayed else "medium",
                        "confidencePercent": 90,
                        "relatedReference": code,
                    },
                )
            )

    # 2. Open disputes & mismatch risk
    open_disputes = [
        d for d in disputes
        if str(d.get("disputeStatus") or "").lower() in ("open", "under_review")
    ]
    for disp in open_disputes:
        did = str(disp.get("disputeId") or "")
        dtype = str(disp.get("disputeType") or "discrepancy").replace("_", " ")
        exp_qty = disp.get("expectedQuantity")
        act_qty = disp.get("actualQuantity")
        recommendations.append(
            AIRecommendationRecord(
                recommendationId=make_rec_id("risk_disp", business_id, did),
                agentName="disruption_risk",
                businessId=business_id,
                relatedRecordIds=[
                    did,
                    str(disp.get("shipmentId") or ""),
                    str(disp.get("orderId") or ""),
                ],
                recommendation=(
                    f"Resolve open {dtype} dispute ({did}): expected {exp_qty}, actual {act_qty}."
                ),
                explanation=(
                    "Unresolved receiving discrepancies impact settlement and downstream inventory accuracy. "
                    "Original dispatch and invoice snapshots remain preserved for audit review."
                ),
                supportingData={
                    "title": f"Open Dispute Risk: {dtype.title()}",
                    "detectedIssue": str(disp.get("description") or dtype),
                    "expectedQuantity": exp_qty,
                    "actualQuantity": act_qty,
                    "severity": "high",
                    "confidencePercent": 95,
                    "relatedReference": str(disp.get("shipmentId") or did),
                },
            )
        )

    # 3. Flagged/delayed event frequency
    flagged_events = [
        e for e in shipment_events
        if str(e.get("eventStatus") or "").lower() in ("delayed", "flagged", "rejected")
    ]
    if flagged_events:
        first = flagged_events[0]
        rec_id = make_rec_id("risk_evt", business_id, str(first.get("shipmentId") or "events"))
        recommendations.append(
            AIRecommendationRecord(
                recommendationId=rec_id,
                agentName="disruption_risk",
                businessId=business_id,
                relatedRecordIds=list({str(e.get("shipmentId") or "") for e in flagged_events if e.get("shipmentId")}),
                recommendation=f"Review {len(flagged_events)} flagged/delayed handover event(s) in shipment history.",
                explanation="Event logs show non-nominal handover statuses requiring operational follow-up.",
                supportingData={
                    "title": "Handover Event Exceptions Detected",
                    "flaggedEventCount": len(flagged_events),
                    "severity": "medium",
                    "confidencePercent": 88,
                    "relatedReference": str(first.get("shipmentId") or ""),
                },
            )
        )

    # 4. Supplier reliability metrics — ONLY when >= 3 orders exist per supplier
    supplier_stats: dict[str, dict[str, int]] = {}
    for o in orders:
        sup_id = str(o.get("supplierBusinessId") or "")
        if not sup_id or sup_id == business_id:
            continue
        st = supplier_stats.setdefault(sup_id, {"total": 0, "issues": 0})
        st["total"] += 1
        if str(o.get("orderStatus") or "").lower() in ("rejected", "cancelled", "disputed"):
            st["issues"] += 1

    evaluated_suppliers = 0
    for sup_id, st in supplier_stats.items():
        if st["total"] < 3:
            continue
        evaluated_suppliers += 1
        issue_rate = st["issues"] / st["total"]
        if issue_rate >= 0.30:
            recommendations.append(
                AIRecommendationRecord(
                    recommendationId=make_rec_id("risk_sup", business_id, sup_id),
                    agentName="disruption_risk",
                    businessId=business_id,
                    relatedRecordIds=[sup_id],
                    recommendation=(
                        f"Diversify sourcing away from supplier {sup_id}: "
                        f"{issue_rate * 100:.0f}% of orders ({st['issues']}/{st['total']}) were rejected, cancelled, or disputed."
                    ),
                    explanation=(
                        "Computed strictly from observed Firestore order outcomes. "
                        "Consider qualifying a secondary supplier."
                    ),
                    supportingData={
                        "title": f"Supplier Reliability Warning ({sup_id})",
                        "totalOrders": st["total"],
                        "issueOrders": st["issues"],
                        "issueRatePercent": round(issue_rate * 100, 1),
                        "severity": "high" if issue_rate >= 0.5 else "medium",
                        "confidencePercent": min(90, 55 + st["total"] * 5),
                        "relatedReference": sup_id,
                    },
                )
            )

    if supplier_stats and evaluated_suppliers == 0:
        limitations.append(
            "Supplier reliability scores omitted: fewer than 3 historical orders exist per supplier."
        )

    if not shipments and not disputes:
        limitations.append("No shipments or disputes found for this business yet.")

    return recommendations, limitations
