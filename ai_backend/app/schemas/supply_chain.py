"""Supply chain domain DTO helpers used by the four AI agents."""

from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class ForecastOutput(BaseModel):
    productId: str
    productName: str
    unit: str
    horizonDays: int
    predictedDemand: float
    currentAvailable: float
    dailyConsumptionRate: float | None
    stockoutHorizonDays: float | None
    recommendedReorderQty: float
    methodUsed: str
    dataPointsCount: int
    confidenceNote: str
    limitations: list[str] = Field(default_factory=list)


class RiskFinding(BaseModel):
    relatedId: str
    riskType: str
    severity: str
    score: float
    title: str
    explanation: str
    recommendedAction: str
    supportingMetrics: dict[str, Any] = Field(default_factory=dict)


class AllocationSuggestion(BaseModel):
    warehouseId: str
    warehouseName: str
    productId: str
    allocatedQuantity: float
    estimatedCostInr: float
    routePath: list[str]
    solverUsed: str
    explanation: str


class ProcurementOption(BaseModel):
    productId: str
    productName: str
    supplierBusinessId: str
    supplierName: str
    unitPrice: float
    unit: str
    availableQuantity: float
    moq: float
    dispatchTimeDays: int
    recommendedQuantity: float
    estimatedProductCost: float
    rationale: str
