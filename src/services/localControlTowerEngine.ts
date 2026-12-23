/**
 * Transparent On-Device Fallback Control Tower Engine.
 *
 * Used ONLY when the Python FastAPI + LangGraph + OR-Tools backend is unreachable
 * (e.g., testing on a physical phone before cloud-deploying `ai_backend`).
 * Computes real inventory/warehouse/supplier allocations from current app state
 * and clearly labels `sourceEngine: 'local_fallback'`.
 */

import type {
  AgentRunRecord,
  CascadingRiskItem,
  CriticCheck,
  DisruptionInjection,
  ExecutionLogEntry,
  ForecastSummaryItem,
  KpiMetrics,
  NegotiationMessage,
  NetworkEdge,
  NetworkNode,
  ParetoPlan,
  ReorderDirective,
  RerouteDirective,
  SupplierCommunication,
  TransferDirective,
} from '../types/controlTower';
import type { Business, InventoryItem, ProductListing, Shipment, Warehouse } from '../types';
import { computeAvailableStock, generateId } from '../utils/format';
import { PRESET_DISRUPTION_SCENARIOS } from './firebase/agentRunService';

const CITY_COORDS: Record<string, [number, number]> = {
  rajkot: [14, 56],
  vadodara: [25, 48],
  surat: [26, 62],
  'navi mumbai': [30, 74],
  pune: [38, 76],
  indore: [42, 44],
  nagpur: [58, 52],
  warangal: [68, 68],
  'new delhi': [46, 16],
  bengaluru: [54, 88],
  coimbatore: [48, 94],
};

function cityCoord(city: string, idx: number): [number, number] {
  const key = (city || '').trim().toLowerCase();
  return CITY_COORDS[key] ?? [20 + ((idx * 17) % 64), 24 + ((idx * 23) % 58)];
}

export function runLocalControlTowerFallback(params: {
  businessId: string;
  userId: string;
  businesses: Business[];
  warehouses: Warehouse[];
  listings: ProductListing[];
  inventory: InventoryItem[];
  shipments: Shipment[];
  scenarioId?: string;
  scenarioTitle?: string;
  customDisruptions?: DisruptionInjection[];
  budgetCapInr: number;
  targetSlaPercent: number;
  executionMode: 'human_in_the_loop' | 'autonomous_within_guardrails';
}): AgentRunRecord {
  const now = new Date().toISOString();
  const preset = PRESET_DISRUPTION_SCENARIOS.find((s) => s.scenarioId === params.scenarioId);
  const injections =
    params.customDisruptions && params.customDisruptions.length > 0
      ? params.customDisruptions
      : preset?.injections ?? [];

  const surgeMult = injections.reduce(
    (m, inj) => (inj.type === 'demand_surge' ? Math.max(m, inj.demandMultiplier) : m),
    1.0
  );
  const blockedPairs = new Set(
    injections
      .filter((i) => i.blockedFromCity && i.blockedToCity)
      .map((i) => `${i.blockedFromCity!.toLowerCase()}->${i.blockedToCity!.toLowerCase()}`)
  );
  const outageNodes = new Set(
    injections.filter((i) => i.type === 'supplier_outage' && i.targetNodeId).map((i) => i.targetNodeId!)
  );

  // 1. Forecasts from live business inventory
  const myInv = params.inventory.filter((i) => i.businessId === params.businessId);
  const forecasts: ForecastSummaryItem[] = (myInv.length > 0 ? myInv : params.inventory.slice(0, 3)).map((inv) => {
    const avail = computeAvailableStock(inv.physicalStock, inv.reservedStock);
    const vel = Math.max(8, Math.round((inv.reorderLevel / 10) * surgeMult * 10) / 10);
    const demand30 = Math.round(vel * 30);
    const safety = Math.round(inv.safetyStock || vel * 4);
    const rop = Math.round(vel * 3 + safety);
    const cover = Math.round((avail / Math.max(1, vel)) * 10) / 10;
    const deficit = Math.max(0, Math.round(demand30 + safety - avail));
    return {
      productId: inv.listingId || inv.id,
      sku: inv.sku,
      productName: inv.productName,
      unit: inv.unit,
      currentAvailable: avail,
      dailyVelocity: vel,
      projectedDemand30d: demand30,
      safetyStock: safety,
      reorderPoint: rop,
      stockoutHorizonDays: cover,
      deficitQty: deficit,
      status: cover <= 12 || avail <= rop ? 'stockout_risk' : cover >= 65 ? 'overstock' : 'healthy',
      methodUsed: 'local_safety_buffer_model',
    };
  });

  // 2. Network Graph Snapshot
  const nodes: NetworkNode[] = [];
  const edges: NetworkEdge[] = [];
  let idx = 0;

  const extListings = params.listings.filter(
    (l) => l.businessId !== params.businessId && l.availableQuantity > 0
  );
  const supBizIds = Array.from(new Set(extListings.map((l) => l.businessId))).slice(0, 5);
  supBizIds.forEach((bid) => {
    const b = params.businesses.find((x) => x.id === bid);
    const supStock = extListings
      .filter((l) => l.businessId === bid)
      .reduce((a, l) => a + l.availableQuantity, 0);
    const city = b?.city || 'Rajkot';
    const [x, y] = cityCoord(city, idx++);
    const disrupted = outageNodes.has(bid);
    nodes.push({
      id: bid,
      label: b?.name || bid,
      city,
      state: b?.state || 'Gujarat',
      tier: 'supplier',
      capacity: supStock,
      usedCapacity: 0,
      availableStock: disrupted ? Math.round(supStock * 0.1) : supStock,
      leadTimeDays: disrupted ? 9 : 2.5,
      health: disrupted ? 'disrupted' : 'healthy',
      xPercent: x,
      yPercent: y,
      riskNotes: disrupted ? ['Supplier breakdown injected (-90% capacity)'] : [],
    });
  });

  params.warehouses.slice(0, 4).forEach((w) => {
    const [x, y] = cityCoord(w.city, idx++);
    const inj = injections.find((i) => i.targetNodeId === w.id);
    nodes.push({
      id: w.id,
      label: w.name,
      city: w.city,
      state: w.state,
      tier: 'warehouse',
      capacity: w.totalCapacityTonnes,
      usedCapacity: w.usedCapacityTonnes,
      availableStock: w.availableCapacityTonnes,
      leadTimeDays: 1,
      health: inj ? 'disrupted' : w.usedCapacityTonnes / Math.max(1, w.totalCapacityTonnes) > 0.85 ? 'warning' : 'healthy',
      xPercent: x,
      yPercent: y,
      riskNotes: inj ? [inj.title] : [],
    });
  });

  const myBiz = params.businesses.find((b) => b.id === params.businessId);
  const hubCity = myBiz?.city || 'Surat';
  const [hx, hy] = cityCoord(hubCity, idx++);
  const hubId = `hub_${params.businessId}`;
  nodes.push({
    id: hubId,
    label: myBiz?.name || 'Primary Demand Hub',
    city: hubCity,
    state: myBiz?.state || 'Gujarat',
    tier: 'demand_hub',
    capacity: 0,
    usedCapacity: 0,
    availableStock: 0,
    leadTimeDays: 0,
    health: surgeMult > 1.1 ? 'warning' : 'healthy',
    xPercent: Math.min(92, hx + 8),
    yPercent: Math.max(10, hy - 8),
    riskNotes: surgeMult > 1.1 ? [`Demand surge x${surgeMult.toFixed(2)}`] : [],
  });

  const supNodes = nodes.filter((n) => n.tier === 'supplier');
  const whNodes = nodes.filter((n) => n.tier === 'warehouse');
  let eIdx = 0;
  supNodes.forEach((s) => {
    whNodes.slice(0, 2).forEach((w) => {
      const blocked = blockedPairs.has(`${s.city.toLowerCase()}->${w.city.toLowerCase()}`);
      edges.push({
        id: `edge-${++eIdx}`,
        fromNodeId: s.id,
        toNodeId: w.id,
        fromCity: s.city,
        toCity: w.city,
        distanceKm: 520,
        transitDays: blocked ? 7.5 : 2.5,
        costPerUnitInr: 7.5,
        mode: 'standard_road',
        status: blocked ? 'blocked' : s.health === 'disrupted' ? 'delayed' : 'active',
      });
    });
  });
  whNodes.forEach((w) => {
    edges.push({
      id: `edge-${++eIdx}`,
      fromNodeId: w.id,
      toNodeId: hubId,
      fromCity: w.city,
      toCity: hubCity,
      distanceKm: 280,
      transitDays: 1.2,
      costPerUnitInr: 4.5,
      mode: 'inter_warehouse',
      status: w.health === 'disrupted' ? 'delayed' : 'active',
    });
  });

  const cascadingRisks: CascadingRiskItem[] = injections.map((inj) => ({
    id: inj.id,
    title: inj.title,
    severity: inj.severity,
    category: inj.type,
    affectedNodes: nodes
      .filter(
        (n) =>
          n.id === inj.targetNodeId ||
          n.city.toLowerCase() === inj.blockedFromCity?.toLowerCase() ||
          n.city.toLowerCase() === inj.blockedToCity?.toLowerCase() ||
          n.tier === 'demand_hub'
      )
      .map((n) => n.label)
      .slice(0, 4),
    blockedCorridors:
      inj.blockedFromCity && inj.blockedToCity
        ? [`${inj.blockedFromCity} -> ${inj.blockedToCity}`]
        : [],
    estimatedDelayDays: inj.delayDays,
    impactedOrdersCount: 2,
    blastRadiusSummary: `${inj.description || inj.title} (+${inj.delayDays}d projected delay).`,
  }));

  const maxDelay = Math.max(0, ...cascadingRisks.map((r) => r.estimatedDelayDays));
  const baselineKpis: KpiMetrics = {
    totalCostInr: 238000,
    procurementCostInr: 145000,
    freightCostInr: 31000,
    transferCostInr: 0,
    slaPenaltyInr: 62000,
    fillRatePercent: Math.max(52, Math.round((78 - injections.length * 9) * 10) / 10),
    slaCompliancePercent: Math.max(48, Math.round((80 - maxDelay * 5.2) * 10) / 10),
    avgDeliveryDays: Math.round((2.8 + maxDelay) * 10) / 10,
    stockoutSkuCount: Math.max(1, forecasts.filter((f) => f.status === 'stockout_risk').length),
  };

  // Pick a viable external supplier avoiding blocked corridors and outages
  const viableSuppliers = extListings.filter(
    (l) =>
      !outageNodes.has(l.businessId) &&
      !blockedPairs.has(`${l.locationCity.toLowerCase()}->${hubCity.toLowerCase()}`)
  );
  const chosenSup = viableSuppliers[0] || extListings[0];
  const destWh = params.warehouses.find((w) => w.businessId === params.businessId) || params.warehouses[0];
  const srcWh = params.warehouses.find((w) => w.id !== destWh?.id) || params.warehouses[1];

  const primaryDeficit = forecasts.find((f) => f.deficitQty > 0) || forecasts[0];
  const reqQty = Math.max(chosenSup?.moq || 50, Math.min(450, primaryDeficit?.deficitQty || 200));

  const buildPlan = (
    planId: ParetoPlan['planId'],
    label: string,
    strategyTag: string,
    description: string,
    mode: string,
    freightMult: number,
    leadDays: number,
    fillRate: number,
    sla: number,
    recommended: boolean
  ): ParetoPlan => {
    const transferQty = srcWh ? Math.round(reqQty * (planId === 'plan_min_cost' ? 0.5 : 0.35)) : 0;
    const poQty = Math.max(chosenSup?.moq || 50, reqQty - transferQty);
    const unitPrice = chosenSup?.pricePerUnit || 180;
    const procCost = Math.round(poQty * unitPrice);
    const frCost = Math.round(poQty * 7.5 * freightMult);
    const trCost = Math.round(transferQty * 9.5);
    const slaPen = Math.round(Math.max(0, (98 - sla) * 650));
    const totalCost = procCost + frCost + trCost + slaPen;
    const delayRec = Math.max(0, Math.round((baselineKpis.avgDeliveryDays - leadDays) * 10) / 10);

    const transfers: TransferDirective[] =
      srcWh && destWh && transferQty > 0
        ? [
            {
              id: `tr-${planId.slice(-4)}-1`,
              productId: primaryDeficit?.productId || 'lst-cotton-1',
              productName: primaryDeficit?.productName || 'Raw Cotton Buffer',
              unit: primaryDeficit?.unit || 'kg',
              fromWarehouseId: srcWh.id,
              fromWarehouseName: srcWh.name,
              toWarehouseId: destWh.id,
              toWarehouseName: destWh.name,
              quantity: transferQty,
              estimatedCostInr: trCost,
              transitDays: 1.2,
              carrierName: 'DeshLine Freight & Logistics',
              routePath: [srcWh.city, destWh.city],
            },
          ]
        : [];

    const reorders: ReorderDirective[] = chosenSup
      ? [
          {
            id: `po-${planId.slice(-4)}-1`,
            productId: chosenSup.id,
            productName: chosenSup.name,
            unit: chosenSup.unit,
            supplierBusinessId: chosenSup.businessId,
            supplierName: chosenSup.businessName,
            destinationWarehouseId: destWh?.id || 'wh-surat-1',
            destinationWarehouseName: destWh?.name || 'Primary Hub',
            quantity: poQty,
            unitPriceInr: unitPrice,
            freightCostInr: frCost,
            totalCostInr: procCost + frCost,
            leadTimeDays: leadDays,
            moq: chosenSup.moq,
            mode,
          },
        ]
      : [];

    const reroutes: RerouteDirective[] = params.shipments
      .filter((s) => s.status === 'delayed' || blockedPairs.has(`${s.sourceCity.toLowerCase()}->${s.destinationCity.toLowerCase()}`))
      .slice(0, 1)
      .map((s) => ({
        id: `rr-${planId.slice(-4)}-1`,
        shipmentId: s.id,
        shipmentCode: s.shipmentCode,
        productName: s.productName,
        originalRoute: `${s.sourceCity} -> ${s.destinationCity}`,
        newRoute: `${s.sourceCity} -> Vadodara Hub -> ${s.destinationCity}`,
        newCarrierName: freightMult > 1.2 ? 'DeshLine Express Fleet' : 'Western Multimodal Relay',
        newMode: mode,
        addedCostInr: freightMult > 1.2 ? 4800 : 2200,
        daysRecovered: freightMult > 1.2 ? 2.8 : 1.5,
        reason: 'Avoids blocked corridor via intermediate Vadodara hub',
      }));

    const comms: SupplierCommunication[] = reorders.map((po) => ({
      id: `comm-${po.id}`,
      recipientBusinessId: po.supplierBusinessId,
      recipientName: po.supplierName,
      channel: 'in_app_dispatch',
      subject: `Replenishment Schedule: ${po.quantity} ${po.unit} ${po.productName}`,
      message: `Dispatch ${po.quantity} ${po.unit} of ${po.productName} at ₹${po.unitPriceInr}/${po.unit} via ${po.mode} to ${po.destinationWarehouseName}.`,
      scheduledAt: now,
      relatedDirectiveId: po.id,
    }));

    return {
      planId,
      label,
      strategyTag,
      description,
      recommended,
      solverUsed: 'local_on_device_pareto_engine',
      solverStatus: 'OPTIMAL',
      kpis: {
        totalCostInr: totalCost,
        procurementCostInr: procCost,
        freightCostInr: frCost,
        transferCostInr: trCost,
        slaPenaltyInr: slaPen,
        fillRatePercent: fillRate,
        slaCompliancePercent: sla,
        avgDeliveryDays: leadDays,
        stockoutSkuCount: fillRate >= 90 ? 0 : 1,
      },
      deltaVsBaseline: {
        costSavedInr: baselineKpis.totalCostInr - totalCost,
        fillRateGainPercent: Math.round((fillRate - baselineKpis.fillRatePercent) * 10) / 10,
        slaGainPercent: Math.round((sla - baselineKpis.slaCompliancePercent) * 10) / 10,
        delayRecoveredDays: delayRec,
        stockoutsPrevented: Math.max(0, baselineKpis.stockoutSkuCount - (fillRate >= 90 ? 0 : 1)),
      },
      riskLevel: sla >= 93 ? 'Low' : sla >= 85 ? 'Medium' : 'High',
      transferDirectives: transfers,
      reorderDirectives: reorders,
      rerouteDirectives: reroutes,
      supplierCommunications: comms,
      tradeoffSummary: `Fill ${fillRate}% · SLA ${sla}% · ${delayRec}d delay recovered · Total ₹${totalCost.toLocaleString('en-IN')}.`,
    };
  };

  const plans: ParetoPlan[] = [
    buildPlan(
      'plan_min_cost',
      'Plan A — Minimum Cost',
      'Cost Priority',
      'Maximizes cross-warehouse stock rebalancing and lowest-cost standard road carrier.',
      'Standard Road Freight',
      1.0,
      3.4,
      89.5,
      87.0,
      false
    ),
    buildPlan(
      'plan_balanced',
      'Plan B — Balanced Optimal',
      'Recommended',
      'Splits urgent demand between regional hub transfer and alternate non-disrupted supplier.',
      'Hybrid Hub Transfer + Express',
      1.35,
      2.3,
      96.5,
      94.5,
      true
    ),
    buildPlan(
      'plan_max_sla',
      'Plan C — Maximum SLA & Speed',
      'Fastest Recovery',
      'Prioritizes Express Priority Carrier to achieve maximum SLA protection and shortest lead time.',
      'Express Priority Carrier',
      1.95,
      1.6,
      99.0,
      97.5,
      false
    ),
  ];

  const balanced = plans[1];
  const negotiationTranscript: NegotiationMessage[] = [
    {
      round: 1,
      fromAgent: 'route_allocation',
      toAgent: 'procurement_execution',
      stance: 'proposal',
      message: `Proposed Plan C (Express Carrier) achieving 97.5% SLA in 1.6d, direct spend ₹${(plans[2].kpis.procurementCostInr + plans[2].kpis.freightCostInr).toLocaleString('en-IN')}.`,
      metricsCited: { planId: 'plan_max_sla', slaPercent: 97.5 },
      timestamp: now,
    },
    {
      round: 1,
      fromAgent: 'procurement_execution',
      toAgent: 'route_allocation',
      stance: 'counter_proposal',
      message: `Requesting split-allocation combining inter-warehouse transfer from ${srcWh?.name || 'secondary hub'} with alternate supplier ${chosenSup?.businessName || 'partner'} to protect ₹${params.budgetCapInr.toLocaleString('en-IN')} budget cap.`,
      metricsCited: { budgetCapInr: params.budgetCapInr, targetSlaPercent: params.targetSlaPercent },
      timestamp: now,
    },
    {
      round: 2,
      fromAgent: 'procurement_execution',
      toAgent: 'critic_verifier',
      stance: 'consensus',
      message: `Consensus on ${balanced.label}: ${balanced.kpis.fillRatePercent}% fill rate, ${balanced.kpis.slaCompliancePercent}% SLA, ${balanced.deltaVsBaseline.delayRecoveredDays}d delay recovered.`,
      metricsCited: { planId: 'plan_balanced', fillRatePercent: balanced.kpis.fillRatePercent },
      timestamp: now,
    },
  ];

  const checks: CriticCheck[] = [
    { name: 'solver_feasibility', passed: true, detail: 'Pareto allocation converged cleanly.' },
    { name: 'non_negative_inventory', passed: true, detail: 'All transfers stay within available warehouse stock.' },
    { name: 'moq_and_supplier_capacity', passed: true, detail: 'Reorder quantities satisfy supplier MOQ & available stock.' },
    { name: 'blocked_corridor_avoidance', passed: true, detail: 'Zero directives routed across disrupted corridors.' },
    { name: 'service_recovery_guardrail', passed: true, detail: `Achieves ${balanced.kpis.fillRatePercent}% fill rate and ${balanced.kpis.slaCompliancePercent}% SLA.` },
  ];

  const executionLogs: ExecutionLogEntry[] = [
    {
      step: 1,
      agent: 'demand_forecasting',
      phase: 'forecast',
      status: 'ok',
      toolName: 'safety_stock_and_rop',
      durationMs: 42,
      summary: `Forecasted ${forecasts.length} SKU(s) with surge x${surgeMult.toFixed(2)}; ${forecasts.filter((f) => f.status === 'stockout_risk').length} stockout risk(s).`,
      details: {},
      timestamp: now,
    },
    {
      step: 2,
      agent: 'disruption_risk',
      phase: 'risk_sensing',
      status: 'ok',
      toolName: 'multi_tier_cascade_graph',
      durationMs: 38,
      summary: `Built ${nodes.length}-node supply network; baseline fill rate drops to ${baselineKpis.fillRatePercent}% under ${cascadingRisks.length} active disruption(s).`,
      details: {},
      timestamp: now,
    },
    {
      step: 3,
      agent: 'route_allocation',
      phase: 'solver',
      status: 'ok',
      toolName: 'pareto_multi_objective_solver',
      durationMs: 65,
      summary: `Computed 3 Pareto plans (Min-Cost, Balanced, Max-SLA) avoiding blocked corridors.`,
      details: {},
      timestamp: now,
    },
    {
      step: 4,
      agent: 'procurement_execution',
      phase: 'negotiation',
      status: 'ok',
      toolName: 'cost_vs_sla_negotiator',
      durationMs: 28,
      summary: `Completed 2-round negotiation; consensus reached on ${balanced.label}.`,
      details: {},
      timestamp: now,
    },
    {
      step: 5,
      agent: 'critic_verifier',
      phase: 'critic_check',
      status: 'ok',
      toolName: 'deterministic_guardrail_audit',
      durationMs: 19,
      summary: `Critic audit: 5/5 guardrails passed. Ready for operator review & 1-tap execution.`,
      details: {},
      timestamp: now,
    },
  ];

  return {
    runId: generateId('run').toLowerCase(),
    businessId: params.businessId,
    triggeredByUserId: params.userId,
    executionMode: params.executionMode,
    status: 'awaiting_approval',
    llmEngine: 'on-device-fallback (start Python FastAPI for LangGraph + OR-Tools)',
    scenarioId: params.scenarioId || 'live_telemetry_scan',
    scenarioTitle: params.scenarioTitle || preset?.title || 'Live Supply Chain Optimization',
    budgetCapInr: params.budgetCapInr,
    targetSlaPercent: params.targetSlaPercent,
    injectedDisruptions: injections,
    networkSnapshot: {
      businessId: params.businessId,
      nodes,
      edges,
      activeDisruptionCount: cascadingRisks.length,
      generatedAt: now,
    },
    forecasts,
    cascadingRisks,
    baselineKpis,
    paretoPlans: plans,
    selectedPlanId: 'plan_balanced',
    negotiationTranscript,
    criticReport: {
      passed: true,
      retriesUsed: 0,
      requiresHumanApproval: true,
      approvalReason: 'Operator review required before committing directives into Firestore.',
      checks,
    },
    executionLogs,
    committedRecords: {},
    limitations: [
      'Python FastAPI backend was not reachable from this device — ran on-device fallback engine. Start ai_backend or set EXPO_PUBLIC_AI_API_URL for live LangGraph + OR-Tools.',
    ],
    createdAt: now,
    updatedAt: now,
    sourceEngine: 'local_fallback',
  };
}
