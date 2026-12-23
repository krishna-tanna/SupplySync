"""SupplySync AI — FastAPI + LangGraph Multi-Agent Control Tower Entrypoint.

Exposes authenticated endpoints for:
  - PS-05 Closed-Loop Multi-Agent Control Tower:
      * GET  /api/v1/scenarios
      * GET  /api/v1/network/{business_id}
      * POST /api/v1/runs/start
      * GET  /api/v1/runs/business/{business_id}
      * GET  /api/v1/runs/{run_id}
      * POST /api/v1/runs/{run_id}/execute
      * POST /api/v1/benchmark/run
  - Individual Agent Endpoints (backward compatible):
      * POST /api/v1/agents/demand-forecasting
      * POST /api/v1/agents/disruption-risk
      * POST /api/v1/agents/route-allocation
      * POST /api/v1/agents/procurement-execution
      * GET  /api/v1/recommendations/{business_id}
  - Health:
      * GET  /health
"""

from __future__ import annotations

from typing import Any

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from app.agents.demand_forecasting import run_demand_forecasting
from app.agents.disruption_risk import run_disruption_risk
from app.agents.procurement_execution import run_procurement_execution
from app.agents.route_allocation import run_route_allocation
from app.core.config import settings
from app.core.firebase import (
    is_firebase_admin_ready,
    verify_business_access,
    verify_request_user,
)
from app.core.llm import get_llm_mode
from app.graph.logger import append_log, persist_final_run
from app.graph.workflow import run_autonomous_control_tower
from app.schemas.recommendation import AgentRunRequest, AgentRunResponse
from app.schemas.run_schemas import (
    AgentRunRecord,
    RunExecuteRequest,
    RunStartRequest,
    utc_now_iso,
)
from app.services.firestore_service import (
    fetch_active_businesses,
    fetch_active_products,
    fetch_active_warehouses,
    fetch_agent_run,
    fetch_agent_runs_for_business,
    fetch_business_disputes,
    fetch_business_inventory,
    fetch_business_orders,
    fetch_business_shipments,
    fetch_recommendations,
    fetch_shipment_events,
)
from app.services.notification_service import notify_business_ai_insight
from app.services.recommendation_service import save_recommendations
from app.tools.directive_executor import execute_pareto_plan_in_firestore
from app.tools.network_graph import build_supply_network, get_scenario_presets

app = FastAPI(
    title="SupplySync AI — Autonomous Multi-Agent Control Tower (PS-05)",
    version="2.0.0",
    description=(
        "Neuro-Symbolic Python FastAPI + LangGraph backend powering 5 specialized "
        "autonomous supply-chain agents (Demand Forecast, Risk Sensing, OR-Tools MILP "
        "Route & Allocation Solver, Procurement Negotiator, and Critic Verifier) "
        "with live Cloud Firestore telemetry and closed-loop directive execution."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory run cache for ultra-fast local/offline retrieval alongside Firestore
_RUN_CACHE: dict[str, AgentRunRecord] = {}


def _load_business_context(business_id: str) -> dict[str, list[dict[str, Any]]]:
    if not is_firebase_admin_ready():
        return {
            "businesses": [],
            "warehouses": [],
            "products": [],
            "inventory": [],
            "orders": [],
            "shipments": [],
            "disputes": [],
        }
    return {
        "businesses": fetch_active_businesses(),
        "warehouses": fetch_active_warehouses(),
        "products": fetch_active_products(),
        "inventory": fetch_business_inventory(business_id),
        "orders": fetch_business_orders(business_id),
        "shipments": fetch_business_shipments(business_id),
        "disputes": fetch_business_disputes(business_id),
    }


@app.get("/")
def root_status():
    return {
        "service": "SupplySync AI Control Tower (PS-05)",
        "status": "ok",
        "llmEngine": get_llm_mode(),
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health")
def health_check():
    try:
        import langgraph  # noqa: F401
        has_langgraph = True
    except ImportError:
        has_langgraph = False
    try:
        from ortools.linear_solver import pywraplp  # noqa: F401
        has_ortools = True
    except ImportError:
        has_ortools = False

    return {
        "status": "ok",
        "service": "supplysync-ai-control-tower",
        "version": "2.0.0",
        "projectId": settings.project_id,
        "firebaseAdminReady": is_firebase_admin_ready(),
        "langgraphReady": has_langgraph,
        "ortoolsReady": has_ortools,
        "llmEngine": get_llm_mode(),
        "agents": [
            "demand_forecasting",
            "disruption_risk",
            "route_allocation",
            "procurement_execution",
            "critic_verifier",
        ],
    }


# ---------------------------------------------------------------------------
# PS-05 Multi-Agent Control Tower Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/v1/scenarios")
def api_list_scenarios():
    presets = get_scenario_presets()
    return {"count": len(presets), "scenarios": [p.model_dump() for p in presets]}


@app.get("/api/v1/network/{business_id}")
def api_supply_network(
    business_id: str,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], business_id)
    ctx = _load_business_context(business_id)
    _, snapshot, risks = build_supply_network(
        business_id=business_id,
        businesses=ctx["businesses"],
        warehouses=ctx["warehouses"],
        products=ctx["products"],
        inventory=ctx["inventory"],
        shipments=ctx["shipments"],
        injections=[],
    )
    return {
        "network": snapshot.model_dump(),
        "liveRisks": [r.model_dump() for r in risks],
    }


@app.post("/api/v1/runs/start", response_model=AgentRunRecord)
def api_start_control_tower_run(
    req: RunStartRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    ctx = _load_business_context(req.businessId)

    run_record = run_autonomous_control_tower(
        business_id=req.businessId,
        actor_user_id=user["uid"],
        businesses=ctx["businesses"],
        warehouses=ctx["warehouses"],
        products=ctx["products"],
        inventory=ctx["inventory"],
        orders=ctx["orders"],
        shipments=ctx["shipments"],
        disputes=ctx["disputes"],
        scenario_id=req.scenarioId,
        scenario_title=req.scenarioTitle,
        custom_disruptions=req.customDisruptions,
        horizon_days=req.horizonDays,
        budget_cap_inr=req.budgetCapInr,
        target_sla_percent=req.targetSlaPercent,
        execution_mode=req.executionMode,
        persist=req.persist,
    )
    _RUN_CACHE[run_record.runId] = run_record
    return run_record


@app.get("/api/v1/runs/business/{business_id}")
def api_list_runs_for_business(
    business_id: str,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], business_id)
    items: list[dict[str, Any]] = []
    if is_firebase_admin_ready():
        items = fetch_agent_runs_for_business(business_id)
    if not items:
        items = [
            r.model_dump()
            for r in _RUN_CACHE.values()
            if r.businessId == business_id
        ]
    return {"businessId": business_id, "count": len(items), "runs": items}


@app.get("/api/v1/runs/{run_id}", response_model=AgentRunRecord)
def api_get_run(
    run_id: str,
    user: dict = Depends(verify_request_user),
):
    cached = _RUN_CACHE.get(run_id)
    if cached:
        verify_business_access(user["uid"], cached.businessId)
        return cached
    if is_firebase_admin_ready():
        raw = fetch_agent_run(run_id)
        if raw:
            verify_business_access(user["uid"], str(raw.get("businessId") or ""))
            return AgentRunRecord.model_validate(raw)
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent run not found.")


@app.post("/api/v1/runs/{run_id}/execute", response_model=AgentRunRecord)
def api_execute_run_plan(
    run_id: str,
    req: RunExecuteRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    run = _RUN_CACHE.get(run_id)
    if not run and is_firebase_admin_ready():
        raw = fetch_agent_run(run_id)
        if raw:
            # Convert Firestore Timestamps if present
            for k in ("createdAt", "updatedAt"):
                if hasattr(raw.get(k), "to_datetime"):
                    raw[k] = raw[k].to_datetime().isoformat()
            run = AgentRunRecord.model_validate(raw)

    if not run:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent run not found.")
    if run.businessId != req.businessId:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Run belongs to another business.")

    target_plan_id = req.planId or run.selectedPlanId
    plan = next((p for p in run.paretoPlans if p.planId == target_plan_id), None)
    if not plan:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Plan '{target_plan_id}' not found.")

    committed = execute_pareto_plan_in_firestore(
        run=run,
        plan=plan,
        actor_user_id=user["uid"],
        persist=True,
    )

    updated_logs = append_log(
        run.executionLogs,
        agent="execution_coordinator",
        phase="execution",
        tool_name="firestore_directive_executor",
        summary=(
            f"Operator approved & executed {plan.label}: "
            f"{len(committed.get('orderIds', []))} order(s), "
            f"{len(committed.get('shipmentIds', []))} reroute(s), "
            f"{len(committed.get('notificationIds', []))} notification(s) written to Firestore."
        ),
        details={"approvedBy": user["uid"], "note": req.approvedByNote, **committed},
    )

    updated_run = run.model_copy(
        update={
            "selectedPlanId": plan.planId,
            "status": "executed",
            "committedRecords": committed,
            "executionLogs": updated_logs,
            "updatedAt": utc_now_iso(),
        }
    )
    _RUN_CACHE[run_id] = updated_run
    persist_final_run(updated_run, persist=True)
    return updated_run


@app.post("/api/v1/benchmark/run")
def api_run_cascading_benchmark(
    business_id: str,
    user: dict = Depends(verify_request_user),
):
    """Runs all preset cascading disruption scenarios and reports verifiable KPI gains."""
    verify_business_access(user["uid"], business_id)
    ctx = _load_business_context(business_id)
    results = []
    for preset in get_scenario_presets():
        run = run_autonomous_control_tower(
            business_id=business_id,
            actor_user_id=user["uid"],
            businesses=ctx["businesses"],
            warehouses=ctx["warehouses"],
            products=ctx["products"],
            inventory=ctx["inventory"],
            orders=ctx["orders"],
            shipments=ctx["shipments"],
            disputes=ctx["disputes"],
            scenario_id=preset.scenarioId,
            budget_cap_inr=preset.defaultBudgetCapInr,
            target_sla_percent=preset.defaultTargetSlaPercent,
            execution_mode="human_in_the_loop",
            persist=False,
        )
        chosen = next(
            (p for p in run.paretoPlans if p.planId == run.selectedPlanId),
            run.paretoPlans[0],
        )
        results.append(
            {
                "scenarioId": preset.scenarioId,
                "title": preset.title,
                "baselineFillRate": run.baselineKpis.fillRatePercent,
                "optimizedFillRate": chosen.kpis.fillRatePercent,
                "fillRateGain": chosen.deltaVsBaseline.fillRateGainPercent,
                "baselineSla": run.baselineKpis.slaCompliancePercent,
                "optimizedSla": chosen.kpis.slaCompliancePercent,
                "delayRecoveredDays": chosen.deltaVsBaseline.delayRecoveredDays,
                "costSavedInr": chosen.deltaVsBaseline.costSavedInr,
                "criticPassed": run.criticReport.passed,
                "criticRetries": run.criticReport.retriesUsed,
                "negotiationRounds": len(run.negotiationTranscript),
            }
        )
    return {"businessId": business_id, "scenarioCount": len(results), "benchmarks": results}


# ---------------------------------------------------------------------------
# Individual Agent Endpoints (Backward-Compatible)
# ---------------------------------------------------------------------------
def _persist_and_notify(req: AgentRunRequest, recs):
    persisted = False
    if req.persist and recs:
        save_recommendations(recs)
        persisted = True
        if req.notify:
            for rec in recs[:3]:
                notify_business_ai_insight(
                    business_id=req.businessId,
                    title=str(rec.supportingData.get("title") or f"AI Alert: {rec.agentName}"),
                    message=rec.recommendation[:180],
                    recommendation_id=rec.recommendationId,
                    severity="warning" if rec.supportingData.get("severity") == "high" else "info",
                )
    return persisted


@app.post("/api/v1/agents/demand-forecasting", response_model=AgentRunResponse)
def api_demand_forecasting(
    req: AgentRunRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    orders = fetch_business_orders(req.businessId)
    inventory = fetch_business_inventory(req.businessId)
    recs, limitations = run_demand_forecasting(
        business_id=req.businessId,
        orders=orders,
        inventory=inventory,
        horizon_days=req.horizonDays,
    )
    persisted = _persist_and_notify(req, recs)
    return AgentRunResponse(
        agentName="demand_forecasting",
        businessId=req.businessId,
        count=len(recs),
        recommendations=recs,
        limitations=limitations,
        persisted=persisted,
    )


@app.post("/api/v1/agents/disruption-risk", response_model=AgentRunResponse)
def api_disruption_risk(
    req: AgentRunRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    shipments = fetch_business_shipments(req.businessId)
    events = fetch_shipment_events(
        [str(s.get("shipmentId")) for s in shipments if s.get("shipmentId")]
    )
    disputes = fetch_business_disputes(req.businessId)
    orders = fetch_business_orders(req.businessId)
    recs, limitations = run_disruption_risk(
        business_id=req.businessId,
        shipments=shipments,
        shipment_events=events,
        disputes=disputes,
        orders=orders,
    )
    persisted = _persist_and_notify(req, recs)
    return AgentRunResponse(
        agentName="disruption_risk",
        businessId=req.businessId,
        count=len(recs),
        recommendations=recs,
        limitations=limitations,
        persisted=persisted,
    )


@app.post("/api/v1/agents/route-allocation", response_model=AgentRunResponse)
def api_route_allocation(
    req: AgentRunRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    warehouses = fetch_active_warehouses()
    inventory = fetch_business_inventory(req.businessId)
    recs, limitations = run_route_allocation(
        business_id=req.businessId,
        warehouses=warehouses,
        inventory=inventory,
        target_product_id=req.targetProductId,
        target_quantity=req.targetQuantity,
        destination_city=req.destinationCity,
    )
    persisted = _persist_and_notify(req, recs)
    return AgentRunResponse(
        agentName="route_allocation",
        businessId=req.businessId,
        count=len(recs),
        recommendations=recs,
        limitations=limitations,
        persisted=persisted,
    )


@app.post("/api/v1/agents/procurement-execution", response_model=AgentRunResponse)
def api_procurement_execution(
    req: AgentRunRequest,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], req.businessId)
    products = fetch_active_products()
    inventory = fetch_business_inventory(req.businessId)
    recs, limitations = run_procurement_execution(
        business_id=req.businessId,
        products=products,
        inventory=inventory,
        target_product_id=req.targetProductId,
        target_quantity=req.targetQuantity,
    )
    persisted = _persist_and_notify(req, recs)
    return AgentRunResponse(
        agentName="procurement_execution",
        businessId=req.businessId,
        count=len(recs),
        recommendations=recs,
        limitations=limitations,
        persisted=persisted,
    )


@app.get("/api/v1/recommendations/{business_id}")
def api_list_recommendations(
    business_id: str,
    user: dict = Depends(verify_request_user),
):
    verify_business_access(user["uid"], business_id)
    try:
        items = fetch_recommendations(business_id)
        return {"businessId": business_id, "count": len(items), "items": items}
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc
