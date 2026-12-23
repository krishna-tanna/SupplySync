"""Agent 1 — Demand Forecasting Agent.

Libraries used:
  - pandas / numpy: time-series aggregation & moving-average baseline
  - scikit-learn (LinearRegression): trend forecasting when >= 3 periods exist
  - statsmodels (ExponentialSmoothing): optional level/trend smoothing when >= 6 periods exist

Honesty & transparency guarantees:
  - Never fabricates historical demand data.
  - Explicitly surfaces data limitations and sample counts.
"""

from __future__ import annotations

from typing import Any

from app.schemas.recommendation import AIRecommendationRecord
from app.services.recommendation_service import make_rec_id
from app.utils.calculations import parse_timestamp, safe_float
from app.utils.validation import filter_valid_orders


def run_demand_forecasting(
    business_id: str,
    orders: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    horizon_days: int = 30,
) -> tuple[list[AIRecommendationRecord], list[str]]:
    limitations: list[str] = []
    valid_orders = filter_valid_orders(orders)

    if not valid_orders:
        limitations.append(
            "No confirmed/completed historical orders found; demand forecasts cannot be statistically validated yet."
        )

    # Group historical order quantities by productId
    by_product: dict[str, list[tuple[Any, float, str, str]]] = {}
    for o in valid_orders:
        pid = str(o.get("productId") or "")
        if not pid:
            continue
        dt = parse_timestamp(o.get("confirmedAt") or o.get("createdAt"))
        qty = safe_float(o.get("quantity"))
        name = str(o.get("productNameSnapshot") or pid)
        unit = str(o.get("unit") or "units")
        if qty > 0:
            by_product.setdefault(pid, []).append((dt, qty, name, unit))

    # Index inventory by productId
    inv_by_product: dict[str, dict[str, Any]] = {}
    for inv in inventory:
        pid = str(inv.get("productId") or "")
        if pid:
            inv_by_product[pid] = inv

    recommendations: list[AIRecommendationRecord] = []

    try:
        import numpy as np
        import pandas as pd
        from sklearn.linear_model import LinearRegression
        has_ml = True
    except ImportError:
        has_ml = False
        limitations.append(
            "numpy/pandas/scikit-learn not installed in this environment; using pure-Python mean baseline."
        )

    all_product_ids = set(by_product.keys()) | set(inv_by_product.keys())
    if not all_product_ids:
        limitations.append("No products or inventory records available for forecasting.")
        return [], limitations

    for pid in sorted(all_product_ids):
        records = by_product.get(pid, [])
        inv = inv_by_product.get(pid)
        product_name = (
            (inv.get("productName") if inv else None)
            or (records[0][2] if records else pid)
        )
        unit = (
            (inv.get("unit") if inv else None)
            or (records[0][3] if records else "units")
        )
        current_available = safe_float(inv.get("availableQuantity")) if inv else 0.0
        reorder_level = safe_float(inv.get("reorderLevel")) if inv else 0.0

        dated = [(dt, qty) for dt, qty, _, _ in records if dt is not None]
        dated.sort(key=lambda pair: pair[0])

        method_used = "insufficient_history"
        predicted_demand = 0.0
        daily_rate: float | None = None
        confidence_note = "Insufficient historical data for quantitative confidence scoring."
        confidence_pct = 40
        item_limitations: list[str] = []

        if not dated:
            if inv and reorder_level > 0 and current_available <= reorder_level:
                # Inventory-threshold warning ONLY (does not fabricate demand)
                rec_id = make_rec_id("fc", business_id, pid)
                gap = max(0.0, reorder_level * 2 - current_available)
                recommendations.append(
                    AIRecommendationRecord(
                        recommendationId=rec_id,
                        agentName="demand_forecasting",
                        businessId=business_id,
                        relatedRecordIds=[pid, str(inv.get("inventoryId", ""))],
                        recommendation=(
                            f"Review replenishment for {product_name}: current available stock "
                            f"({current_available:.0f} {unit}) is at or below reorder threshold ({reorder_level:.0f} {unit})."
                        ),
                        explanation=(
                            f"No dated historical orders exist yet to fit a time-series demand model. "
                            f"This alert is strictly based on your configured reorder level ({reorder_level:.0f} {unit})."
                        ),
                        supportingData={
                            "title": f"Low Stock Watch: {product_name}",
                            "detectedIssue": f"Available {current_available:.0f} {unit} <= reorder threshold {reorder_level:.0f} {unit}",
                            "currentAvailable": current_available,
                            "reorderLevel": reorder_level,
                            "horizonDays": horizon_days,
                            "methodUsed": "reorder_threshold_rule",
                            "dataPointsCount": 0,
                            "suggestedReviewQty": round(gap, 2),
                            "confidencePercent": 55,
                            "severity": "medium",
                            "relatedReference": str(inv.get("sku") or pid),
                            "limitations": ["No historical order data available for ML forecasting."],
                        },
                    )
                )
            continue

        if has_ml and len(dated) >= 6:
            df = pd.DataFrame(dated, columns=["ts", "qty"])
            df["day"] = (df["ts"] - df["ts"].min()).dt.total_seconds() / 86400.0
            span_days = max(1.0, float(df["day"].max()))
            try:
                from statsmodels.tsa.holtwinters import SimpleExpSmoothing

                model = SimpleExpSmoothing(df["qty"].values).fit(optimized=True)
                avg_order_qty = float(model.forecast(1)[0])
                orders_per_day = len(df) / span_days
                daily_rate = max(0.0, avg_order_qty * orders_per_day)
                method_used = "statsmodels_simple_exponential_smoothing"
                confidence_note = (
                    f"Fitted on {len(df)} historical orders across {span_days:.0f} days. "
                    "Validate against holdout accuracy once more cycles accumulate."
                )
                confidence_pct = 72
            except Exception:
                X = df[["day"]].values
                y = df["qty"].values
                reg = LinearRegression().fit(X, y)
                next_qty = max(0.0, float(reg.predict(np.array([[span_days + horizon_days / 2]]))[0]))
                orders_per_day = len(df) / span_days
                daily_rate = max(0.0, next_qty * orders_per_day)
                method_used = "sklearn_linear_regression"
                confidence_note = f"Linear trend baseline from {len(df)} orders across {span_days:.0f} days."
                confidence_pct = 65
        elif has_ml and len(dated) >= 2:
            df = pd.DataFrame(dated, columns=["ts", "qty"])
            span_days = max(1.0, (df["ts"].max() - df["ts"].min()).total_seconds() / 86400.0)
            total_qty = float(df["qty"].sum())
            daily_rate = total_qty / span_days
            method_used = "moving_average_baseline"
            confidence_note = (
                f"Low sample size ({len(df)} orders). Treating average daily volume as baseline only."
            )
            confidence_pct = 55
            item_limitations.append("Fewer than 6 orders available; seasonal/smoothing models skipped.")
        else:
            total_qty = sum(q for _, q in dated)
            daily_rate = total_qty / float(max(horizon_days, 1))
            method_used = "single_order_baseline"
            confidence_note = "Only 1 historical order recorded; cannot assess variance or trend."
            confidence_pct = 40
            item_limitations.append("Only 1 historical order exists for this product.")

        predicted_demand = round((daily_rate or 0.0) * horizon_days, 2)
        stockout_days = (
            round(current_available / daily_rate, 1)
            if daily_rate and daily_rate > 0 and inv is not None
            else None
        )
        recommended_reorder = round(max(0.0, predicted_demand - current_available), 2)
        severity = (
            "high"
            if stockout_days is not None and stockout_days <= 10
            else "medium"
            if recommended_reorder > 0
            else "low"
        )

        rec_id = make_rec_id("fc", business_id, pid)
        recommendations.append(
            AIRecommendationRecord(
                recommendationId=rec_id,
                agentName="demand_forecasting",
                businessId=business_id,
                relatedRecordIds=[pid] + ([str(inv.get("inventoryId"))] if inv else []),
                recommendation=(
                    f"Projected {horizon_days}-day demand for {product_name}: {predicted_demand:.0f} {unit}. "
                    + (
                        f"Consider replenishing ~{recommended_reorder:.0f} {unit} "
                        f"(est. stockout horizon: {stockout_days} days)."
                        if recommended_reorder > 0
                        else "Current available inventory covers the forecast horizon."
                    )
                ),
                explanation=f"Method: {method_used}. {confidence_note}",
                supportingData={
                    "title": f"Demand Forecast: {product_name}",
                    "detectedIssue": (
                        f"Stockout risk in ~{stockout_days} days"
                        if stockout_days is not None and stockout_days <= 14
                        else f"{horizon_days}-day demand estimate: {predicted_demand:.0f} {unit}"
                    ),
                    "horizonDays": horizon_days,
                    "predictedDemand": predicted_demand,
                    "currentAvailable": current_available,
                    "dailyConsumptionRate": round(daily_rate, 2) if daily_rate else None,
                    "stockoutHorizonDays": stockout_days,
                    "recommendedReorderQty": recommended_reorder,
                    "methodUsed": method_used,
                    "dataPointsCount": len(dated),
                    "confidencePercent": confidence_pct,
                    "severity": severity,
                    "relatedReference": str((inv or {}).get("sku") or pid),
                    "limitations": item_limitations,
                },
            )
        )

    return recommendations, limitations
