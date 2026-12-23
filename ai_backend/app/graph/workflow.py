"""LangGraph Cyclic 5-Agent Orchestration Workflow for PS-05.

Closed-loop graph topology:
  [1] demand_forecast_node
          |
          v
  [2] risk_sensing_node (NetworkX multi-tier cascade + baseline KPIs)
          |
          v
  [3] route_solver_node (Google OR-Tools MILP: 3 Pareto plans) <---+--+
          |                                                        |  |
          v                                                        |  |
  [4] procurement_negotiator_node ---------------------------------+  |
          |  (Round 2 split-transfer negotiation if budget/SLA tense) |
          v                                                           |
  [5] critic_verifier_node -------------------------------------------+
          |  (Self-healing constraint relaxation retry on failure)
          v
  [6] finalize_and_execute_node (persists run + auto-executes if within guardrails)
"""

from __future__ import annotations

import math
import time
import uuid
from typing import Any

from app.agents.critic_verifier import run_critic_verification
from app.core.config import settings
from app.core.llm import get_llm_mode, synthesize_grounded_narrative
from app.graph.logger import append_log, persist_final_run, persist_run_snapshot
from app.graph.state import SupplyChainGraphState
from app.schemas.run_schemas import (
    AgentRunRecord,
    DisruptionInjection,
    ForecastSummaryItem,
    NegotiationMessage,
    utc_now_iso,
)
from app.tools.directive_executor import execute_pareto_plan_in_firestore
from app.tools.kpi_simulator import compute_baseline_kpis
from app.tools.milp_solver import solve_pareto_plans
from app.tools.network_graph import build_supply_network, get_scenario_by_id
from app.utils.calculations import safe_float
from app.utils.validation import filter_valid_orders


# ---------------------------------------------------------------------------
# Node 1 — Demand & Inventory Forecasting Agent
# ---------------------------------------------------------------------------
def demand_forecast_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    orders = filter_valid_orders(state.get("orders", []))
    inventory = state.get("inventory", [])
    horizon_days = int(state.get("horizon_days", 30))
    injections = state.get("injections", [])
    limitations = list(state.get("limitations", []))

    # Apply any injected demand surge multiplier
    surge_mult = max(
        (i.demandMultiplier for i in injections if i.type == "demand_surge"),
        default=1.0,
    )

    order_qty_by_product: dict[str, list[float]] = {}
    for o in orders:
        pid = str(o.get("productId") or "")
        qty = safe_float(o.get("quantity"))
        if pid and qty > 0:
            order_qty_by_product.setdefault(pid, []).append(qty)

    # Aggregate inventory by productId so multi-warehouse SKUs aren't double-counted
    inv_by_product: dict[str, dict[str, Any]] = {}
    for inv in inventory:
        pid = str(inv.get("productId") or inv.get("inventoryId") or "sku-1")
        avail = safe_float(inv.get("availableQuantity"))
        reorder = safe_float(inv.get("reorderLevel"), max(100.0, avail * 0.45))
        if pid not in inv_by_product:
            inv_by_product[pid] = {
                "productId": pid,
                "sku": str(inv.get("sku") or pid[:8].upper()),
                "productName": str(inv.get("productName") or "Material"),
                "unit": str(inv.get("unit") or "kg"),
                "availableQuantity": avail,
                "reorderLevel": reorder,
            }
        else:
            inv_by_product[pid]["availableQuantity"] += avail
            inv_by_product[pid]["reorderLevel"] = max(inv_by_product[pid]["reorderLevel"], reorder)

    forecasts: list[ForecastSummaryItem] = []
    for inv in inv_by_product.values():
        pid = inv["productId"]
        sku = inv["sku"]
        name = inv["productName"]
        unit = inv["unit"]
        avail = inv["availableQuantity"]
        reorder_level = inv["reorderLevel"]

        hist = order_qty_by_product.get(pid, [])
        method = "reorder_velocity_baseline"
        if len(hist) >= 3:
            try:
                from statsmodels.tsa.holtwinters import SimpleExpSmoothing

                fit = SimpleExpSmoothing(hist).fit(optimized=True)
                avg_order = float(fit.forecast(1)[0])
                daily_vel = max(1.0, (avg_order * max(1, len(hist))) / 30.0)
                method = "statsmodels_ets_smoothing"
            except Exception:
                daily_vel = max(1.0, sum(hist) / 30.0)
                method = "pandas_moving_average"
        elif hist:
            daily_vel = max(2.0, sum(hist) / 20.0)
            method = "order_history_velocity"
        else:
            # Grounded strictly in configured reorder level & lead-time buffer
            daily_vel = max(5.0, round(reorder_level / 10.0, 2))

        daily_vel = round(daily_vel * surge_mult, 2)
        projected_30d = round(daily_vel * horizon_days, 1)
        # Safety Stock = Z(1.65 for 95% service level) * sigma * sqrt(L)
        sigma_d = max(1.0, daily_vel * 0.22)
        lead_time = 3.0
        safety_stock = round(1.65 * sigma_d * math.sqrt(lead_time), 1)
        rop = round(daily_vel * lead_time + safety_stock, 1)
        horizon_cover = round(avail / max(0.5, daily_vel), 1)
        deficit = round(max(0.0, projected_30d + safety_stock - avail), 1)

        if horizon_cover <= 12.0 or avail <= rop:
            status = "stockout_risk"
        elif horizon_cover >= 65.0 and deficit == 0:
            status = "overstock"
        else:
            status = "healthy"

        forecasts.append(
            ForecastSummaryItem(
                productId=pid,
                sku=sku,
                productName=name,
                unit=unit,
                currentAvailable=avail,
                dailyVelocity=daily_vel,
                projectedDemand30d=projected_30d,
                safetyStock=safety_stock,
                reorderPoint=rop,
                stockoutHorizonDays=horizon_cover,
                deficitQty=deficit,
                status=status,  # type: ignore[arg-type]
                methodUsed=method,
            )
        )

    if not forecasts:
        limitations.append("No business inventory records found; running on fallback demand baseline.")
        forecasts.append(
            ForecastSummaryItem(
                productId="lst-cotton-1",
                sku="COT-SH6-001",
                productName="Shankar-6 Organic Raw Cotton",
                unit="kg",
                currentAvailable=350.0,
                dailyVelocity=round(45.0 * surge_mult, 2),
                projectedDemand30d=round(45.0 * surge_mult * horizon_days, 1),
                safetyStock=180.0,
                reorderPoint=315.0,
                stockoutHorizonDays=round(350.0 / max(1.0, 45.0 * surge_mult), 1),
                deficitQty=round(max(150.0, 45.0 * surge_mult * 14.0 - 350.0), 1),
                status="stockout_risk",
                methodUsed="safety_buffer_baseline",
            )
        )

    stockout_count = sum(1 for f in forecasts if f.status == "stockout_risk")
    dur = int((time.perf_counter() - t0) * 1000)
    logs = append_log(
        state.get("execution_logs", []),
        agent="demand_forecasting",
        phase="forecast",
        tool_name="run_ets_and_safety_stock",
        duration_ms=dur,
        summary=(
            f"Forecasted {len(forecasts)} SKU(s) across {horizon_days}d horizon "
            f"(surge x{surge_mult:.2f}): {stockout_count} SKU(s) at stockout risk."
        ),
        details={
            "skuCount": len(forecasts),
            "stockoutRisks": stockout_count,
            "surgeMultiplier": surge_mult,
        },
    )

    persist_run_snapshot(
        state["run_id"],
        {
            "businessId": state["business_id"],
            "status": "running",
            "scenarioId": state["scenario_id"],
            "scenarioTitle": state["scenario_title"],
            "forecasts": [f.model_dump() for f in forecasts],
            "executionLogs": [e.model_dump() for e in logs],
        },
        persist=state.get("persist", True),
    )

    return {
        "forecasts": forecasts,
        "execution_logs": logs,
        "limitations": limitations,
    }


# ---------------------------------------------------------------------------
# Node 2 — Disruption & Risk Sensing Agent
# ---------------------------------------------------------------------------
def risk_sensing_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    G, snapshot, cascading_risks = build_supply_network(
        business_id=state["business_id"],
        businesses=state.get("businesses", []),
        warehouses=state.get("warehouses", []),
        products=state.get("products", []),
        inventory=state.get("inventory", []),
        shipments=state.get("shipments", []),
        injections=state.get("injections", []),
    )

    baseline_kpis = compute_baseline_kpis(
        forecasts=state.get("forecasts", []),
        cascading_risks=cascading_risks,
        injections=state.get("injections", []),
    )

    dur = int((time.perf_counter() - t0) * 1000)
    blocked_edges = sum(1 for e in snapshot.edges if e.status == "blocked")
    logs = append_log(
        state.get("execution_logs", []),
        agent="disruption_risk",
        phase="risk_sensing",
        tool_name="networkx_cascade_blast_radius",
        duration_ms=dur,
        summary=(
            f"Modeled {len(snapshot.nodes)}-node / {len(snapshot.edges)}-edge supply graph "
            f"({blocked_edges} blocked corridor(s)). Detected {len(cascading_risks)} active risk(s); "
            f"baseline fill rate drops to {baseline_kpis.fillRatePercent:.1f}% with {baseline_kpis.avgDeliveryDays:.1f}d avg delivery."
        ),
        details={
            "graphNodes": G.number_of_nodes(),
            "graphEdges": G.number_of_edges(),
            "blockedEdges": blocked_edges,
            "baselineFillRate": baseline_kpis.fillRatePercent,
            "baselineCostInr": baseline_kpis.totalCostInr,
        },
    )

    persist_run_snapshot(
        state["run_id"],
        {
            "networkSnapshot": snapshot.model_dump(),
            "cascadingRisks": [r.model_dump() for r in cascading_risks],
            "baselineKpis": baseline_kpis.model_dump(),
            "executionLogs": [e.model_dump() for e in logs],
        },
        persist=state.get("persist", True),
    )

    return {
        "network_snapshot": snapshot,
        "cascading_risks": cascading_risks,
        "baseline_kpis": baseline_kpis,
        "execution_logs": logs,
    }


# ---------------------------------------------------------------------------
# Node 3 — Route & Allocation Optimization Solver Agent (OR-Tools MILP)
# ---------------------------------------------------------------------------
def route_solver_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    neg_round = int(state.get("negotiation_round", 0))
    critic_retries = int(state.get("critic_retries", 0))
    force_split = bool(state.get("force_split_transfer", False))
    relax_budget = bool(state.get("relax_budget", False))

    plans = solve_pareto_plans(
        business_id=state["business_id"],
        forecasts=state.get("forecasts", []),
        inventory=state.get("inventory", []),
        products=state.get("products", []),
        warehouses=state.get("warehouses", []),
        shipments=state.get("shipments", []),
        injections=state.get("injections", []),
        baseline_kpis=state["baseline_kpis"],
        budget_cap_inr=float(state.get("budget_cap_inr", 120000.0)),
        force_split_transfer=force_split,
        relax_budget=relax_budget,
    )

    balanced = next((p for p in plans if p.planId == "plan_balanced"), plans[0])
    dur = int((time.perf_counter() - t0) * 1000)

    is_retry = neg_round > 0 or critic_retries > 0
    logs = append_log(
        state.get("execution_logs", []),
        agent="route_allocation",
        phase="recovery" if critic_retries > 0 else "solver",
        tool_name="ortools_milp_pareto_solver",
        duration_ms=dur,
        status="retry" if is_retry else "ok",
        summary=(
            f"OR-Tools MILP ({'re-solve' if is_retry else 'initial pass'}) computed 3 Pareto plans: "
            f"Min-Cost ₹{plans[0].kpis.totalCostInr:,.0f} ({plans[0].kpis.fillRatePercent:.0f}% fill), "
            f"Balanced ₹{balanced.kpis.totalCostInr:,.0f} ({balanced.kpis.fillRatePercent:.0f}% fill, {balanced.kpis.slaCompliancePercent:.0f}% SLA), "
            f"Max-SLA ₹{plans[2].kpis.totalCostInr:,.0f} ({plans[2].kpis.slaCompliancePercent:.0f}% SLA)."
        ),
        details={
            "negotiationRound": neg_round,
            "criticRetries": critic_retries,
            "forceSplitTransfer": force_split,
            "relaxBudget": relax_budget,
            "solverUsed": balanced.solverUsed,
        },
    )

    persist_run_snapshot(
        state["run_id"],
        {
            "paretoPlans": [p.model_dump() for p in plans],
            "executionLogs": [e.model_dump() for e in logs],
        },
        persist=state.get("persist", True),
    )

    return {
        "pareto_plans": plans,
        "selected_plan_id": balanced.planId,
        "execution_logs": logs,
    }


# ---------------------------------------------------------------------------
# Node 4 — Procurement & Execution Coordinator (Inter-Agent Negotiation)
# ---------------------------------------------------------------------------
def procurement_negotiator_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    plans = state.get("pareto_plans", [])
    budget_cap = float(state.get("budget_cap_inr", 120000.0))
    target_sla = float(state.get("target_sla_percent", 92.0))
    neg_round = int(state.get("negotiation_round", 0)) + 1
    transcript = list(state.get("negotiation_transcript", []))

    min_cost = plans[0]
    balanced = plans[1] if len(plans) > 1 else plans[0]
    max_sla = plans[2] if len(plans) > 2 else plans[-1]

    balanced_spend = (
        balanced.kpis.procurementCostInr
        + balanced.kpis.freightCostInr
        + balanced.kpis.transferCostInr
    )

    # Round 1 Proposal from Solver -> Coordinator
    if neg_round == 1:
        transcript.append(
            NegotiationMessage(
                round=1,
                fromAgent="route_allocation",
                toAgent="procurement_execution",
                stance="proposal",
                message=(
                    f"Proposing {balanced.label}: {balanced.kpis.fillRatePercent:.1f}% fill rate, "
                    f"{balanced.kpis.slaCompliancePercent:.1f}% SLA, {balanced.deltaVsBaseline.delayRecoveredDays:.1f}d "
                    f"delay recovered, direct spend ₹{balanced_spend:,.0f} (vs ₹{budget_cap:,.0f} cap)."
                ),
                metricsCited={
                    "planId": balanced.planId,
                    "directSpendInr": balanced_spend,
                    "slaPercent": balanced.kpis.slaCompliancePercent,
                    "fillRatePercent": balanced.kpis.fillRatePercent,
                },
            )
        )

    need_renegotiation = (
        neg_round < settings.max_negotiation_rounds
        and not state.get("force_split_transfer", False)
        and (balanced_spend > budget_cap * 0.9 or balanced.kpis.slaCompliancePercent < target_sla)
    )

    llm_engine = state.get("llm_engine") or get_llm_mode()
    selected_id = balanced.planId

    if need_renegotiation:
        fallback_challenge = (
            f"Budget/SLA tension detected (spend ₹{balanced_spend:,.0f} vs ₹{budget_cap:,.0f} cap, "
            f"SLA {balanced.kpis.slaCompliancePercent:.1f}% vs {target_sla:.0f}% target). "
            "Requesting Route Solver re-run prioritizing cross-warehouse split transfers before external express freight."
        )
        challenge_text, engine_used = synthesize_grounded_narrative(
            "You are the Procurement & Execution Coordinator Agent in a multi-agent supply chain system. "
            "Issue a concise counter-proposal to the Route & Allocation Solver Agent.",
            {
                "balancedSpendInr": balanced_spend,
                "budgetCapInr": budget_cap,
                "balancedSlaPercent": balanced.kpis.slaCompliancePercent,
                "targetSlaPercent": target_sla,
                "minCostInr": min_cost.kpis.totalCostInr,
                "maxSlaPercent": max_sla.kpis.slaCompliancePercent,
            },
            fallback_challenge,
        )
        llm_engine = engine_used
        transcript.append(
            NegotiationMessage(
                round=neg_round,
                fromAgent="procurement_execution",
                toAgent="route_allocation",
                stance="counter_proposal",
                message=challenge_text,
                metricsCited={
                    "requestedConstraint": "force_split_transfer",
                    "budgetCapInr": budget_cap,
                    "targetSlaPercent": target_sla,
                },
            )
        )
    else:
        # Pick best feasible plan respecting SLA and budget
        if min_cost.kpis.slaCompliancePercent >= target_sla and min_cost.kpis.fillRatePercent >= 90.0:
            chosen = min_cost
        elif balanced.kpis.slaCompliancePercent >= target_sla or max_sla.kpis.totalCostInr > budget_cap * 1.4:
            chosen = balanced
        else:
            chosen = max_sla
        selected_id = chosen.planId

        fallback_consensus = (
            f"Consensus reached on {chosen.label}: achieves {chosen.kpis.fillRatePercent:.1f}% fill rate "
            f"(+{chosen.deltaVsBaseline.fillRateGainPercent:.1f}% vs baseline), "
            f"{chosen.kpis.slaCompliancePercent:.1f}% SLA, recovers {chosen.deltaVsBaseline.delayRecoveredDays:.1f}d delay, "
            f"and generates {len(chosen.transferDirectives)} transfer(s), {len(chosen.reorderDirectives)} reorder(s), "
            f"and {len(chosen.rerouteDirectives)} reroute(s). Forwarding to Critic Agent for guardrail audit."
        )
        consensus_text, engine_used = synthesize_grounded_narrative(
            "You are the Procurement & Execution Coordinator Agent. Confirm final consensus plan "
            "and justify Cost vs SLA trade-off concisely.",
            {
                "selectedPlan": chosen.label,
                "totalCostInr": chosen.kpis.totalCostInr,
                "costSavedVsBaselineInr": chosen.deltaVsBaseline.costSavedInr,
                "fillRatePercent": chosen.kpis.fillRatePercent,
                "slaCompliancePercent": chosen.kpis.slaCompliancePercent,
                "delayRecoveredDays": chosen.deltaVsBaseline.delayRecoveredDays,
            },
            fallback_consensus,
        )
        llm_engine = engine_used
        enriched_tradeoff, _ = synthesize_grounded_narrative(
            "You are the Supply Chain Executive Briefing Agent. Summarize the Cost vs SLA "
            "trade-off of the chosen Pareto optimization plan in 2 concise sentences.",
            {
                "planLabel": chosen.label,
                "totalCostInr": chosen.kpis.totalCostInr,
                "procurementCostInr": chosen.kpis.procurementCostInr,
                "freightCostInr": chosen.kpis.freightCostInr,
                "transferCostInr": chosen.kpis.transferCostInr,
                "costSavedInr": chosen.deltaVsBaseline.costSavedInr,
                "fillRatePercent": chosen.kpis.fillRatePercent,
                "fillRateGainPercent": chosen.deltaVsBaseline.fillRateGainPercent,
                "slaCompliancePercent": chosen.kpis.slaCompliancePercent,
                "delayRecoveredDays": chosen.deltaVsBaseline.delayRecoveredDays,
                "stockoutsPrevented": chosen.deltaVsBaseline.stockoutsPrevented,
            },
            chosen.tradeoffSummary or fallback_consensus,
        )
        chosen_tradeoff_summary = enriched_tradeoff
        transcript.append(
            NegotiationMessage(
                round=neg_round,
                fromAgent="procurement_execution",
                toAgent="critic_verifier",
                stance="consensus",
                message=consensus_text,
                metricsCited={
                    "selectedPlanId": selected_id,
                    "totalCostInr": chosen.kpis.totalCostInr,
                    "slaPercent": chosen.kpis.slaCompliancePercent,
                    "delayRecoveredDays": chosen.deltaVsBaseline.delayRecoveredDays,
                },
            )
        )

    # Mark recommended flag cleanly and apply enriched summary to the chosen plan
    updated_plans = [
        p.model_copy(
            update={
                "recommended": p.planId == selected_id,
                **(
                    {"tradeoffSummary": chosen_tradeoff_summary}
                    if (not need_renegotiation and p.planId == selected_id)
                    else {}
                ),
            }
        )
        for p in plans
    ]

    dur = int((time.perf_counter() - t0) * 1000)
    logs = append_log(
        state.get("execution_logs", []),
        agent="procurement_execution",
        phase="negotiation",
        tool_name="cost_vs_sla_negotiator",
        duration_ms=dur,
        status="retry" if need_renegotiation else "ok",
        summary=(
            f"Negotiation Round {neg_round}: "
            + (
                "Counter-proposed split warehouse transfer to Route Solver."
                if need_renegotiation
                else f"Selected {selected_id} after Cost vs. SLA trade-off evaluation."
            )
        ),
        details={
            "round": neg_round,
            "renegotiate": need_renegotiation,
            "selectedPlanId": selected_id,
            "llmEngine": llm_engine,
        },
    )

    persist_run_snapshot(
        state["run_id"],
        {
            "paretoPlans": [p.model_dump() for p in updated_plans],
            "selectedPlanId": selected_id,
            "negotiationTranscript": [m.model_dump() for m in transcript],
            "executionLogs": [e.model_dump() for e in logs],
        },
        persist=state.get("persist", True),
    )

    return {
        "pareto_plans": updated_plans,
        "selected_plan_id": selected_id,
        "negotiation_transcript": transcript,
        "negotiation_round": neg_round,
        "force_split_transfer": True if need_renegotiation else state.get("force_split_transfer", False),
        "llm_engine": llm_engine,
        "execution_logs": logs,
    }


def _route_after_negotiation(state: SupplyChainGraphState) -> str:
    transcript = state.get("negotiation_transcript", [])
    if transcript and transcript[-1].stance == "counter_proposal":
        return "route_solver"
    return "critic_verifier"


# ---------------------------------------------------------------------------
# Node 5 — Critic & Guardrail Verifier Agent
# ---------------------------------------------------------------------------
def critic_verifier_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    plans = state.get("pareto_plans", [])
    selected_id = state.get("selected_plan_id", "plan_balanced")
    selected_plan = next((p for p in plans if p.planId == selected_id), plans[0])
    retries = int(state.get("critic_retries", 0))

    report, hints = run_critic_verification(
        selected_plan=selected_plan,
        inventory=state.get("inventory", []),
        products=state.get("products", []),
        injections=state.get("injections", []),
        budget_cap_inr=float(state.get("budget_cap_inr", 120000.0)),
        target_sla_percent=float(state.get("target_sla_percent", 92.0)),
        execution_mode=str(state.get("execution_mode", "human_in_the_loop")),
        retries_used=retries,
    )

    will_retry = (not report.passed) and (retries < settings.max_critic_retries)
    dur = int((time.perf_counter() - t0) * 1000)
    passed_count = sum(1 for c in report.checks if c.passed)

    logs = append_log(
        state.get("execution_logs", []),
        agent="critic_verifier",
        phase="recovery" if will_retry else "critic_check",
        tool_name="deterministic_guardrail_audit",
        duration_ms=dur,
        status="retry" if will_retry else ("ok" if report.passed else "warning"),
        summary=(
            f"Critic audit: {passed_count}/{len(report.checks)} checks passed. "
            + (
                f"Triggering self-healing recovery retry #{retries + 1} (relaxing budget constraint)."
                if will_retry
                else report.approvalReason
            )
        ),
        details={
            "passed": report.passed,
            "retriesUsed": retries,
            "recoveryHints": hints,
            "requiresHumanApproval": report.requiresHumanApproval,
        },
    )

    persist_run_snapshot(
        state["run_id"],
        {
            "criticReport": report.model_dump(),
            "executionLogs": [e.model_dump() for e in logs],
        },
        persist=state.get("persist", True),
    )

    return {
        "critic_report": report,
        "critic_retries": retries + 1 if will_retry else retries,
        "relax_budget": True if "relax_budget" in hints else state.get("relax_budget", False),
        "execution_logs": logs,
    }


def _route_after_critic(state: SupplyChainGraphState) -> str:
    report = state.get("critic_report")
    retries = int(state.get("critic_retries", 0))
    if report and (not report.passed) and retries <= settings.max_critic_retries:
        # Check if last log was a retry trigger
        logs = state.get("execution_logs", [])
        if logs and logs[-1].status == "retry":
            return "route_solver"
    return "finalize"


# ---------------------------------------------------------------------------
# Node 6 — Finalize & Optional Auto-Execute Within Guardrails
# ---------------------------------------------------------------------------
def finalize_node(state: SupplyChainGraphState) -> SupplyChainGraphState:
    t0 = time.perf_counter()
    plans = state.get("pareto_plans", [])
    selected_id = state.get("selected_plan_id", "plan_balanced")
    selected_plan = next((p for p in plans if p.planId == selected_id), plans[0])
    critic = state["critic_report"]
    logs = list(state.get("execution_logs", []))
    committed: dict[str, list[str]] = {}

    if not critic.requiresHumanApproval and critic.passed:
        status = "executed"
        temp_run = _build_run_record(state, status="executed", committed={})
        committed = execute_pareto_plan_in_firestore(
            run=temp_run,
            plan=selected_plan,
            actor_user_id=state["actor_user_id"],
            persist=state.get("persist", True),
        )
        dur = int((time.perf_counter() - t0) * 1000)
        logs = append_log(
            logs,
            agent="execution_coordinator",
            phase="execution",
            tool_name="firestore_directive_executor",
            duration_ms=dur,
            summary=(
                f"Auto-executed {selected_plan.label} within guardrails: "
                f"{len(committed.get('orderIds', []))} order(s), "
                f"{len(committed.get('shipmentIds', []))} reroute(s) committed."
            ),
            details=committed,
        )
    else:
        status = "recovered" if critic.retriesUsed > 0 and critic.passed else "awaiting_approval"
        dur = int((time.perf_counter() - t0) * 1000)
        logs = append_log(
            logs,
            agent="execution_coordinator",
            phase="execution",
            tool_name="governance_gate",
            duration_ms=dur,
            summary=f"Pipeline complete ({status}). Ready for operator review & 1-tap execution on Android.",
            details={"selectedPlanId": selected_id, "requiresApproval": critic.requiresHumanApproval},
        )

    return {
        "final_status": status,
        "committed_records": committed,
        "execution_logs": logs,
    }


def _build_run_record(
    state: SupplyChainGraphState,
    status: str | None = None,
    committed: dict[str, list[str]] | None = None,
) -> AgentRunRecord:
    return AgentRunRecord(
        runId=state["run_id"],
        businessId=state["business_id"],
        triggeredByUserId=state["actor_user_id"],
        executionMode=state.get("execution_mode", "human_in_the_loop"),  # type: ignore[arg-type]
        status=(status or state.get("final_status") or "awaiting_approval"),  # type: ignore[arg-type]
        llmEngine=state.get("llm_engine") or get_llm_mode(),
        scenarioId=state["scenario_id"],
        scenarioTitle=state["scenario_title"],
        budgetCapInr=float(state.get("budget_cap_inr", 120000.0)),
        targetSlaPercent=float(state.get("target_sla_percent", 92.0)),
        injectedDisruptions=state.get("injections", []),
        networkSnapshot=state["network_snapshot"],
        forecasts=state.get("forecasts", []),
        cascadingRisks=state.get("cascading_risks", []),
        baselineKpis=state["baseline_kpis"],
        paretoPlans=state.get("pareto_plans", []),
        selectedPlanId=state.get("selected_plan_id", "plan_balanced"),
        negotiationTranscript=state.get("negotiation_transcript", []),
        criticReport=state["critic_report"],
        executionLogs=state.get("execution_logs", []),
        committedRecords=committed if committed is not None else state.get("committed_records", {}),
        limitations=state.get("limitations", []),
        createdAt=utc_now_iso(),
        updatedAt=utc_now_iso(),
    )


def _compile_langgraph():
    from langgraph.graph import END, StateGraph

    builder = StateGraph(SupplyChainGraphState)
    builder.add_node("demand_forecast", demand_forecast_node)
    builder.add_node("risk_sensing", risk_sensing_node)
    builder.add_node("route_solver", route_solver_node)
    builder.add_node("procurement_negotiator", procurement_negotiator_node)
    builder.add_node("critic_verifier", critic_verifier_node)
    builder.add_node("finalize", finalize_node)

    builder.set_entry_point("demand_forecast")
    builder.add_edge("demand_forecast", "risk_sensing")
    builder.add_edge("risk_sensing", "route_solver")
    builder.add_edge("route_solver", "procurement_negotiator")
    builder.add_conditional_edges(
        "procurement_negotiator",
        _route_after_negotiation,
        {"route_solver": "route_solver", "critic_verifier": "critic_verifier"},
    )
    builder.add_conditional_edges(
        "critic_verifier",
        _route_after_critic,
        {"route_solver": "route_solver", "finalize": "finalize"},
    )
    builder.add_edge("finalize", END)
    return builder.compile()


def _run_cyclic_fallback(initial_state: SupplyChainGraphState) -> SupplyChainGraphState:
    """Identical deterministic state-machine execution if langgraph isn't installed."""
    state: SupplyChainGraphState = dict(initial_state)
    state.update(demand_forecast_node(state))
    state.update(risk_sensing_node(state))
    for _ in range(8):
        state.update(route_solver_node(state))
        state.update(procurement_negotiator_node(state))
        if _route_after_negotiation(state) == "route_solver":
            continue
        state.update(critic_verifier_node(state))
        if _route_after_critic(state) == "route_solver":
            continue
        break
    state.update(finalize_node(state))
    return state


def run_autonomous_control_tower(
    *,
    business_id: str,
    actor_user_id: str,
    businesses: list[dict[str, Any]],
    warehouses: list[dict[str, Any]],
    products: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    orders: list[dict[str, Any]],
    shipments: list[dict[str, Any]],
    disputes: list[dict[str, Any]],
    scenario_id: str | None = None,
    scenario_title: str | None = None,
    custom_disruptions: list[DisruptionInjection] | None = None,
    horizon_days: int = 30,
    budget_cap_inr: float = 120000.0,
    target_sla_percent: float = 92.0,
    execution_mode: str = "human_in_the_loop",
    persist: bool = True,
) -> AgentRunRecord:
    """Executes the full 5-agent cyclic LangGraph workflow and persists the result."""
    preset = get_scenario_by_id(scenario_id)
    injections = list(custom_disruptions or [])
    if preset and not injections:
        injections = list(preset.injections)

    resolved_scenario_id = scenario_id or (preset.scenarioId if preset else "live_telemetry_scan")
    resolved_title = (
        scenario_title
        or (preset.title if preset else "Live Supply Chain Telemetry Optimization")
    )

    run_id = f"run_{uuid.uuid4().hex[:12]}"
    initial_state: SupplyChainGraphState = {
        "run_id": run_id,
        "business_id": business_id,
        "actor_user_id": actor_user_id,
        "scenario_id": resolved_scenario_id,
        "scenario_title": resolved_title,
        "horizon_days": horizon_days,
        "budget_cap_inr": budget_cap_inr,
        "target_sla_percent": target_sla_percent,
        "execution_mode": execution_mode,
        "persist": persist,
        "businesses": businesses,
        "warehouses": warehouses,
        "products": products,
        "inventory": inventory,
        "orders": orders,
        "shipments": shipments,
        "disputes": disputes,
        "injections": injections,
        "execution_logs": [],
        "negotiation_transcript": [],
        "limitations": [
            "Corridor transit speeds use modeled hub distances rather than paid live GPS traffic feeds."
        ],
        "llm_engine": get_llm_mode(),
        "negotiation_round": 0,
        "force_split_transfer": False,
        "relax_budget": False,
        "critic_retries": 0,
    }

    try:
        graph = _compile_langgraph()
        final_state = graph.invoke(initial_state)
    except ImportError:
        final_state = _run_cyclic_fallback(initial_state)

    run_record = _build_run_record(final_state)
    persist_final_run(run_record, persist=persist)
    return run_record
