/**
 * PS-05 Multi-Agent Control Tower Service.
 *
 * Connects the Android app to:
 *   1. Python FastAPI + LangGraph + OR-Tools backend (`/api/v1/runs/*`, `/api/v1/scenarios`)
 *   2. Real-time Firestore `agentRuns` listener (`onSnapshot`) for live streaming of
 *      agent thoughts, tool calls, inter-agent negotiation, and Critic verification.
 *
 * Includes a transparent on-device fallback engine when the Python server is offline
 * so the Android app remains 100% demonstrable even without LAN access to port 8000.
 */

import {
  collection,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AgentRunRecord,
  DisruptionInjection,
  DisruptionScenarioPreset,
} from '../../types/controlTower';
import { COLLECTIONS, toIsoString } from './collections';
import {
  getFirebaseAuth,
  getFirebaseDb,
  isFirebaseConfigured,
  loadPersistedAIApiBaseUrl,
} from './config';

export const PRESET_DISRUPTION_SCENARIOS: DisruptionScenarioPreset[] = [
  {
    scenarioId: 'cascade_nh48_surge',
    title: 'NH-48 Highway Blockade + 50% Cotton Surge',
    subtitle: 'Cascading 3-tier shock: Rajkot → Surat blocked + festival order spike',
    severity: 'critical',
    defaultBudgetCapInr: 120000,
    defaultTargetSlaPercent: 94,
    injections: [
      {
        id: 'inj-nh48',
        type: 'corridor_blockade',
        title: 'NH-48 Rajkot–Surat Corridor Blockade',
        blockedFromCity: 'Rajkot',
        blockedToCity: 'Surat',
        severity: 'critical',
        delayDays: 4.5,
        demandMultiplier: 1.0,
        capacityReductionRatio: 0,
        description: 'Severe highway congestion blocking primary Saurashtra cotton corridor.',
      },
      {
        id: 'inj-surge',
        type: 'demand_surge',
        title: '50% Festival Textile Demand Surge',
        targetNodeId: 'biz-kaveri',
        severity: 'high',
        delayDays: 1.0,
        demandMultiplier: 1.5,
        capacityReductionRatio: 0,
        description: 'Unexpected retail restocking surge across Surat and Delhi NCR hubs.',
      },
    ],
  },
  {
    scenarioId: 'tier1_supplier_outage',
    title: 'Primary Supplier Breakdown (7-Day Outage)',
    subtitle: 'Saurashtra Cotton Agro Mills offline + tight ₹85k budget cap',
    severity: 'critical',
    defaultBudgetCapInr: 85000,
    defaultTargetSlaPercent: 92,
    injections: [
      {
        id: 'inj-sup-outage',
        type: 'supplier_outage',
        title: 'Saurashtra Ginning Mill Equipment Breakdown',
        targetNodeId: 'biz-saurashtra',
        severity: 'critical',
        delayDays: 7.0,
        demandMultiplier: 1.0,
        capacityReductionRatio: 0.9,
        description: '90% output loss at primary Rajkot cotton supplier for 7 days.',
      },
    ],
  },
  {
    scenarioId: 'warehouse_saturation_carrier',
    title: 'Surat Hub Saturation + Carrier Shortage',
    subtitle: 'Warehouse >95% capacity + 40% road carrier fleet unavailable',
    severity: 'high',
    defaultBudgetCapInr: 110000,
    defaultTargetSlaPercent: 93,
    injections: [
      {
        id: 'inj-wh-sat',
        type: 'warehouse_saturation',
        title: 'Kaveri Surat Depot Dock Congestion',
        targetNodeId: 'wh-surat-1',
        severity: 'high',
        delayDays: 2.5,
        demandMultiplier: 1.0,
        capacityReductionRatio: 0.45,
        description: 'Inbound dock bottleneck reducing usable buffer throughput by 45%.',
      },
      {
        id: 'inj-carrier',
        type: 'carrier_shortage',
        title: 'West Corridor Heavy-Truck Shortage',
        blockedFromCity: 'Pune',
        blockedToCity: 'Surat',
        severity: 'high',
        delayDays: 3.0,
        demandMultiplier: 1.0,
        capacityReductionRatio: 0.4,
        description: 'Regional driver shortage slowing standard road transit on Pune–Surat lane.',
      },
    ],
  },
  {
    scenarioId: 'dual_cascade_stress',
    title: 'Multi-Tier Stress Test (Critic Recovery)',
    subtitle: 'Blocked corridor + 65% surge + strict ₹65k cap (tests self-healing loop)',
    severity: 'critical',
    defaultBudgetCapInr: 65000,
    defaultTargetSlaPercent: 95,
    injections: [
      {
        id: 'inj-stress-1',
        type: 'corridor_blockade',
        title: 'Rajkot–Surat Weather Closure',
        blockedFromCity: 'Rajkot',
        blockedToCity: 'Surat',
        severity: 'critical',
        delayDays: 5.0,
        demandMultiplier: 1.0,
        capacityReductionRatio: 0,
        description: 'Monsoon highway washout forcing multi-hop warehouse rerouting.',
      },
      {
        id: 'inj-stress-2',
        type: 'demand_surge',
        title: '65% Emergency Order Surge',
        severity: 'high',
        delayDays: 1.5,
        demandMultiplier: 1.65,
        capacityReductionRatio: 0,
        description: 'High-priority enterprise order wave triggering split-order negotiation.',
      },
    ],
  },
];

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (isFirebaseConfigured) {
    try {
      const user = getFirebaseAuth().currentUser;
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Fall through without auth header (will trigger local fallback if rejected)
    }
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface BackendHealthStatus {
  reachable: boolean;
  langgraphReady?: boolean;
  ortoolsReady?: boolean;
  llmEngine?: string;
  agents?: string[];
  url: string;
}

function isRenderCloudUrl(url: string): boolean {
  return url.toLowerCase().includes('.onrender.com');
}

export async function checkAIBackendHealth(options?: {
  wakeColdServer?: boolean;
}): Promise<BackendHealthStatus> {
  const baseUrl = await loadPersistedAIApiBaseUrl();
  const wakeCold = Boolean(options?.wakeColdServer);
  const timeoutMs = wakeCold
    ? 55000
    : isRenderCloudUrl(baseUrl)
      ? 8000
      : 3500;
  try {
    const res = await fetchWithTimeout(`${baseUrl}/health`, {}, timeoutMs);
    if (!res.ok) return { reachable: false, url: baseUrl };
    const data = await res.json();
    return {
      reachable: true,
      langgraphReady: Boolean(data.langgraphReady),
      ortoolsReady: Boolean(data.ortoolsReady),
      llmEngine: data.llmEngine,
      agents: data.agents,
      url: baseUrl,
    };
  } catch {
    return { reachable: false, url: baseUrl };
  }
}

export async function fetchDisruptionScenariosFromBackend(): Promise<DisruptionScenarioPreset[]> {
  const baseUrl = await loadPersistedAIApiBaseUrl();
  const timeoutMs = isRenderCloudUrl(baseUrl) ? 10000 : 4000;
  try {
    const res = await fetchWithTimeout(`${baseUrl}/api/v1/scenarios`, {}, timeoutMs);
    if (!res.ok) return PRESET_DISRUPTION_SCENARIOS;
    const data = await res.json();
    if (Array.isArray(data.scenarios) && data.scenarios.length > 0) {
      return data.scenarios as DisruptionScenarioPreset[];
    }
    return PRESET_DISRUPTION_SCENARIOS;
  } catch {
    return PRESET_DISRUPTION_SCENARIOS;
  }
}

export interface StartControlTowerRunInput {
  businessId: string;
  scenarioId?: string;
  scenarioTitle?: string;
  customDisruptions?: DisruptionInjection[];
  horizonDays?: number;
  budgetCapInr?: number;
  targetSlaPercent?: number;
  executionMode?: 'human_in_the_loop' | 'autonomous_within_guardrails';
}

export async function startControlTowerRunViaBackend(
  input: StartControlTowerRunInput
): Promise<AgentRunRecord> {
  const baseUrl = await loadPersistedAIApiBaseUrl();
  const headers = await getAuthHeaders();
  const timeoutMs = isRenderCloudUrl(baseUrl) ? 45000 : 18000;
  const res = await fetchWithTimeout(
    `${baseUrl}/api/v1/runs/start`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        businessId: input.businessId,
        scenarioId: input.scenarioId ?? null,
        scenarioTitle: input.scenarioTitle ?? null,
        customDisruptions: input.customDisruptions ?? [],
        horizonDays: input.horizonDays ?? 30,
        budgetCapInr: input.budgetCapInr ?? 120000,
        targetSlaPercent: input.targetSlaPercent ?? 94,
        executionMode: input.executionMode ?? 'human_in_the_loop',
        persist: true,
      }),
    },
    timeoutMs
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`AI Control Tower error (${res.status}): ${errText}`);
  }
  const run = (await res.json()) as AgentRunRecord;
  return { ...run, sourceEngine: 'langgraph_backend' };
}

export async function executeControlTowerPlanViaBackend(params: {
  runId: string;
  businessId: string;
  planId: string;
  approvedByNote?: string;
}): Promise<AgentRunRecord> {
  const baseUrl = await loadPersistedAIApiBaseUrl();
  const headers = await getAuthHeaders();
  const timeoutMs = isRenderCloudUrl(baseUrl) ? 45000 : 15000;
  const res = await fetchWithTimeout(
    `${baseUrl}/api/v1/runs/${params.runId}/execute`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        businessId: params.businessId,
        planId: params.planId,
        approvedByNote: params.approvedByNote ?? 'Approved on SupplySync AI Android App',
      }),
    },
    timeoutMs
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Execution failed (${res.status}): ${errText}`);
  }
  const run = (await res.json()) as AgentRunRecord;
  return { ...run, sourceEngine: 'langgraph_backend' };
}

export function subscribeToBusinessAgentRuns(
  businessId: string,
  onData: (runs: AgentRunRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.AGENT_RUNS),
    where('businessId', '==', businessId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            ...(raw as unknown as AgentRunRecord),
            runId: String(raw.runId || d.id),
            createdAt: toIsoString(raw.createdAt),
            updatedAt: toIsoString(raw.updatedAt),
            sourceEngine: 'langgraph_backend' as const,
          };
        })
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      onData(items);
    },
    (err) => onError?.(err)
  );
}
