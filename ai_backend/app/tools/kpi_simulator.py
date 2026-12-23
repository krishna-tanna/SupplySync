"""Baseline (Do-Nothing) vs. Optimized Supply Chain KPI Simulator."""

from __future__ import annotations

from app.schemas.run_schemas import (
    CascadingRiskItem,
    DisruptionInjection,
    ForecastSummaryItem,
    KpiMetrics,
)


def compute_baseline_kpis(
    forecasts: list[ForecastSummaryItem],
    cascading_risks: list[CascadingRiskItem],
    injections: list[DisruptionInjection],
) -> KpiMetrics:
    """Computes realistic do-nothing KPI degradation under current/injected disruptions."""
    total_demand = sum(f.projectedDemand30d for f in forecasts) or 1000.0
    total_deficit = sum(f.deficitQty for f in forecasts)
    stockout_skus = sum(1 for f in forecasts if f.status == "stockout_risk")

    max_delay = max((r.estimatedDelayDays for r in cascading_risks), default=0.0)
    extra_delay = sum(r.estimatedDelayDays * 0.25 for r in cascading_risks[1:]) if len(cascading_risks) > 1 else 0.0
    avg_delivery_days = round(2.6 + max_delay + extra_delay, 1)

    demand_ratio_unmet = min(0.65, total_deficit / max(1.0, total_demand))
    disruption_fill_hit = min(0.32, len(injections) * 0.12)
    fill_rate = round(max(38.0, (1.0 - demand_ratio_unmet - disruption_fill_hit * 0.5) * 100.0), 1)

    sla_hit = min(55.0, avg_delivery_days * 6.5 + stockout_skus * 4.5)
    sla_compliance = round(max(35.0, 96.0 - sla_hit), 1)

    # Do-nothing cost includes emergency spot procurement + SLA breach penalties + stockout losses
    emergency_procurement = round(total_deficit * 185.0, 2)
    expedited_freight = round(max(12000.0, total_deficit * 14.0 + len(cascading_risks) * 6500.0), 2)
    sla_penalty = round((100.0 - sla_compliance) * 1150.0 + stockout_skus * 8500.0, 2)
    total_cost = round(emergency_procurement + expedited_freight + sla_penalty, 2)

    return KpiMetrics(
        totalCostInr=total_cost,
        procurementCostInr=emergency_procurement,
        freightCostInr=expedited_freight,
        transferCostInr=0.0,
        slaPenaltyInr=sla_penalty,
        fillRatePercent=fill_rate,
        slaCompliancePercent=sla_compliance,
        avgDeliveryDays=avg_delivery_days,
        stockoutSkuCount=max(stockout_skus, 1 if injections else 0),
    )
