"""Agent 3 — Route & Allocation Optimization Agent.

Libraries used:
  - networkx: models warehouses & destination hubs as a weighted graph to compute
    least-cost / shortest multi-hop transfer paths.
  - ortools (Linear Solver / pywraplp): solves optimal stock allocation across
    available warehouses subject to capacity constraints.

Honesty note:
  - Does NOT claim real-time traffic optimization (no live traffic API configured).
"""

from __future__ import annotations

from typing import Any

from app.schemas.recommendation import AIRecommendationRecord
from app.services.recommendation_service import make_rec_id
from app.utils.calculations import safe_float


def run_route_allocation(
    business_id: str,
    warehouses: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    target_product_id: str | None = None,
    target_quantity: float | None = None,
    destination_city: str | None = None,
) -> tuple[list[AIRecommendationRecord], list[str]]:
    limitations: list[str] = [
        "Route recommendations use static warehouse/city topology only — no live traffic or GPS feed is connected."
    ]

    if not warehouses:
        limitations.append("No active warehouses found in Firestore.")
        return [], limitations

    # Filter relevant inventory holding available quantity
    relevant_inv = [
        inv for inv in inventory
        if safe_float(inv.get("availableQuantity")) > 0
        and (not target_product_id or str(inv.get("productId")) == target_product_id)
    ]

    if not relevant_inv:
        limitations.append("No available inventory records found to optimize allocation.")
        return [], limitations

    wh_by_id = {str(w.get("warehouseId")): w for w in warehouses if w.get("warehouseId")}
    demand = float(target_quantity or sum(safe_float(i.get("availableQuantity")) * 0.25 for i in relevant_inv[:3]))
    if demand <= 0:
        demand = 100.0

    # Build a simple NetworkX graph connecting warehouses -> destination
    dest_label = (destination_city or "Destination Hub").strip()
    route_path: list[str] = []
    solver_used = "greedy_fallback"

    try:
        import networkx as nx

        G = nx.Graph()
        for w in warehouses:
            wid = str(w.get("warehouseId"))
            city = str((w.get("address") or {}).get("city") or w.get("warehouseName") or wid)
            cap_avail = max(1.0, safe_float(w.get("availableCapacityTonnes"), 100.0))
            G.add_node(wid, label=city, capacity=cap_avail)
            # Assign heuristic edge weight: same city cheaper than cross-city
            edge_cost = 1.0 if dest_label.lower() in city.lower() else 3.0
            G.add_edge(wid, dest_label, weight=edge_cost)

        # Inter-warehouse edges for multi-hop transfer options
        wh_ids = list(wh_by_id.keys())
        for i in range(len(wh_ids)):
            for j in range(i + 1, len(wh_ids)):
                w1 = (wh_by_id[wh_ids[i]].get("address") or {}).get("state", "")
                w2 = (wh_by_id[wh_ids[j]].get("address") or {}).get("state", "")
                G.add_edge(wh_ids[i], wh_ids[j], weight=1.5 if w1 == w2 else 4.0)

        first_wid = str(relevant_inv[0].get("warehouseId") or wh_ids[0])
        if first_wid in G and dest_label in G:
            route_path = nx.shortest_path(G, first_wid, dest_label, weight="weight")
    except ImportError:
        limitations.append("networkx not installed; graph routing skipped.")

    # Solve warehouse quantity allocation via OR-Tools LP solver if installed
    allocations: list[dict[str, Any]] = []
    try:
        from ortools.linear_solver import pywraplp

        solver = pywraplp.Solver.CreateSolver("GLOP")
        if solver is not None:
            vars_map: dict[int, Any] = {}
            for idx, inv in enumerate(relevant_inv):
                avail = safe_float(inv.get("availableQuantity"))
                vars_map[idx] = solver.NumVar(0.0, avail, f"x_{idx}")

            # Meet up to total available stock
            total_avail = sum(safe_float(i.get("availableQuantity")) for i in relevant_inv)
            target = min(demand, total_avail)
            solver.Add(sum(vars_map.values()) >= target)

            objective = solver.Objective()
            for idx, inv in enumerate(relevant_inv):
                wh = wh_by_id.get(str(inv.get("warehouseId")), {})
                wh_city = str((wh.get("address") or {}).get("city") or "")
                unit_cost = safe_float(inv.get("unitCost"), 10.0)
                # Prefer same-city warehouse to reduce transfer cost
                loc_factor = 0.85 if destination_city and destination_city.lower() in wh_city.lower() else 1.0
                objective.SetCoefficient(vars_map[idx], max(1.0, unit_cost * loc_factor))
            objective.SetMinimization()

            status = solver.Solve()
            if status == pywraplp.Solver.OPTIMAL:
                solver_used = "ortools_glop_lp"
                for idx, inv in enumerate(relevant_inv):
                    qty = round(vars_map[idx].solution_value(), 2)
                    if qty > 0:
                        wh = wh_by_id.get(str(inv.get("warehouseId")), {})
                        allocations.append(
                            {
                                "warehouseId": inv.get("warehouseId"),
                                "warehouseName": wh.get("warehouseName") or inv.get("warehouseName"),
                                "productId": inv.get("productId"),
                                "productName": inv.get("productName"),
                                "allocatedQuantity": qty,
                                "unit": inv.get("unit"),
                            }
                        )
    except ImportError:
        limitations.append("ortools not installed; using greedy lowest-unit-cost allocation.")

    if not allocations:
        remaining = demand
        sorted_inv = sorted(relevant_inv, key=lambda x: safe_float(x.get("unitCost"), 10.0))
        for inv in sorted_inv:
            if remaining <= 0:
                break
            take = min(remaining, safe_float(inv.get("availableQuantity")))
            if take > 0:
                wh = wh_by_id.get(str(inv.get("warehouseId")), {})
                allocations.append(
                    {
                        "warehouseId": inv.get("warehouseId"),
                        "warehouseName": wh.get("warehouseName") or inv.get("warehouseName"),
                        "productId": inv.get("productId"),
                        "productName": inv.get("productName"),
                        "allocatedQuantity": round(take, 2),
                        "unit": inv.get("unit"),
                    }
                )
                remaining -= take

    summary_parts = [
        f"{a['allocatedQuantity']:.0f} {a.get('unit') or 'units'} from {a['warehouseName']}"
        for a in allocations
    ]
    rec_id = make_rec_id("route", business_id, target_product_id or "portfolio")
    rec = AIRecommendationRecord(
        recommendationId=rec_id,
        agentName="route_allocation",
        businessId=business_id,
        relatedRecordIds=[str(a["warehouseId"]) for a in allocations if a.get("warehouseId")],
        recommendation=(
            f"Recommended warehouse allocation toward {dest_label}: " + "; ".join(summary_parts) + "."
        ),
        explanation=(
            f"Computed via {solver_used}"
            + (f" with NetworkX path {' -> '.join(route_path)}" if route_path else "")
            + ". Constraints: available stock bounds & destination city proximity. No live traffic data used."
        ),
        supportingData={
            "title": f"Warehouse Allocation Plan ({dest_label})",
            "solverUsed": solver_used,
            "routePath": route_path,
            "allocations": allocations,
            "targetDemand": round(demand, 2),
            "confidencePercent": 78 if solver_used == "ortools_glop_lp" else 65,
            "severity": "low",
            "limitations": limitations,
        },
    )
    return [rec], limitations
