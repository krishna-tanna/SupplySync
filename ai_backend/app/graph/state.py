"""Shared Typed State passed across all 5 LangGraph agents."""

from __future__ import annotations

from typing import Any, TypedDict

from app.schemas.run_schemas import (
    CascadingRiskItem,
    CriticReport,
    DisruptionInjection,
    ExecutionLogEntry,
    ForecastSummaryItem,
    KpiMetrics,
    NegotiationMessage,
    ParetoPlan,
    SupplyNetworkSnapshot,
)


class SupplyChainGraphState(TypedDict, total=False):
    run_id: str
    business_id: str
    actor_user_id: str
    scenario_id: str
    scenario_title: str
    horizon_days: int
    budget_cap_inr: float
    target_sla_percent: float
    execution_mode: str
    persist: bool

    # Live operational inputs fetched from Firestore
    businesses: list[dict[str, Any]]
    warehouses: list[dict[str, Any]]
    products: list[dict[str, Any]]
    inventory: list[dict[str, Any]]
    orders: list[dict[str, Any]]
    shipments: list[dict[str, Any]]
    disputes: list[dict[str, Any]]
    injections: list[DisruptionInjection]

    # Outputs computed across the 5-agent cyclic pipeline
    forecasts: list[ForecastSummaryItem]
    network_snapshot: SupplyNetworkSnapshot
    cascading_risks: list[CascadingRiskItem]
    baseline_kpis: KpiMetrics
    pareto_plans: list[ParetoPlan]
    selected_plan_id: str
    negotiation_transcript: list[NegotiationMessage]
    critic_report: CriticReport
    execution_logs: list[ExecutionLogEntry]
    committed_records: dict[str, list[str]]
    limitations: list[str]
    llm_engine: str

    # Cyclic control flags
    negotiation_round: int
    force_split_transfer: bool
    relax_budget: bool
    critic_retries: int
    final_status: str
