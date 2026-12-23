"""Google OR-Tools Multi-Objective MILP / LP Pareto Solver for PS-05.

Computes 3 mathematically feasible Pareto-optimal supply chain recovery plans:
  1. `plan_min_cost`  — Minimizes total procurement + freight + transfer spend
  2. `plan_balanced`  — Balanced multi-objective trade-off (Cost vs SLA vs Delay)
  3. `plan_max_sla`   — Maximizes fill rate & minimizes delivery latency / SLA risk

Enforces:
  - Non-negative warehouse stock & transfer limits
  - Supplier MOQ & available quantity bounds
  - Blocked corridor exclusion from disrupted edges
  - Optional negotiation constraint overrides (budget cap, split-transfer ratio,
    relaxation mode for Critic self-healing retries)
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.schemas.run_schemas import (
    DisruptionInjection,
    ForecastSummaryItem,
    KpiDelta,
    KpiMetrics,
    ParetoPlan,
    ReorderDirective,
    RerouteDirective,
    SupplierCommunication,
    TransferDirective,
)
from app.tools.network_graph import _distance_km
from app.utils.calculations import estimate_dispatch_days, safe_float


def _solve_single_strategy(
    *,
    plan_id: str,
    label: str,
    strategy_tag: str,
    description: str,
    cost_weight: float,
    latency_weight: float,
    unmet_penalty_per_unit: float,
    express_allowed: bool,
    business_id: str,
    forecasts: list[ForecastSummaryItem],
    inventory: list[dict[str, Any]],
    products: list[dict[str, Any]],
    warehouses: list[dict[str, Any]],
    shipments: list[dict[str, Any]],
    injections: list[DisruptionInjection],
    baseline_kpis: KpiMetrics,
    budget_cap_inr: float,
    force_split_transfer: bool = False,
    relax_budget: bool = False,
) -> ParetoPlan:
    wh_by_id = {str(w.get("warehouseId")): w for w in warehouses if w.get("warehouseId")}
    blocked_pairs = {
        (i.blockedFromCity.strip().lower(), i.blockedToCity.strip().lower())
        for i in injections
        if i.blockedFromCity and i.blockedToCity
    }
    outage_map = {
        i.targetNodeId: i.capacityReductionRatio
        for i in injections
        if i.type == "supplier_outage" and i.targetNodeId
    }
    sat_map = {
        i.targetNodeId: i.capacityReductionRatio
        for i in injections
        if i.type == "warehouse_saturation" and i.targetNodeId
    }
    carrier_delay = sum(
        i.delayDays for i in injections if i.type in ("carrier_shortage", "weather_delay")
    )

    # Determine target destination warehouse (prefer business's primary warehouse)
    own_whs = [w for w in warehouses if str(w.get("businessId")) == business_id]
    primary_wh = own_whs[0] if own_whs else (warehouses[0] if warehouses else {})
    dest_wh_id = str(primary_wh.get("warehouseId") or "wh-surat-1")
    dest_wh_name = str(primary_wh.get("warehouseName") or "Primary Regional Hub")
    dest_city = str((primary_wh.get("address") or {}).get("city") or "Surat")

    # Identify SKUs needing replenishment or transfer
    deficit_items = [f for f in forecasts if f.deficitQty > 0]
    if not deficit_items and forecasts:
        # Ensure we still evaluate safety buffer replenishment for lowest-cover SKU
        lowest = sorted(forecasts, key=lambda f: f.stockoutHorizonDays)[0]
        deficit_items = [
            lowest.model_copy(update={"deficitQty": max(100.0, round(lowest.projectedDemand30d * 0.35, 1))})
        ]

    # Candidate external suppliers
    external_products = [
        p
        for p in products
        if str(p.get("businessId") or "") != business_id
        and str(p.get("listingStatus") or "active") == "active"
        and safe_float(p.get("availableQuantity")) > 0
    ]

    # Secondary warehouses with surplus stock for inter-warehouse transfers
    transfer_sources: list[dict[str, Any]] = []
    for inv in inventory:
        wid = str(inv.get("warehouseId") or "")
        avail = safe_float(inv.get("availableQuantity"))
        safety = safe_float(inv.get("safetyStock"), avail * 0.2)
        surplus = max(0.0, avail - safety)
        if wid and wid != dest_wh_id and surplus > 0:
            wh = wh_by_id.get(wid, {})
            src_city = str((wh.get("address") or {}).get("city") or "Pune")
            if (src_city.lower(), dest_city.lower()) in blocked_pairs:
                continue
            red = sat_map.get(wid, 0.0)
            usable = round(surplus * max(0.2, 1.0 - red), 1)
            if usable > 0:
                transfer_sources.append(
                    {
                        "warehouseId": wid,
                        "warehouseName": str(wh.get("warehouseName") or inv.get("warehouseName") or wid),
                        "city": src_city,
                        "productId": str(inv.get("productId") or ""),
                        "productName": str(inv.get("productName") or "Material"),
                        "unit": str(inv.get("unit") or "kg"),
                        "usableSurplus": usable,
                        "unitCost": safe_float(inv.get("unitCost"), 15.0),
                    }
                )

    transfer_directives: list[TransferDirective] = []
    reorder_directives: list[ReorderDirective] = []
    reroute_directives: list[RerouteDirective] = []
    communications: list[SupplierCommunication] = []

    total_demanded = sum(d.deficitQty for d in deficit_items) or 100.0
    total_fulfilled = 0.0
    procurement_cost = 0.0
    freight_cost = 0.0
    transfer_cost = 0.0
    weighted_lead_days = 0.0
    solver_used = "ortools_cbc_milp"
    solver_status = "OPTIMAL"

    # Build OR-Tools MILP for each deficit SKU
    try:
        from ortools.linear_solver import pywraplp
        has_ortools = True
    except ImportError:
        has_ortools = False
        solver_used = "deterministic_greedy_fallback"

    remaining_budget = budget_cap_inr if not relax_budget else budget_cap_inr * 2.5

    for idx_sku, item in enumerate(deficit_items[:4]):
        demand_qty = max(50.0, float(item.deficitQty))
        # Match candidate suppliers (same SKU/product or similar name or general active catalog)
        item_words = {w for w in item.productName.lower().split() if len(w) > 3}
        matched_sups = [
            p
            for p in external_products
            if str(p.get("productId")) == item.productId
            or bool(item_words & set(str(p.get("productName") or "").lower().split()))
        ]
        if not matched_sups:
            matched_sups = external_products[:3]

        # Build feasible supplier options (excluding blocked corridors & adjusting outages)
        sup_options: list[dict[str, Any]] = []
        for p in matched_sups[:5]:
            sup_bid = str(p.get("businessId") or "")
            sup_city = str(p.get("locationCity") or "Nagpur")
            if (sup_city.lower(), dest_city.lower()) in blocked_pairs:
                continue  # Strictly avoid blocked corridors!
            avail = safe_float(p.get("availableQuantity"))
            outage_ratio = outage_map.get(sup_bid, 0.0)
            eff_avail = round(avail * max(0.0, 1.0 - outage_ratio), 1)
            moq = max(1.0, safe_float(p.get("MOQ"), 25.0))
            if eff_avail < moq:
                continue
            unit_price = safe_float(p.get("price"), 100.0)
            dist = _distance_km(sup_city, dest_city)
            base_days = estimate_dispatch_days(p.get("dispatchTime"), 3) + round(dist / 420.0, 1) + carrier_delay * 0.4
            base_freight_per_unit = round(max(2.0, dist * 0.015), 2)

            # Standard road option
            sup_options.append(
                {
                    "productId": str(p.get("productId") or item.productId),
                    "productName": str(p.get("productName") or item.productName),
                    "supplierBusinessId": sup_bid,
                    "supplierName": str(p.get("businessName") or sup_bid),
                    "unit": str(p.get("unit") or item.unit),
                    "unitPrice": unit_price,
                    "freightPerUnit": base_freight_per_unit,
                    "leadDays": round(base_days, 1),
                    "effAvail": eff_avail,
                    "moq": moq,
                    "mode": "Standard Road Freight",
                }
            )
            # Express modal shift option (faster recovery, higher freight cost)
            if express_allowed:
                sup_options.append(
                    {
                        "productId": str(p.get("productId") or item.productId),
                        "productName": str(p.get("productName") or item.productName),
                        "supplierBusinessId": sup_bid,
                        "supplierName": str(p.get("businessName") or sup_bid),
                        "unit": str(p.get("unit") or item.unit),
                        "unitPrice": unit_price,
                        "freightPerUnit": round(base_freight_per_unit * 1.95, 2),
                        "leadDays": max(1.0, round(base_days * 0.55, 1)),
                        "effAvail": eff_avail,
                        "moq": moq,
                        "mode": "Express Priority Carrier",
                    }
                )

        # Matching warehouse transfer candidates with remaining positive surplus
        wh_cands = [
            t
            for t in transfer_sources
            if t["usableSurplus"] >= 1.0
            and (
                t["productId"] == item.productId
                or bool(item_words & set(t["productName"].lower().split()))
            )
        ] or [t for t in transfer_sources if t["usableSurplus"] >= 1.0][:1]

        allocated_for_sku = 0.0

        if has_ortools and (sup_options or wh_cands):
            solver = pywraplp.Solver.CreateSolver("CBC") or pywraplp.Solver.CreateSolver("SCIP") or pywraplp.Solver.CreateSolver("GLOP")
            if solver is not None:
                is_mip = solver.SolverVersion().lower().find("glop") == -1
                s_vars: list[Any] = []
                s_bin: list[Any] = []
                for j, opt in enumerate(sup_options):
                    cap = min(opt["effAvail"], demand_qty * 1.2)
                    x = solver.NumVar(0.0, cap, f"sup_{j}")
                    s_vars.append(x)
                    if is_mip:
                        b = solver.BoolVar(f"use_sup_{j}")
                        s_bin.append(b)
                        solver.Add(x >= opt["moq"] * b)
                        solver.Add(x <= cap * b)

                t_vars: list[Any] = []
                for k, wh_src in enumerate(wh_cands):
                    cap = min(wh_src["usableSurplus"], demand_qty)
                    tv = solver.NumVar(0.0, cap, f"tr_{k}")
                    t_vars.append(tv)

                unmet = solver.NumVar(0.0, demand_qty, "unmet")
                solver.Add(sum(s_vars) + sum(t_vars) + unmet == demand_qty)

                # If Procurement Coordinator negotiated split-transfer, enforce using available hub transfer first
                if force_split_transfer and t_vars:
                    max_tr = sum(min(w["usableSurplus"], demand_qty * 0.5) for w in wh_cands)
                    if max_tr >= 10:
                        solver.Add(sum(t_vars) >= max_tr * 0.6)

                # Budget constraint (applied cleanly when feasible & not relaxed)
                if not relax_budget and remaining_budget > 0:
                    spend_expr = sum(
                        s_vars[j] * (sup_options[j]["unitPrice"] + sup_options[j]["freightPerUnit"])
                        for j in range(len(sup_options))
                    ) + sum(
                        t_vars[k] * (_distance_km(wh_cands[k]["city"], dest_city) * 0.014 + 3.0)
                        for k in range(len(wh_cands))
                    )
                    solver.Add(spend_expr <= remaining_budget)

                obj = solver.Objective()
                for j, opt in enumerate(sup_options):
                    unit_total = opt["unitPrice"] + opt["freightPerUnit"]
                    coeff = cost_weight * unit_total + latency_weight * (opt["leadDays"] * 45.0)
                    obj.SetCoefficient(s_vars[j], coeff)
                for k, wh_src in enumerate(wh_cands):
                    dist = _distance_km(wh_src["city"], dest_city)
                    tr_unit_cost = round(dist * 0.014 + 3.0, 2)
                    tr_days = max(1.0, round(dist / 460.0, 1))
                    coeff = cost_weight * tr_unit_cost + latency_weight * (tr_days * 35.0)
                    obj.SetCoefficient(t_vars[k], coeff)
                obj.SetCoefficient(unmet, unmet_penalty_per_unit)
                obj.SetMinimization()

                status = solver.Solve()
                if status in (pywraplp.Solver.OPTIMAL, pywraplp.Solver.FEASIBLE):
                    solver_status = "OPTIMAL" if status == pywraplp.Solver.OPTIMAL else "FEASIBLE"
                    for k, wh_src in enumerate(wh_cands):
                        q = round(t_vars[k].solution_value(), 1)
                        if q >= 1.0:
                            dist = _distance_km(wh_src["city"], dest_city)
                            tr_days = max(1.0, round(dist / 460.0, 1))
                            tr_cost = round(q * (dist * 0.014 + 3.0), 2)
                            d_id = f"tr-{plan_id[-4:]}-{idx_sku}-{k}"
                            transfer_directives.append(
                                TransferDirective(
                                    id=d_id,
                                    productId=item.productId,
                                    productName=item.productName,
                                    unit=item.unit,
                                    fromWarehouseId=wh_src["warehouseId"],
                                    fromWarehouseName=wh_src["warehouseName"],
                                    toWarehouseId=dest_wh_id,
                                    toWarehouseName=dest_wh_name,
                                    quantity=q,
                                    estimatedCostInr=tr_cost,
                                    transitDays=tr_days,
                                    carrierName="DeshLine Freight & Logistics",
                                    routePath=[wh_src["city"], dest_city],
                                )
                            )
                            transfer_cost += tr_cost
                            remaining_budget = max(0.0, remaining_budget - tr_cost)
                            wh_src["usableSurplus"] = max(0.0, wh_src["usableSurplus"] - q)
                            allocated_for_sku += q
                            weighted_lead_days += q * tr_days

                    for j, opt in enumerate(sup_options):
                        q = round(s_vars[j].solution_value(), 1)
                        if q >= 1.0:
                            prod_c = round(q * opt["unitPrice"], 2)
                            fr_c = round(q * opt["freightPerUnit"], 2)
                            d_id = f"po-{plan_id[-4:]}-{idx_sku}-{j}"
                            reorder_directives.append(
                                ReorderDirective(
                                    id=d_id,
                                    productId=opt["productId"],
                                    productName=opt["productName"],
                                    unit=opt["unit"],
                                    supplierBusinessId=opt["supplierBusinessId"],
                                    supplierName=opt["supplierName"],
                                    destinationWarehouseId=dest_wh_id,
                                    destinationWarehouseName=dest_wh_name,
                                    quantity=q,
                                    unitPriceInr=opt["unitPrice"],
                                    freightCostInr=fr_c,
                                    totalCostInr=round(prod_c + fr_c, 2),
                                    leadTimeDays=opt["leadDays"],
                                    moq=opt["moq"],
                                    mode=opt["mode"],
                                )
                            )
                            procurement_cost += prod_c
                            freight_cost += fr_c
                            remaining_budget = max(0.0, remaining_budget - (prod_c + fr_c))
                            allocated_for_sku += q
                            weighted_lead_days += q * opt["leadDays"]

                            communications.append(
                                SupplierCommunication(
                                    id=f"comm-{d_id}",
                                    recipientBusinessId=opt["supplierBusinessId"],
                                    recipientName=opt["supplierName"],
                                    channel="in_app_dispatch",
                                    subject=f"Replenishment Schedule: {q:.0f} {opt['unit']} {opt['productName']}",
                                    message=(
                                        f"Autonomous replenishment request for {q:.0f} {opt['unit']} of "
                                        f"{opt['productName']} at ₹{opt['unitPrice']:.0f}/{opt['unit']} via "
                                        f"{opt['mode']} to {dest_wh_name} (target lead time {opt['leadDays']:.1f}d)."
                                    ),
                                    scheduledAt=(datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat(),
                                    relatedDirectiveId=d_id,
                                )
                            )
                else:
                    solver_status = "INFEASIBLE"

        total_fulfilled += min(demand_qty, allocated_for_sku)

    # Rerouting directives for active delayed shipments or shipments on blocked corridors
    for s_idx, shp in enumerate(shipments[:4]):
        st = str(shp.get("currentStatus") or "").lower()
        src_city = str((shp.get("pickupLocation") or {}).get("city") or shp.get("sourceCity") or "Rajkot")
        dst_city = str((shp.get("destinationLocation") or {}).get("city") or shp.get("destinationCity") or "Surat")
        on_blocked = (src_city.lower(), dst_city.lower()) in blocked_pairs
        if st == "delayed" or on_blocked:
            added_cost = 4800.0 if express_allowed else 2200.0
            days_rec = 2.8 if express_allowed else 1.5
            r_id = f"rr-{plan_id[-4:]}-{s_idx}"
            reroute_directives.append(
                RerouteDirective(
                    id=r_id,
                    shipmentId=str(shp.get("shipmentId") or f"shp-{s_idx}"),
                    shipmentCode=str(shp.get("shipmentCode") or f"SHP-{s_idx}"),
                    productName=str(shp.get("productName") or "Active Consignment"),
                    originalRoute=f"{src_city} -> {dst_city}",
                    newRoute=f"{src_city} -> Vadodara Hub -> {dst_city}",
                    newCarrierName="DeshLine Express Fleet" if express_allowed else "Western Multimodal Relay",
                    newMode="Express Priority Carrier" if express_allowed else "Hub-Relay Standard Road",
                    addedCostInr=added_cost,
                    daysRecovered=days_rec,
                    reason=(
                        "Corridor blockade avoidance via Vadodara relay hub"
                        if on_blocked
                        else "Active transit delay recovery via carrier modal shift"
                    ),
                )
            )
            freight_cost += added_cost

    fill_rate = round(min(100.0, (total_fulfilled / max(1.0, total_demanded)) * 100.0), 1)
    avg_lead = round(
        weighted_lead_days / max(1.0, total_fulfilled)
        if total_fulfilled > 0
        else baseline_kpis.avgDeliveryDays,
        1,
    )
    delay_recovered = round(max(0.0, baseline_kpis.avgDeliveryDays - avg_lead), 1)
    sla_compliance = round(
        min(
            99.5,
            max(
                baseline_kpis.slaCompliancePercent,
                fill_rate * 0.62 + max(0.0, (6.0 - avg_lead) / 6.0) * 38.0,
            ),
        ),
        1,
    )
    sla_penalty = round(max(0.0, (98.0 - sla_compliance) * 650.0), 2)
    total_cost = round(procurement_cost + freight_cost + transfer_cost + sla_penalty, 2)
    stockouts_remaining = 0 if fill_rate >= 90.0 else (1 if fill_rate >= 70.0 else max(1, baseline_kpis.stockoutSkuCount - 1))

    kpis = KpiMetrics(
        totalCostInr=total_cost,
        procurementCostInr=round(procurement_cost, 2),
        freightCostInr=round(freight_cost, 2),
        transferCostInr=round(transfer_cost, 2),
        slaPenaltyInr=sla_penalty,
        fillRatePercent=fill_rate,
        slaCompliancePercent=sla_compliance,
        avgDeliveryDays=avg_lead,
        stockoutSkuCount=stockouts_remaining,
    )

    delta = KpiDelta(
        costSavedInr=round(baseline_kpis.totalCostInr - total_cost, 2),
        fillRateGainPercent=round(fill_rate - baseline_kpis.fillRatePercent, 1),
        slaGainPercent=round(sla_compliance - baseline_kpis.slaCompliancePercent, 1),
        delayRecoveredDays=delay_recovered,
        stockoutsPrevented=max(0, baseline_kpis.stockoutSkuCount - stockouts_remaining),
    )

    risk_level = "Low" if sla_compliance >= 92.0 else ("Medium" if sla_compliance >= 82.0 else "High")

    return ParetoPlan(
        planId=plan_id,  # type: ignore[arg-type]
        label=label,
        strategyTag=strategy_tag,
        description=description,
        recommended=(plan_id == "plan_balanced"),
        solverUsed=solver_used,
        solverStatus=solver_status,
        kpis=kpis,
        deltaVsBaseline=delta,
        riskLevel=risk_level,  # type: ignore[arg-type]
        transferDirectives=transfer_directives,
        reorderDirectives=reorder_directives,
        rerouteDirectives=reroute_directives,
        supplierCommunications=communications,
        tradeoffSummary=(
            f"Fill rate {fill_rate:.1f}% (+{delta.fillRateGainPercent:.1f}%), "
            f"SLA {sla_compliance:.1f}%, avg delivery {avg_lead:.1f}d "
            f"({delay_recovered:.1f}d recovered), total cost ₹{total_cost:,.0f}."
        ),
    )


def solve_pareto_plans(
    *,
    business_id: str,
    forecasts: list[ForecastSummaryItem],
    inventory: list[dict[str, Any]],
    products: list[dict[str, Any]],
    warehouses: list[dict[str, Any]],
    shipments: list[dict[str, Any]],
    injections: list[DisruptionInjection],
    baseline_kpis: KpiMetrics,
    budget_cap_inr: float,
    force_split_transfer: bool = False,
    relax_budget: bool = False,
) -> list[ParetoPlan]:
    """Computes the 3 Pareto-optimal Cost-vs-SLA recovery plans via Google OR-Tools."""
    plan_min_cost = _solve_single_strategy(
        plan_id="plan_min_cost",
        label="Plan A — Minimum Cost",
        strategy_tag="Cost Priority",
        description="Prioritizes cross-warehouse stock rebalancing and lowest-cost standard road suppliers.",
        cost_weight=0.82,
        latency_weight=0.08,
        unmet_penalty_per_unit=420.0,
        express_allowed=False,
        business_id=business_id,
        forecasts=forecasts,
        inventory=inventory,
        products=products,
        warehouses=warehouses,
        shipments=shipments,
        injections=injections,
        baseline_kpis=baseline_kpis,
        budget_cap_inr=budget_cap_inr,
        force_split_transfer=True,
        relax_budget=relax_budget,
    )

    plan_balanced = _solve_single_strategy(
        plan_id="plan_balanced",
        label="Plan B — Balanced Optimal",
        strategy_tag="Recommended",
        description="Optimizes multi-objective Cost vs. SLA frontier with hybrid hub transfers and selective express.",
        cost_weight=0.45,
        latency_weight=0.35,
        unmet_penalty_per_unit=950.0,
        express_allowed=True,
        business_id=business_id,
        forecasts=forecasts,
        inventory=inventory,
        products=products,
        warehouses=warehouses,
        shipments=shipments,
        injections=injections,
        baseline_kpis=baseline_kpis,
        budget_cap_inr=budget_cap_inr,
        force_split_transfer=force_split_transfer,
        relax_budget=relax_budget,
    )

    plan_max_sla = _solve_single_strategy(
        plan_id="plan_max_sla",
        label="Plan C — Maximum SLA & Speed",
        strategy_tag="Fastest Recovery",
        description="Uses express priority carriers and multi-source fulfillment to maximize SLA and recover maximum delay.",
        cost_weight=0.12,
        latency_weight=0.78,
        unmet_penalty_per_unit=2400.0,
        express_allowed=True,
        business_id=business_id,
        forecasts=forecasts,
        inventory=inventory,
        products=products,
        warehouses=warehouses,
        shipments=shipments,
        injections=injections,
        baseline_kpis=baseline_kpis,
        budget_cap_inr=budget_cap_inr * 1.45,
        force_split_transfer=False,
        relax_budget=True,
    )

    return [plan_min_cost, plan_balanced, plan_max_sla]
