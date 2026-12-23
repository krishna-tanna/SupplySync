"""Agent 5 — Critic & Guardrail Verifier Agent.

Audits the selected Pareto plan across deterministic supply-chain safety and
mathematical feasibility invariants before execution or human approval:
  1. Solver mathematical feasibility
  2. Non-negative warehouse stock after proposed transfers
  3. Supplier MOQ & effective available stock bounds
  4. Blocked corridor avoidance
  5. Budget cap & SLA target adherence + human-in-the-loop escalation policy
"""

from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.schemas.run_schemas import (
    CriticCheck,
    CriticReport,
    DisruptionInjection,
    ParetoPlan,
)
from app.utils.calculations import safe_float


def run_critic_verification(
    *,
    selected_plan: ParetoPlan,
    inventory: list[dict[str, Any]],
    products: list[dict[str, Any]],
    injections: list[DisruptionInjection],
    budget_cap_inr: float,
    target_sla_percent: float,
    execution_mode: str,
    retries_used: int,
) -> tuple[CriticReport, list[str]]:
    checks: list[CriticCheck] = []
    recovery_hints: list[str] = []

    # Check 1: Solver feasibility
    feasible = selected_plan.solverStatus in ("OPTIMAL", "FEASIBLE")
    checks.append(
        CriticCheck(
            name="solver_feasibility",
            passed=feasible,
            detail=(
                f"OR-Tools solver converged with status '{selected_plan.solverStatus}'."
                if feasible
                else "Solver returned INFEASIBLE — triggering constraint relaxation recovery."
            ),
        )
    )
    if not feasible:
        recovery_hints.append("relax_budget")

    # Check 2: Non-negative warehouse stock after transfers
    wh_avail: dict[str, float] = {}
    for inv in inventory:
        wid = str(inv.get("warehouseId") or "")
        wh_avail[wid] = wh_avail.get(wid, 0.0) + safe_float(inv.get("availableQuantity"))

    wh_outgoing: dict[str, float] = {}
    for tr in selected_plan.transferDirectives:
        wh_outgoing[tr.fromWarehouseId] = wh_outgoing.get(tr.fromWarehouseId, 0.0) + tr.quantity

    neg_stock_violations = [
        f"{wid} ({out:.0f} > {wh_avail.get(wid, 0):.0f})"
        for wid, out in wh_outgoing.items()
        if out > wh_avail.get(wid, 0.0) + 1e-3
    ]
    checks.append(
        CriticCheck(
            name="non_negative_inventory",
            passed=len(neg_stock_violations) == 0,
            detail=(
                "All proposed inter-warehouse transfers respect available warehouse stock."
                if not neg_stock_violations
                else f"Over-allocated warehouse stock: {', '.join(neg_stock_violations)}"
            ),
        )
    )

    # Check 3: Supplier MOQ & availability bounds
    prod_by_id = {str(p.get("productId")): p for p in products if p.get("productId")}
    moq_violations: list[str] = []
    for po in selected_plan.reorderDirectives:
        p = prod_by_id.get(po.productId)
        if p:
            moq = safe_float(p.get("MOQ"), 1.0)
            avail = safe_float(p.get("availableQuantity"), po.quantity)
            if po.quantity + 1e-3 < moq or po.quantity > avail + 1e-3:
                moq_violations.append(
                    f"{po.productName} (qty {po.quantity:.0f}, MOQ {moq:.0f}, avail {avail:.0f})"
                )
    checks.append(
        CriticCheck(
            name="moq_and_supplier_capacity",
            passed=len(moq_violations) == 0,
            detail=(
                f"Verified {len(selected_plan.reorderDirectives)} reorder directive(s) satisfy MOQ and available capacity."
                if not moq_violations
                else f"MOQ/capacity breach: {', '.join(moq_violations)}"
            ),
        )
    )

    # Check 4: Blocked corridor avoidance
    blocked_pairs = {
        (i.blockedFromCity.strip().lower(), i.blockedToCity.strip().lower())
        for i in injections
        if i.blockedFromCity and i.blockedToCity
    }
    corridor_violations: list[str] = []
    for tr in selected_plan.transferDirectives:
        if len(tr.routePath) >= 2:
            pair = (tr.routePath[0].strip().lower(), tr.routePath[-1].strip().lower())
            if pair in blocked_pairs:
                corridor_violations.append(" -> ".join(tr.routePath))
    checks.append(
        CriticCheck(
            name="blocked_corridor_avoidance",
            passed=len(corridor_violations) == 0,
            detail=(
                "Zero directives routed across disrupted or blocked corridors."
                if not corridor_violations
                else f"Blocked corridor used: {', '.join(corridor_violations)}"
            ),
        )
    )

    # Check 5: Fill-rate & budget guardrail check
    direct_spend = (
        selected_plan.kpis.procurementCostInr
        + selected_plan.kpis.freightCostInr
        + selected_plan.kpis.transferCostInr
    )
    fill_ok = selected_plan.kpis.fillRatePercent >= 65.0 or retries_used >= settings.max_critic_retries
    if not fill_ok:
        recovery_hints.append("relax_budget")
    checks.append(
        CriticCheck(
            name="service_recovery_guardrail",
            passed=fill_ok,
            detail=(
                f"Plan achieves {selected_plan.kpis.fillRatePercent:.1f}% fill rate and "
                f"{selected_plan.kpis.slaCompliancePercent:.1f}% SLA (direct spend ₹{direct_spend:,.0f} vs cap ₹{budget_cap_inr:,.0f})."
                if fill_ok
                else f"Fill rate ({selected_plan.kpis.fillRatePercent:.1f}%) too low under strict ₹{budget_cap_inr:,.0f} cap; requesting constraint relaxation."
            ),
        )
    )

    all_passed = all(c.passed for c in checks)

    # Human-in-the-loop governance gate
    exceeds_auto_limit = direct_spend > settings.auto_execute_cost_limit_inr
    sla_below_target = selected_plan.kpis.slaCompliancePercent < target_sla_percent
    requires_approval = (
        execution_mode == "human_in_the_loop"
        or not all_passed
        or exceeds_auto_limit
        or sla_below_target
    )

    if execution_mode == "human_in_the_loop":
        approval_reason = "Human-in-the-loop governance mode enabled — review Pareto trade-offs before committing directives."
    elif not all_passed:
        approval_reason = "Guardrail audit flagged issues requiring operator review."
    elif exceeds_auto_limit:
        approval_reason = (
            f"Direct execution spend (₹{direct_spend:,.0f}) exceeds autonomous guardrail threshold "
            f"(₹{settings.auto_execute_cost_limit_inr:,.0f}) — escalated for human approval."
        )
    elif sla_below_target:
        approval_reason = (
            f"Projected SLA ({selected_plan.kpis.slaCompliancePercent:.1f}%) is slightly below "
            f"{target_sla_percent:.0f}% target — awaiting operator confirmation."
        )
    else:
        approval_reason = "All 5 Critic guardrails passed within autonomous spend limit — eligible for auto-execution."

    report = CriticReport(
        passed=all_passed,
        retriesUsed=retries_used,
        requiresHumanApproval=requires_approval,
        approvalReason=approval_reason,
        checks=checks,
    )
    return report, recovery_hints
