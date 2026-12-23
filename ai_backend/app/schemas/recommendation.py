"""Pydantic schemas for AI recommendation persistence and API responses."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field

AgentName = Literal[
    "demand_forecasting",
    "disruption_risk",
    "route_allocation",
    "procurement_execution",
]

RecommendationStatus = Literal[
    "pending",
    "accepted",
    "rejected",
    "approval_requested",
    "dismissed",
]


class AIRecommendationRecord(BaseModel):
    recommendationId: str
    agentName: AgentName
    businessId: str
    relatedRecordIds: list[str] = Field(default_factory=list)
    recommendation: str
    explanation: str
    supportingData: dict[str, Any] = Field(default_factory=dict)
    recommendationStatus: RecommendationStatus = "pending"
    createdAt: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class AgentRunRequest(BaseModel):
    businessId: str
    horizonDays: int = Field(default=30, ge=7, le=180)
    persist: bool = True
    notify: bool = True
    targetProductId: str | None = None
    targetQuantity: float | None = Field(default=None, gt=0)
    sourceWarehouseId: str | None = None
    destinationCity: str | None = None


class AgentRunResponse(BaseModel):
    agentName: AgentName
    businessId: str
    count: int
    recommendations: list[AIRecommendationRecord]
    limitations: list[str] = Field(default_factory=list)
    persisted: bool = False
