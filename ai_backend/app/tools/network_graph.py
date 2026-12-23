"""Multi-Tier Supply Chain NetworkX Graph & Cascading Disruption Simulator.

Models Tier-1 Suppliers -> Tier-2 Warehouses -> Tier-3 Demand Hubs with
distance, transit time, capacity, freight cost, and disruption blast-radius
propagation.
"""

from __future__ import annotations

from typing import Any

import networkx as nx

from app.schemas.run_schemas import (
    CascadingRiskItem,
    DisruptionInjection,
    DisruptionScenarioPreset,
    NetworkEdge,
    NetworkNode,
    SupplyNetworkSnapshot,
)
from app.utils.calculations import safe_float

# Deterministic map layout coordinates (0..100 SVG space) for Indian hubs
CITY_COORDS: dict[str, tuple[float, float]] = {
    "rajkot": (14.0, 56.0),
    "vadodara": (25.0, 48.0),
    "surat": (26.0, 62.0),
    "navi mumbai": (30.0, 74.0),
    "mumbai": (29.0, 74.0),
    "pune": (38.0, 76.0),
    "indore": (42.0, 44.0),
    "nagpur": (58.0, 52.0),
    "warangal": (68.0, 68.0),
    "new delhi": (46.0, 16.0),
    "delhi": (46.0, 16.0),
    "bengaluru": (54.0, 88.0),
    "coimbatore": (48.0, 94.0),
}

# Realistic inter-city corridor distances (km)
CORRIDOR_DIST_KM: dict[tuple[str, str], float] = {
    ("rajkot", "surat"): 445.0,
    ("rajkot", "pune"): 860.0,
    ("nagpur", "surat"): 720.0,
    ("nagpur", "pune"): 710.0,
    ("nagpur", "bengaluru"): 1090.0,
    ("warangal", "surat"): 960.0,
    ("warangal", "pune"): 670.0,
    ("warangal", "bengaluru"): 710.0,
    ("coimbatore", "bengaluru"): 365.0,
    ("coimbatore", "pune"): 1180.0,
    ("coimbatore", "surat"): 1520.0,
    ("vadodara", "surat"): 155.0,
    ("vadodara", "pune"): 545.0,
    ("pune", "surat"): 415.0,
    ("surat", "pune"): 415.0,
    ("surat", "new delhi"): 1145.0,
    ("pune", "new delhi"): 1410.0,
    ("bengaluru", "pune"): 840.0,
    ("bengaluru", "surat"): 1240.0,
    ("indore", "surat"): 460.0,
    ("indore", "pune"): 595.0,
}

PRESET_SCENARIOS: list[DisruptionScenarioPreset] = [
    DisruptionScenarioPreset(
        scenarioId="cascade_nh48_surge",
        title="NH-48 Highway Blockade + 50% Cotton Surge",
        subtitle="Cascading 3-tier shock: Rajkot->Surat blocked + festival order spike",
        severity="critical",
        defaultBudgetCapInr=120000.0,
        defaultTargetSlaPercent=94.0,
        injections=[
            DisruptionInjection(
                id="inj-nh48",
                type="corridor_blockade",
                title="NH-48 Rajkot–Surat Corridor Blockade",
                blockedFromCity="Rajkot",
                blockedToCity="Surat",
                severity="critical",
                delayDays=4.5,
                description="Severe highway congestion & bridge repair blocking primary Saurashtra cotton corridor.",
            ),
            DisruptionInjection(
                id="inj-surge",
                type="demand_surge",
                title="50% Festival Textile Demand Surge",
                targetNodeId="biz-kaveri",
                severity="high",
                delayDays=1.0,
                demandMultiplier=1.5,
                description="Unexpected retail restocking surge across Surat and Delhi NCR hubs.",
            ),
        ],
    ),
    DisruptionScenarioPreset(
        scenarioId="tier1_supplier_outage",
        title="Primary Supplier Breakdown (7-Day Outage)",
        subtitle="Saurashtra Cotton Agro Mills offline + tight ₹85k budget cap",
        severity="critical",
        defaultBudgetCapInr=85000.0,
        defaultTargetSlaPercent=92.0,
        injections=[
            DisruptionInjection(
                id="inj-sup-outage",
                type="supplier_outage",
                title="Saurashtra Ginning Mill Equipment Breakdown",
                targetNodeId="biz-saurashtra",
                severity="critical",
                delayDays=7.0,
                capacityReductionRatio=0.9,
                description="90% output loss at primary Rajkot cotton supplier for 7 days.",
            ),
        ],
    ),
    DisruptionScenarioPreset(
        scenarioId="warehouse_saturation_carrier",
        title="Surat Hub Saturation + Carrier Shortage",
        subtitle="Warehouse >95% capacity + 40% road carrier fleet unavailable",
        severity="high",
        defaultBudgetCapInr=110000.0,
        defaultTargetSlaPercent=93.0,
        injections=[
            DisruptionInjection(
                id="inj-wh-sat",
                type="warehouse_saturation",
                title="Kaveri Surat Depot Dock Congestion",
                targetNodeId="wh-surat-1",
                severity="high",
                delayDays=2.5,
                capacityReductionRatio=0.45,
                description="Inbound dock bottleneck reducing usable buffer throughput by 45%.",
            ),
            DisruptionInjection(
                id="inj-carrier",
                type="carrier_shortage",
                title="West Corridor Heavy-Truck Shortage",
                blockedFromCity="Pune",
                blockedToCity="Surat",
                severity="high",
                delayDays=3.0,
                capacityReductionRatio=0.4,
                description="Regional driver shortage slowing standard road transit on Pune–Surat lane.",
            ),
        ],
    ),
    DisruptionScenarioPreset(
        scenarioId="dual_cascade_stress",
        title="Multi-Tier Stress Test (Infeasibility Recovery)",
        subtitle="Blocked corridor + supplier outage + strict ₹65k cap (tests Critic recovery)",
        severity="critical",
        defaultBudgetCapInr=65000.0,
        defaultTargetSlaPercent=95.0,
        injections=[
            DisruptionInjection(
                id="inj-stress-1",
                type="corridor_blockade",
                title="Rajkot–Surat & Nagpur–Surat Weather Closure",
                blockedFromCity="Rajkot",
                blockedToCity="Surat",
                severity="critical",
                delayDays=5.0,
                description="Monsoon highway washout forcing multi-hop warehouse rerouting.",
            ),
            DisruptionInjection(
                id="inj-stress-2",
                type="demand_surge",
                title="65% Emergency Order Surge",
                severity="high",
                delayDays=1.5,
                demandMultiplier=1.65,
                description="High-priority enterprise order wave triggering split-order negotiation.",
            ),
        ],
    ),
]


def get_scenario_presets() -> list[DisruptionScenarioPreset]:
    return PRESET_SCENARIOS


def get_scenario_by_id(scenario_id: str | None) -> DisruptionScenarioPreset | None:
    if not scenario_id:
        return None
    return next((s for s in PRESET_SCENARIOS if s.scenarioId == scenario_id), None)


def _coords_for_city(city: str, fallback_idx: int) -> tuple[float, float]:
    key = (city or "").strip().lower()
    if key in CITY_COORDS:
        return CITY_COORDS[key]
    return (20.0 + (fallback_idx * 17) % 65, 25.0 + (fallback_idx * 23) % 60)


def _distance_km(city_a: str, city_b: str) -> float:
    a = (city_a or "").strip().lower()
    b = (city_b or "").strip().lower()
    if a == b:
        return 45.0
    if (a, b) in CORRIDOR_DIST_KM:
        return CORRIDOR_DIST_KM[(a, b)]
    if (b, a) in CORRIDOR_DIST_KM:
        return CORRIDOR_DIST_KM[(b, a)]
    return 650.0


def build_supply_network(
    business_id: str,
    businesses: list[dict[str, Any]],
    warehouses: list[dict[str, Any]],
    products: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    shipments: list[dict[str, Any]],
    injections: list[DisruptionInjection],
) -> tuple[nx.DiGraph, SupplyNetworkSnapshot, list[CascadingRiskItem]]:
    """Constructs a live multi-tier NetworkX DiGraph & propagates cascading risks."""
    G = nx.DiGraph()
    nodes: list[NetworkNode] = []
    edges: list[NetworkEdge] = []
    node_map: dict[str, NetworkNode] = {}

    blocked_pairs: set[tuple[str, str]] = set()
    disrupted_nodes: dict[str, DisruptionInjection] = {}
    for inj in injections:
        if inj.blockedFromCity and inj.blockedToCity:
            blocked_pairs.add(
                (inj.blockedFromCity.strip().lower(), inj.blockedToCity.strip().lower())
            )
        if inj.targetNodeId:
            disrupted_nodes[inj.targetNodeId] = inj

    # 1. Supplier Nodes (businesses with external active products)
    supplier_stock: dict[str, float] = {}
    supplier_lead: dict[str, list[float]] = {}
    for p in products:
        bid = str(p.get("businessId") or "")
        if not bid or bid == business_id:
            continue
        if str(p.get("listingStatus") or "active") != "active":
            continue
        supplier_stock[bid] = supplier_stock.get(bid, 0.0) + safe_float(
            p.get("availableQuantity")
        )
        dt = p.get("dispatchTime", 3)
        days = float(dt) if isinstance(dt, (int, float)) else 3.0
        supplier_lead.setdefault(bid, []).append(days)

    biz_by_id = {str(b.get("businessId")): b for b in businesses if b.get("businessId")}
    idx = 0
    for bid, stock in list(supplier_stock.items())[:6]:
        b = biz_by_id.get(bid, {})
        addr = b.get("address") or {}
        city = str(addr.get("city") or "Rajkot")
        state = str(addr.get("state") or "Gujarat")
        x, y = _coords_for_city(city, idx)
        idx += 1
        inj = disrupted_nodes.get(bid)
        health: str = "healthy"
        risk_notes: list[str] = []
        eff_stock = stock
        lead = sum(supplier_lead.get(bid, [2.0])) / max(1, len(supplier_lead.get(bid, [2.0])))
        if inj and inj.type == "supplier_outage":
            health = "disrupted"
            eff_stock = round(stock * max(0.05, 1.0 - inj.capacityReductionRatio), 1)
            lead += inj.delayDays
            risk_notes.append(f"{inj.title} (+{inj.delayDays:.1f}d delay)")

        node = NetworkNode(
            id=bid,
            label=str(b.get("businessName") or bid)[:28],
            city=city,
            state=state,
            tier="supplier",
            capacity=stock,
            availableStock=eff_stock,
            leadTimeDays=round(lead, 1),
            health=health,  # type: ignore[arg-type]
            xPercent=x,
            yPercent=y,
            riskNotes=risk_notes,
        )
        nodes.append(node)
        node_map[node.id] = node
        G.add_node(node.id, **node.model_dump())

    # 2. Warehouse Nodes
    wh_stock: dict[str, float] = {}
    for inv in inventory:
        wid = str(inv.get("warehouseId") or "")
        wh_stock[wid] = wh_stock.get(wid, 0.0) + safe_float(inv.get("availableQuantity"))

    for w in warehouses[:6]:
        wid = str(w.get("warehouseId") or "")
        if not wid:
            continue
        addr = w.get("address") or {}
        city = str(addr.get("city") or "Surat")
        state = str(addr.get("state") or "Gujarat")
        x, y = _coords_for_city(city, idx)
        idx += 1
        cap = safe_float(w.get("capacity"), 500.0)
        used = safe_float(w.get("usedCapacityTonnes"), cap * 0.5)
        avail = wh_stock.get(wid, max(0.0, cap - used))
        inj = disrupted_nodes.get(wid)
        health = "healthy"
        risk_notes = []
        if inj and inj.type == "warehouse_saturation":
            health = "disrupted"
            risk_notes.append(f"{inj.title} (-{int(inj.capacityReductionRatio * 100)}% throughput)")
        elif cap > 0 and (used / cap) > 0.85:
            health = "warning"
            risk_notes.append(f"High utilization ({int((used / cap) * 100)}%)")

        node = NetworkNode(
            id=wid,
            label=str(w.get("warehouseName") or wid)[:28],
            city=city,
            state=state,
            tier="warehouse",
            capacity=cap,
            usedCapacity=used,
            availableStock=avail,
            leadTimeDays=1.0,
            health=health,  # type: ignore[arg-type]
            xPercent=x,
            yPercent=y,
            riskNotes=risk_notes,
        )
        nodes.append(node)
        node_map[node.id] = node
        G.add_node(node.id, **node.model_dump())

    # 3. Primary Demand Hub Node (caller's business)
    my_biz = biz_by_id.get(business_id, {})
    my_addr = my_biz.get("address") or {}
    my_city = str(my_addr.get("city") or "Surat")
    my_state = str(my_addr.get("state") or "Gujarat")
    hub_id = f"hub_{business_id}"
    hx, hy = _coords_for_city(my_city, idx)
    surge_inj = next((i for i in injections if i.type == "demand_surge"), None)
    hub_node = NetworkNode(
        id=hub_id,
        label=str(my_biz.get("businessName") or "Primary Demand Hub")[:28],
        city=my_city,
        state=my_state,
        tier="demand_hub",
        health="warning" if surge_inj else "healthy",
        xPercent=min(92.0, hx + 8.0),
        yPercent=max(10.0, hy - 8.0),
        riskNotes=[f"{surge_inj.title} (x{surge_inj.demandMultiplier:.2f})"] if surge_inj else [],
    )
    nodes.append(hub_node)
    node_map[hub_node.id] = hub_node
    G.add_node(hub_node.id, **hub_node.model_dump())

    # 4. Directed Edges: Supplier -> Warehouse, Warehouse -> Warehouse, Warehouse -> Hub
    supplier_nodes = [n for n in nodes if n.tier == "supplier"]
    wh_nodes = [n for n in nodes if n.tier == "warehouse"]

    edge_idx = 0
    for s in supplier_nodes:
        for w in wh_nodes:
            dist = _distance_km(s.city, w.city)
            base_days = max(1.0, round(dist / 350.0 + s.leadTimeDays * 0.5, 1))
            cost_per_unit = round(max(1.5, dist * 0.012), 2)
            pair = (s.city.lower(), w.city.lower())
            is_blocked = pair in blocked_pairs
            status = "blocked" if is_blocked else ("delayed" if s.health == "disrupted" else "active")
            edge_idx += 1
            e = NetworkEdge(
                id=f"edge-{edge_idx}",
                fromNodeId=s.id,
                toNodeId=w.id,
                fromCity=s.city,
                toCity=w.city,
                distanceKm=dist,
                transitDays=base_days + (5.0 if is_blocked else 0.0),
                costPerUnitInr=cost_per_unit,
                mode="standard_road",
                status=status,  # type: ignore[arg-type]
            )
            edges.append(e)
            if not is_blocked:
                G.add_edge(
                    s.id,
                    w.id,
                    weight=e.transitDays * 10.0 + e.costPerUnitInr,
                    distanceKm=dist,
                    transitDays=e.transitDays,
                    costPerUnitInr=e.costPerUnitInr,
                )

    for i, w1 in enumerate(wh_nodes):
        for w2 in wh_nodes:
            if w1.id == w2.id:
                continue
            dist = _distance_km(w1.city, w2.city)
            pair = (w1.city.lower(), w2.city.lower())
            is_blocked = pair in blocked_pairs
            edge_idx += 1
            e = NetworkEdge(
                id=f"edge-{edge_idx}",
                fromNodeId=w1.id,
                toNodeId=w2.id,
                fromCity=w1.city,
                toCity=w2.city,
                distanceKm=dist,
                transitDays=max(1.0, round(dist / 420.0, 1)),
                costPerUnitInr=round(max(1.0, dist * 0.009), 2),
                mode="inter_warehouse",
                status="blocked" if is_blocked else "active",
            )
            edges.append(e)
            if not is_blocked:
                G.add_edge(
                    w1.id,
                    w2.id,
                    weight=e.transitDays * 8.0 + e.costPerUnitInr,
                    distanceKm=dist,
                    transitDays=e.transitDays,
                    costPerUnitInr=e.costPerUnitInr,
                )

    for w in wh_nodes:
        dist = _distance_km(w.city, hub_node.city)
        edge_idx += 1
        e = NetworkEdge(
            id=f"edge-{edge_idx}",
            fromNodeId=w.id,
            toNodeId=hub_node.id,
            fromCity=w.city,
            toCity=hub_node.city,
            distanceKm=dist,
            transitDays=max(0.5, round(dist / 450.0, 1)),
            costPerUnitInr=round(max(0.8, dist * 0.008), 2),
            mode="standard_road",
            status="delayed" if w.health == "disrupted" else "active",
        )
        edges.append(e)
        G.add_edge(
            w.id,
            hub_node.id,
            weight=e.transitDays * 8.0 + e.costPerUnitInr,
            distanceKm=dist,
            transitDays=e.transitDays,
            costPerUnitInr=e.costPerUnitInr,
        )

    # 5. Propagate Cascading Multi-Tier Blast Radius
    cascading_risks: list[CascadingRiskItem] = []
    for inj in injections:
        affected_nodes: list[str] = []
        blocked_corridors: list[str] = []
        if inj.blockedFromCity and inj.blockedToCity:
            blocked_corridors.append(f"{inj.blockedFromCity} -> {inj.blockedToCity}")
            for n in nodes:
                if n.city.lower() in (inj.blockedFromCity.lower(), inj.blockedToCity.lower()):
                    affected_nodes.append(n.label)
        if inj.targetNodeId and inj.targetNodeId in node_map:
            t_node = node_map[inj.targetNodeId]
            affected_nodes.append(t_node.label)
            # Downstream BFS in supply graph
            if inj.targetNodeId in G:
                for desc in nx.descendants(G, inj.targetNodeId):
                    if desc in node_map and node_map[desc].label not in affected_nodes:
                        affected_nodes.append(node_map[desc].label)
        if not affected_nodes:
            affected_nodes = [hub_node.label]

        cascading_risks.append(
            CascadingRiskItem(
                id=inj.id,
                title=inj.title,
                severity=inj.severity,
                category=inj.type,
                affectedNodes=affected_nodes[:5],
                blockedCorridors=blocked_corridors,
                estimatedDelayDays=inj.delayDays,
                impactedOrdersCount=max(1, len(affected_nodes)),
                blastRadiusSummary=(
                    f"Cascades across {len(affected_nodes)} tier node(s): "
                    + " -> ".join(affected_nodes[:4])
                    + (f". Est. delay +{inj.delayDays:.1f}d." if inj.delayDays > 0 else ".")
                ),
            )
        )

    # Also detect live Firestore delayed/disputed shipments
    for shp in shipments:
        st = str(shp.get("currentStatus") or "").lower()
        if st in ("delayed", "disputed"):
            code = str(shp.get("shipmentCode") or shp.get("shipmentId") or "SHP")
            cascading_risks.append(
                CascadingRiskItem(
                    id=f"live-{code}",
                    title=f"Live Shipment {st.title()}: {code}",
                    severity="high",
                    category="live_shipment_disruption",
                    affectedNodes=[
                        str(shp.get("sourceName") or "Origin"),
                        str(shp.get("destinationName") or "Destination"),
                    ],
                    blockedCorridors=[],
                    estimatedDelayDays=2.5,
                    impactedOrdersCount=1,
                    blastRadiusSummary=(
                        f"Active Firestore shipment {code} ({shp.get('productName', 'Goods')}) "
                        f"is currently '{st}' at {shp.get('currentLocationLabel', 'transit')}."
                    ),
                )
            )

    snapshot = SupplyNetworkSnapshot(
        businessId=business_id,
        nodes=nodes,
        edges=edges,
        activeDisruptionCount=len(cascading_risks),
    )
    return G, snapshot, cascading_risks
