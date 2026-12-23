"""Pydantic v2 schemas for PS-05 Multi-Agent Control Tower Runs, Pareto Plans,
Negotiation Transcripts, Critic Verifications, and Live Execution Logs."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


DisruptionType = Literal[
    "corridor_blockade",
    "supplier_outage",
    "demand_surge",
    "warehouse_saturation",
    "carrier_shortage",
    "weather_delay",
]


class DisruptionInjection(BaseModel):
    id: str = Field(default="inj-1")
    type: DisruptionType
    title: str
    targetNodeId: str | None = None
    blockedFromCity: str | None = None
    blockedToCity: str | None = None
    severity: Literal["low", "medium", "high", "critical"] = "high"
    delayDays: float = Field(default=3.0, ge=0, le=30)
    demandMultiplier: float = Field(default=1.0, ge=0.5, le=3.0)
    capacityReductionRatio: float = Field(default=0.0, ge=0.0, le=1.0)
    description: str = ""


class DisruptionScenarioPreset(BaseModel):
    scenarioId: str
    title: str
    subtitle: str
    severity: Literal["medium", "high", "critical"]
    defaultBudgetCapInr: float
    defaultTargetSlaPercent: float
    injections: list[DisruptionInjection]


class RunStartRequest(BaseModel):
    businessId: str
    scenarioId: str | None = None
    scenarioTitle: str | None = None
    customDisruptions: list[DisruptionInjection] = Field(default_factory=list)
    horizonDays: int = Field(default=30, ge=7, le=180)
    budgetCapInr: float = Field(default=150000.0, gt=0)
    targetSlaPercent: float = Field(default=92.0, ge=50.0, le=100.0)
    executionMode: Literal["human_in_the_loop", "autonomous_within_guardrails"] = (
        "human_in_the_loop"
    )
    persist: bool = True


class RunExecuteRequest(BaseModel):
    businessId: str
    planId: str | None = None
    approvedByNote: str | None = None


class NetworkNode(BaseModel):
    id: str
    label: str
    city: str
    state: str
    tier: Literal["supplier", "warehouse", "carrier", "demand_hub"]
    capacity: float = 0.0
    usedCapacity: float = 0.0
    availableStock: float = 0.0
    leadTimeDays: float = 2.0
    health: Literal["healthy", "warning", "disrupted"] = "healthy"
    xPercent: float
    yPercent: float
    riskNotes: list[str] = Field(default_factory=list)


class NetworkEdge(BaseModel):
    id: str
    fromNodeId: str
    toNodeId: str
    fromCity: str
    toCity: str
    distanceKm: float
    transitDays: float
    costPerUnitInr: float
    mode: Literal["standard_road", "express_road", "inter_warehouse", "rail_multimodal"] = (
        "standard_road"
    )
    status: Literal["active", "delayed", "blocked", "rerouted"] = "active"


class SupplyNetworkSnapshot(BaseModel):
    businessId: str
    nodes: list[NetworkNode]
    edges: list[NetworkEdge]
    activeDisruptionCount: int = 0
    generatedAt: str = Field(default_factory=utc_now_iso)


class KpiMetrics(BaseModel):
    totalCostInr: float
    procurementCostInr: float = 0.0
    freightCostInr: float = 0.0
    transferCostInr: float = 0.0
    slaPenaltyInr: float = 0.0
    fillRatePercent: float
    slaCompliancePercent: float
    avgDeliveryDays: float
    stockoutSkuCount: int = 0


class KpiDelta(BaseModel):
    costSavedInr: float
    fillRateGainPercent: float
    slaGainPercent: float
    delayRecoveredDays: float
    stockoutsPrevented: int


class TransferDirective(BaseModel):
    id: str
    productId: str
    productName: str
    unit: str
    fromWarehouseId: str
    fromWarehouseName: str
    toWarehouseId: str
    toWarehouseName: str
    quantity: float
    estimatedCostInr: float
    transitDays: float
    carrierName: str
    routePath: list[str]


class ReorderDirective(BaseModel):
    id: str
    productId: str
    productName: str
    unit: str
    supplierBusinessId: str
    supplierName: str
    destinationWarehouseId: str
    destinationWarehouseName: str
    quantity: float
    unitPriceInr: float
    freightCostInr: float
    totalCostInr: float
    leadTimeDays: float
    moq: float
    mode: str


class RerouteDirective(BaseModel):
    id: str
    shipmentId: str
    shipmentCode: str
    productName: str
    originalRoute: str
    newRoute: str
    newCarrierName: str
    newMode: str
    addedCostInr: float
    daysRecovered: float
    reason: str


class SupplierCommunication(BaseModel):
    id: str
    recipientBusinessId: str
    recipientName: str
    channel: Literal["in_app_dispatch", "email_draft", "carrier_schedule"]
    subject: str
    message: str
    scheduledAt: str
    relatedDirectiveId: str


class ParetoPlan(BaseModel):
    planId: Literal["plan_min_cost", "plan_balanced", "plan_max_sla"]
    label: str
    strategyTag: str
    description: str
    recommended: bool = False
    solverUsed: str
    solverStatus: str
    kpis: KpiMetrics
    deltaVsBaseline: KpiDelta
    riskLevel: Literal["Low", "Medium", "High"]
    transferDirectives: list[TransferDirective] = Field(default_factory=list)
    reorderDirectives: list[ReorderDirective] = Field(default_factory=list)
    rerouteDirectives: list[RerouteDirective] = Field(default_factory=list)
    supplierCommunications: list[SupplierCommunication] = Field(default_factory=list)
    tradeoffSummary: str = ""


class NegotiationMessage(BaseModel):
    round: int
    fromAgent: str
    toAgent: str
    stance: Literal["proposal", "challenge", "counter_proposal", "consensus", "escalation"]
    message: str
    metricsCited: dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=utc_now_iso)


class ExecutionLogEntry(BaseModel):
    step: int
    agent: str
    phase: Literal[
        "perception",
        "forecast",
        "risk_sensing",
        "tool_call",
        "solver",
        "negotiation",
        "critic_check",
        "recovery",
        "execution",
    ]
    status: Literal["ok", "warning", "retry", "failed"] = "ok"
    summary: str
    toolName: str | None = None
    durationMs: int = 0
    details: dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=utc_now_iso)


class CriticCheck(BaseModel):
    name: str
    passed: bool
    detail: str


class CriticReport(BaseModel):
    passed: bool
    retriesUsed: int = 0
    requiresHumanApproval: bool = True
    approvalReason: str = ""
    checks: list[CriticCheck] = Field(default_factory=list)


class ForecastSummaryItem(BaseModel):
    productId: str
    sku: str
    productName: str
    unit: str
    currentAvailable: float
    dailyVelocity: float
    projectedDemand30d: float
    safetyStock: float
    reorderPoint: float
    stockoutHorizonDays: float
    deficitQty: float
    status: Literal["healthy", "stockout_risk", "overstock"]
    methodUsed: str


class CascadingRiskItem(BaseModel):
    id: str
    title: str
    severity: Literal["low", "medium", "high", "critical"]
    category: str
    affectedNodes: list[str]
    blockedCorridors: list[str]
    estimatedDelayDays: float
    impactedOrdersCount: int
    blastRadiusSummary: str


class AgentRunRecord(BaseModel):
    runId: str
    businessId: str
    triggeredByUserId: str
    executionMode: Literal["human_in_the_loop", "autonomous_within_guardrails"]
    status: Literal["running", "awaiting_approval", "executed", "failed", "recovered"]
    llmEngine: str
    scenarioId: str
    scenarioTitle: str
    budgetCapInr: float
    targetSlaPercent: float
    injectedDisruptions: list[DisruptionInjection] = Field(default_factory=list)
    networkSnapshot: SupplyNetworkSnapshot
    forecasts: list[ForecastSummaryItem] = Field(default_factory=list)
    cascadingRisks: list[CascadingRiskItem] = Field(default_factory=list)
    baselineKpis: KpiMetrics
    paretoPlans: list[ParetoPlan] = Field(default_factory=list)
    selectedPlanId: str = "plan_balanced"
    negotiationTranscript: list[NegotiationMessage] = Field(default_factory=list)
    criticReport: CriticReport
    executionLogs: list[ExecutionLogEntry] = Field(default_factory=list)
    committedRecords: dict[str, list[str]] = Field(default_factory=dict)
    limitations: list[str] = Field(default_factory=list)
    createdAt: str = Field(default_factory=utc_now_iso)
    updatedAt: str = Field(default_factory=utc_now_iso)
