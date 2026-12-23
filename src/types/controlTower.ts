export type DisruptionType =
  | 'corridor_blockade'
  | 'supplier_outage'
  | 'demand_surge'
  | 'warehouse_saturation'
  | 'carrier_shortage'
  | 'weather_delay';

export interface DisruptionInjection {
  id: string;
  type: DisruptionType;
  title: string;
  targetNodeId?: string | null;
  blockedFromCity?: string | null;
  blockedToCity?: string | null;
  severity: 'low' | 'medium' | 'high' | 'critical';
  delayDays: number;
  demandMultiplier: number;
  capacityReductionRatio: number;
  description: string;
}

export interface DisruptionScenarioPreset {
  scenarioId: string;
  title: string;
  subtitle: string;
  severity: 'medium' | 'high' | 'critical';
  defaultBudgetCapInr: number;
  defaultTargetSlaPercent: number;
  injections: DisruptionInjection[];
}

export interface NetworkNode {
  id: string;
  label: string;
  city: string;
  state: string;
  tier: 'supplier' | 'warehouse' | 'carrier' | 'demand_hub';
  capacity: number;
  usedCapacity: number;
  availableStock: number;
  leadTimeDays: number;
  health: 'healthy' | 'warning' | 'disrupted';
  xPercent: number;
  yPercent: number;
  riskNotes: string[];
}

export interface NetworkEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  fromCity: string;
  toCity: string;
  distanceKm: number;
  transitDays: number;
  costPerUnitInr: number;
  mode: 'standard_road' | 'express_road' | 'inter_warehouse' | 'rail_multimodal';
  status: 'active' | 'delayed' | 'blocked' | 'rerouted';
}

export interface SupplyNetworkSnapshot {
  businessId: string;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  activeDisruptionCount: number;
  generatedAt: string;
}

export interface KpiMetrics {
  totalCostInr: number;
  procurementCostInr: number;
  freightCostInr: number;
  transferCostInr: number;
  slaPenaltyInr: number;
  fillRatePercent: number;
  slaCompliancePercent: number;
  avgDeliveryDays: number;
  stockoutSkuCount: number;
}

export interface KpiDelta {
  costSavedInr: number;
  fillRateGainPercent: number;
  slaGainPercent: number;
  delayRecoveredDays: number;
  stockoutsPrevented: number;
}

export interface TransferDirective {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  quantity: number;
  estimatedCostInr: number;
  transitDays: number;
  carrierName: string;
  routePath: string[];
}

export interface ReorderDirective {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  supplierBusinessId: string;
  supplierName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  quantity: number;
  unitPriceInr: number;
  freightCostInr: number;
  totalCostInr: number;
  leadTimeDays: number;
  moq: number;
  mode: string;
}

export interface RerouteDirective {
  id: string;
  shipmentId: string;
  shipmentCode: string;
  productName: string;
  originalRoute: string;
  newRoute: string;
  newCarrierName: string;
  newMode: string;
  addedCostInr: number;
  daysRecovered: number;
  reason: string;
}

export interface SupplierCommunication {
  id: string;
  recipientBusinessId: string;
  recipientName: string;
  channel: 'in_app_dispatch' | 'email_draft' | 'carrier_schedule';
  subject: string;
  message: string;
  scheduledAt: string;
  relatedDirectiveId: string;
}

export interface ParetoPlan {
  planId: 'plan_min_cost' | 'plan_balanced' | 'plan_max_sla';
  label: string;
  strategyTag: string;
  description: string;
  recommended: boolean;
  solverUsed: string;
  solverStatus: string;
  kpis: KpiMetrics;
  deltaVsBaseline: KpiDelta;
  riskLevel: 'Low' | 'Medium' | 'High';
  transferDirectives: TransferDirective[];
  reorderDirectives: ReorderDirective[];
  rerouteDirectives: RerouteDirective[];
  supplierCommunications: SupplierCommunication[];
  tradeoffSummary: string;
}

export interface NegotiationMessage {
  round: number;
  fromAgent: string;
  toAgent: string;
  stance: 'proposal' | 'challenge' | 'counter_proposal' | 'consensus' | 'escalation';
  message: string;
  metricsCited: Record<string, unknown>;
  timestamp: string;
}

export interface ExecutionLogEntry {
  step: number;
  agent: string;
  phase:
    | 'perception'
    | 'forecast'
    | 'risk_sensing'
    | 'tool_call'
    | 'solver'
    | 'negotiation'
    | 'critic_check'
    | 'recovery'
    | 'execution';
  status: 'ok' | 'warning' | 'retry' | 'failed';
  summary: string;
  toolName?: string | null;
  durationMs: number;
  details: Record<string, unknown>;
  timestamp: string;
}

export interface CriticCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface CriticReport {
  passed: boolean;
  retriesUsed: number;
  requiresHumanApproval: boolean;
  approvalReason: string;
  checks: CriticCheck[];
}

export interface ForecastSummaryItem {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  currentAvailable: number;
  dailyVelocity: number;
  projectedDemand30d: number;
  safetyStock: number;
  reorderPoint: number;
  stockoutHorizonDays: number;
  deficitQty: number;
  status: 'healthy' | 'stockout_risk' | 'overstock';
  methodUsed: string;
}

export interface CascadingRiskItem {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  affectedNodes: string[];
  blockedCorridors: string[];
  estimatedDelayDays: number;
  impactedOrdersCount: number;
  blastRadiusSummary: string;
}

export interface AgentRunRecord {
  runId: string;
  businessId: string;
  triggeredByUserId: string;
  executionMode: 'human_in_the_loop' | 'autonomous_within_guardrails';
  status: 'running' | 'awaiting_approval' | 'executed' | 'failed' | 'recovered';
  llmEngine: string;
  scenarioId: string;
  scenarioTitle: string;
  budgetCapInr: number;
  targetSlaPercent: number;
  injectedDisruptions: DisruptionInjection[];
  networkSnapshot: SupplyNetworkSnapshot;
  forecasts: ForecastSummaryItem[];
  cascadingRisks: CascadingRiskItem[];
  baselineKpis: KpiMetrics;
  paretoPlans: ParetoPlan[];
  selectedPlanId: string;
  negotiationTranscript: NegotiationMessage[];
  criticReport: CriticReport;
  executionLogs: ExecutionLogEntry[];
  committedRecords: Record<string, string[]>;
  limitations: string[];
  createdAt: string;
  updatedAt: string;
  /** Client-only tag indicating live Python FastAPI backend vs local fallback */
  sourceEngine?: 'langgraph_backend' | 'local_fallback';
}
