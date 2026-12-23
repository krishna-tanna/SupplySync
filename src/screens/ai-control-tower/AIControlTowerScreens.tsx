import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RENDER_DEFAULT_AI_API_URL,
  getAIApiBaseUrl,
  loadPersistedAIApiBaseUrl,
  setAIApiBaseUrl,
} from '../../services/firebase';
import { useAppStore } from '../../store/useAppStore';
import type { ParetoPlan } from '../../types/controlTower';
import { colors, radius, spacing, typography } from '../../theme';
import { formatINR, formatQty, formatTimeAgo } from '../../utils/format';
import { HelpIcon } from '../../components/app-guide/ContextualHelp';
import { ComparisonBar, MiniBarChart } from '../../components/charts/SimpleCharts';
import { SupplyNetworkGraph } from '../../components/control-tower/SupplyNetworkGraph';
import {
  AppHeader,
  Badge,
  Card,
  Chip,
  DemoBanner,
  EmptyState,
  InputField,
  KeyValueRow,
  PrimaryButton,
  Screen,
} from '../../components/common/UI';

type TowerTab = 'simulator' | 'pareto' | 'agents' | 'logs' | 'forecasts';

export function AIControlTowerScreen({ navigation }: any) {
  const agentRuns = useAppStore((s) => s.agentRuns);
  const activeRunId = useAppStore((s) => s.activeRunId);
  const setActiveRunId = useAppStore((s) => s.setActiveRunId);
  const scenarioPresets = useAppStore((s) => s.scenarioPresets);
  const aiBackendHealth = useAppStore((s) => s.aiBackendHealth);
  const isRunningAgents = useAppStore((s) => s.isRunningAgents);
  const refreshAIBackendHealth = useAppStore((s) => s.refreshAIBackendHealth);
  const runAutonomousControlTower = useAppStore((s) => s.runAutonomousControlTower);
  const executeControlTowerPlan = useAppStore((s) => s.executeControlTowerPlan);

  const recommendations = useAppStore((s) => s.aiRecommendations);
  const legacyForecasts = useAppStore((s) => s.forecasts);

  const [tab, setTab] = useState<TowerTab>('simulator');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    scenarioPresets[0]?.scenarioId || 'cascade_nh48_surge'
  );
  const [budgetCap, setBudgetCap] = useState('120000');
  const [targetSla, setTargetSla] = useState('94');
  const [executionMode, setExecutionMode] = useState<
    'human_in_the_loop' | 'autonomous_within_guardrails'
  >('human_in_the_loop');
  const [manualPlanOverride, setManualPlanOverride] = useState<{
    runId: string;
    planId: ParetoPlan['planId'];
  } | null>(null);
  const [executing, setExecuting] = useState(false);
  const [showEndpointEditor, setShowEndpointEditor] = useState(false);
  const [endpointDraft, setEndpointDraft] = useState(getAIApiBaseUrl());
  const [wakingBackend, setWakingBackend] = useState(false);

  const activeRun =
    agentRuns.find((r) => r.runId === activeRunId) || agentRuns[0] || null;

  const chosenPlanId: ParetoPlan['planId'] =
    (manualPlanOverride && activeRun && manualPlanOverride.runId === activeRun.runId
      ? manualPlanOverride.planId
      : (activeRun?.selectedPlanId as ParetoPlan['planId'] | undefined)) || 'plan_balanced';

  const setChosenPlanId = (planId: ParetoPlan['planId']) => {
    setManualPlanOverride({ runId: activeRun?.runId || '', planId });
  };

  useEffect(() => {
    loadPersistedAIApiBaseUrl()
      .then((url) => setEndpointDraft(url))
      .catch(() => {});
    refreshAIBackendHealth().catch(() => {});
  }, [refreshAIBackendHealth]);

  const handleSaveAndConnectEndpoint = async () => {
    setWakingBackend(true);
    const saved = await setAIApiBaseUrl(endpointDraft);
    setEndpointDraft(saved);
    const status = await refreshAIBackendHealth(true);
    setWakingBackend(false);
    if (status.reachable) {
      Alert.alert(
        'Cloud AI Backend Connected',
        `Connected to ${status.url}\nEngine: ${status.llmEngine || 'symbolic'}`
      );
      setShowEndpointEditor(false);
    } else {
      Alert.alert(
        'Backend Not Reachable Yet',
        `Saved ${saved}. Render free servers can take ~30–45s to wake from idle — tap Refresh again in a few seconds, or keep using On-Device Fallback.`
      );
    }
  };

  const handleResetEndpoint = async () => {
    setWakingBackend(true);
    const resetUrl = await setAIApiBaseUrl(null);
    setEndpointDraft(resetUrl);
    await refreshAIBackendHealth(true);
    setWakingBackend(false);
  };

  const selectedPreset =
    scenarioPresets.find((s) => s.scenarioId === selectedScenarioId) || scenarioPresets[0];

  const handleSelectPreset = (scenarioId: string) => {
    setSelectedScenarioId(scenarioId);
    const p = scenarioPresets.find((x) => x.scenarioId === scenarioId);
    if (p) {
      setBudgetCap(String(p.defaultBudgetCapInr));
      setTargetSla(String(p.defaultTargetSlaPercent));
    }
  };

  const handleRunAgents = async () => {
    const res = await runAutonomousControlTower({
      scenarioId: selectedScenarioId,
      scenarioTitle: selectedPreset?.title,
      budgetCapInr: Math.max(10000, Number(budgetCap) || 120000),
      targetSlaPercent: Math.min(100, Math.max(50, Number(targetSla) || 94)),
      executionMode,
      horizonDays: 30,
    });
    if (!res.ok || !res.run) {
      Alert.alert('Run Failed', res.error || 'Could not execute multi-agent pipeline.');
      return;
    }
    setManualPlanOverride({
      runId: res.run.runId,
      planId: (res.run.selectedPlanId as ParetoPlan['planId']) || 'plan_balanced',
    });
    setTab('pareto');
  };

  const handleExecutePlan = async () => {
    if (!activeRun) return;
    setExecuting(true);
    const res = await executeControlTowerPlan(
      activeRun.runId,
      chosenPlanId,
      'Approved via Android PS-05 Control Tower'
    );
    setExecuting(false);
    if (!res.ok || !res.run) {
      Alert.alert('Execution Failed', res.error || 'Could not commit directives.');
      return;
    }
    const orderCount = res.run.committedRecords?.orderIds?.length || 0;
    const shpCount = res.run.committedRecords?.shipmentIds?.length || 0;
    Alert.alert(
      'Directives Committed!',
      `Executed ${chosenPlanId.replace('plan_', '').toUpperCase()} plan: created ${orderCount} live order(s) and updated ${shpCount} shipment route(s) in Firestore.`,
      [
        { text: 'Stay Here', style: 'cancel' },
        { text: 'View Orders', onPress: () => navigation.navigate('Orders') },
      ]
    );
  };

  const selectedPlan =
    activeRun?.paretoPlans.find((p) => p.planId === chosenPlanId) ||
    activeRun?.paretoPlans[1] ||
    activeRun?.paretoPlans[0] ||
    null;

  const maxParetoCost = activeRun?.paretoPlans?.length
    ? Math.max(...activeRun.paretoPlans.map((p) => p.kpis.totalCostInr), 1)
    : 1;

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="AI Control Tower"
          subtitle="PS-05 Multi-Agent Orchestration & MILP Solver"
          onBack={() => navigation.goBack()}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TouchableOpacity
                onPress={() => setShowEndpointEditor((v) => !v)}
                style={styles.refreshBtn}
                accessibilityLabel="Configure Render AI backend URL"
              >
                <Ionicons name="cloud-outline" size={16} color={colors.leafGreen} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  setWakingBackend(true);
                  await refreshAIBackendHealth(true);
                  setWakingBackend(false);
                }}
                style={styles.refreshBtn}
                accessibilityLabel="Refresh AI backend status"
              >
                {wakingBackend ? (
                  <ActivityIndicator size="small" color={colors.leafGreen} />
                ) : (
                  <Ionicons name="refresh" size={16} color={colors.leafGreen} />
                )}
              </TouchableOpacity>
              <HelpIcon topic="aiSimulated" />
            </View>
          }
        />

        {/* Engine Connection Banner */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setShowEndpointEditor((v) => !v)}
          style={styles.statusStrip}
        >
          <View style={styles.statusLeft}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: aiBackendHealth?.reachable
                    ? colors.success
                    : colors.warning,
                },
              ]}
            />
            <Text style={styles.statusText} numberOfLines={1}>
              {wakingBackend
                ? 'Waking Render + Groq cloud server (~30s cold start)...'
                : aiBackendHealth?.reachable
                  ? `Live FastAPI + ${aiBackendHealth.langgraphReady ? 'LangGraph' : 'Cyclic'} + ${aiBackendHealth.ortoolsReady ? 'OR-Tools' : 'Solver'} (${aiBackendHealth.llmEngine || 'symbolic'})`
                  : 'Tap to set Render URL — On-Device Pareto Fallback Ready'}
            </Text>
          </View>
          <Badge
            label={wakingBackend ? 'WAKING' : aiBackendHealth?.reachable ? 'LIVE' : 'LOCAL'}
            tone={aiBackendHealth?.reachable ? 'success' : 'warning'}
          />
        </TouchableOpacity>

        {showEndpointEditor ? (
          <View style={styles.endpointDrawer}>
            <View style={styles.rowBetween}>
              <Text style={styles.endpointTitle}>Cloud AI Endpoint (Render + Groq)</Text>
              <TouchableOpacity onPress={() => setShowEndpointEditor(false)}>
                <Ionicons name="close" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={styles.endpointHint}>
              Current: {aiBackendHealth?.url || getAIApiBaseUrl()}
            </Text>
            <InputField
              label="Backend Base URL"
              value={endpointDraft}
              onChangeText={setEndpointDraft}
              placeholder={RENDER_DEFAULT_AI_API_URL}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.endpointPresetsRow}>
              <Chip
                label="Render Cloud"
                selected={endpointDraft === RENDER_DEFAULT_AI_API_URL}
                onPress={() => setEndpointDraft(RENDER_DEFAULT_AI_API_URL)}
              />
              <Chip
                label="Reset Default"
                selected={false}
                onPress={handleResetEndpoint}
              />
            </View>
            <PrimaryButton
              title={
                wakingBackend
                  ? 'Connecting & Waking Render...'
                  : 'Save & Connect (Wake Render)'
              }
              icon="cloud-done-outline"
              loading={wakingBackend}
              onPress={handleSaveAndConnectEndpoint}
            />
          </View>
        ) : null}

        {/* Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
          style={{ flexGrow: 0 }}
        >
          {(
            [
              { k: 'simulator', l: '1. Simulator' },
              { k: 'pareto', l: '2. Cost vs SLA' },
              { k: 'agents', l: '3. Negotiation & Critic' },
              { k: 'logs', l: '4. Execution Logs' },
              { k: 'forecasts', l: '5. Forecasts' },
            ] as { k: TowerTab; l: string }[]
          ).map((t) => (
            <Chip key={t.k} label={t.l} selected={tab === t.k} onPress={() => setTab(t.k)} />
          ))}
        </ScrollView>

        <Screen
          scroll
          edges={['bottom']}
          contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.xs }}
        >
          {/* TAB 1: DISRUPTION SIMULATOR & MULTI-TIER NETWORK */}
          {tab === 'simulator' && (
            <View style={{ gap: spacing.md }}>
              {activeRun?.networkSnapshot ? (
                <SupplyNetworkGraph snapshot={activeRun.networkSnapshot} />
              ) : null}

              <Card>
                <View style={styles.rowBetween}>
                  <Text style={styles.secHeading}>Inject Cascading Disruption Scenario</Text>
                  <Badge label="5 Agents" tone="brand" icon="sparkles" />
                </View>
                <Text style={styles.metaText}>
                  Select a multi-tier disruption scenario to test Demand Forecast → Risk Sensing → OR-Tools MILP Solver ↔ Procurement Negotiator → Critic Verifier.
                </Text>

                <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
                  {scenarioPresets.map((preset) => {
                    const isSel = preset.scenarioId === selectedScenarioId;
                    return (
                      <TouchableOpacity
                        key={preset.scenarioId}
                        activeOpacity={0.85}
                        onPress={() => handleSelectPreset(preset.scenarioId)}
                        style={[styles.presetCard, isSel && styles.presetCardSelected]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={styles.presetTitle}>{preset.title}</Text>
                          <Badge
                            label={preset.severity.toUpperCase()}
                            tone={preset.severity === 'critical' ? 'error' : 'warning'}
                          />
                        </View>
                        <Text style={styles.metaText}>{preset.subtitle}</Text>
                        <Text style={styles.presetMeta}>
                          {preset.injections.length} shock(s) · Default Cap {formatINR(preset.defaultBudgetCapInr)} · SLA {preset.defaultTargetSlaPercent}%
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </Card>

              <Card>
                <Text style={styles.secHeading}>Solver Constraints & Governance</Text>
                <View style={styles.row2}>
                  <InputField
                    label="Budget Cap (₹)"
                    keyboardType="numeric"
                    value={budgetCap}
                    onChangeText={setBudgetCap}
                    containerStyle={{ flex: 1 }}
                  />
                  <InputField
                    label="Target SLA (%)"
                    keyboardType="numeric"
                    value={targetSla}
                    onChangeText={setTargetSla}
                    containerStyle={{ flex: 1 }}
                  />
                </View>
                <Text style={styles.fieldLabel}>Execution Governance Mode</Text>
                <View style={styles.row2}>
                  <Chip
                    label="Human Approval"
                    selected={executionMode === 'human_in_the_loop'}
                    onPress={() => setExecutionMode('human_in_the_loop')}
                  />
                  <Chip
                    label="Auto Within Guardrails"
                    selected={executionMode === 'autonomous_within_guardrails'}
                    onPress={() => setExecutionMode('autonomous_within_guardrails')}
                  />
                </View>

                <PrimaryButton
                  title={isRunningAgents ? 'Running 5-Agent Pipeline...' : 'Run Autonomous Optimization'}
                  icon="play-circle-outline"
                  size="lg"
                  loading={isRunningAgents}
                  disabled={isRunningAgents}
                  onPress={handleRunAgents}
                  style={{ marginTop: spacing.lg }}
                />
              </Card>

              {agentRuns.length > 0 && (
                <Card>
                  <Text style={styles.secHeading}>Recent Control Tower Runs ({agentRuns.length})</Text>
                  {agentRuns.slice(0, 4).map((r) => (
                    <TouchableOpacity
                      key={r.runId}
                      onPress={() => {
                        setActiveRunId(r.runId);
                        setTab('pareto');
                      }}
                      style={[
                        styles.runHistoryRow,
                        activeRun?.runId === r.runId && styles.runHistoryActive,
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.runTitle} numberOfLines={1}>
                          {r.scenarioTitle}
                        </Text>
                        <Text style={styles.metaText}>
                          {r.runId} · {formatTimeAgo(r.updatedAt)} ·{' '}
                          {r.sourceEngine === 'langgraph_backend' ? 'LangGraph + OR-Tools' : 'Local Engine'}
                        </Text>
                      </View>
                      <Badge
                        label={r.status.replace('_', ' ').toUpperCase()}
                        tone={r.status === 'executed' ? 'success' : r.status === 'recovered' ? 'info' : 'warning'}
                      />
                    </TouchableOpacity>
                  ))}
                </Card>
              )}
            </View>
          )}

          {/* TAB 2: PARETO COST VS SLA STUDIO & 1-TAP EXECUTION */}
          {tab === 'pareto' && (
            <View style={{ gap: spacing.md }}>
              {!activeRun || !selectedPlan ? (
                <EmptyState
                  icon="analytics-outline"
                  title="No optimization run yet"
                  message="Inject a disruption scenario in Tab 1 to compute 3 Pareto-optimal recovery plans."
                  actionTitle="Go to Simulator"
                  onAction={() => setTab('simulator')}
                />
              ) : (
                <>
                  {/* Before vs After KPI Impact Banner */}
                  <Card style={styles.kpiHeroCard}>
                    <View style={styles.rowBetween}>
                      <Badge
                        label={
                          activeRun.sourceEngine === 'langgraph_backend'
                            ? 'Live LangGraph + OR-Tools'
                            : 'On-Device Fallback Engine'
                        }
                        tone={activeRun.sourceEngine === 'langgraph_backend' ? 'success' : 'warning'}
                      />
                      <Badge
                        label={activeRun.status.replace('_', ' ').toUpperCase()}
                        tone={activeRun.status === 'executed' ? 'success' : 'info'}
                      />
                    </View>
                    <Text style={styles.heroTitle}>{activeRun.scenarioTitle}</Text>
                    <Text style={styles.metaText}>
                      Before (Do-Nothing Baseline) → After ({selectedPlan.label})
                    </Text>

                    <View style={styles.kpiGrid}>
                      <View style={styles.kpiTile}>
                        <Text style={styles.kpiLabel}>FILL RATE</Text>
                        <Text style={styles.kpiBefore}>{activeRun.baselineKpis.fillRatePercent}%</Text>
                        <Text style={[styles.kpiAfter, { color: colors.success }]}>
                          → {selectedPlan.kpis.fillRatePercent}%
                        </Text>
                      </View>
                      <View style={styles.kpiTile}>
                        <Text style={styles.kpiLabel}>ON-TIME SLA</Text>
                        <Text style={styles.kpiBefore}>{activeRun.baselineKpis.slaCompliancePercent}%</Text>
                        <Text style={[styles.kpiAfter, { color: colors.leafGreen }]}>
                          → {selectedPlan.kpis.slaCompliancePercent}%
                        </Text>
                      </View>
                      <View style={styles.kpiTile}>
                        <Text style={styles.kpiLabel}>DELAY SAVED</Text>
                        <Text style={styles.kpiBefore}>{activeRun.baselineKpis.avgDeliveryDays}d</Text>
                        <Text style={[styles.kpiAfter, { color: colors.info }]}>
                          -{selectedPlan.deltaVsBaseline.delayRecoveredDays}d
                        </Text>
                      </View>
                      <View style={styles.kpiTile}>
                        <Text style={styles.kpiLabel}>NET IMPACT</Text>
                        <Text style={styles.kpiBefore}>{formatINR(activeRun.baselineKpis.totalCostInr)}</Text>
                        <Text style={[styles.kpiAfter, { color: selectedPlan.deltaVsBaseline.costSavedInr >= 0 ? colors.success : colors.warning }]}>
                          {selectedPlan.deltaVsBaseline.costSavedInr >= 0 ? 'Save ' : '+'}
                          {formatINR(Math.abs(selectedPlan.deltaVsBaseline.costSavedInr))}
                        </Text>
                      </View>
                    </View>
                  </Card>

                  {/* 3 Pareto Plans Comparison */}
                  <Text style={styles.secHeading}>Compare 3 Pareto-Optimal Plans</Text>
                  {activeRun.paretoPlans.map((plan) => {
                    const isPicked = plan.planId === chosenPlanId;
                    return (
                      <Card
                        key={plan.planId}
                        onPress={() => setChosenPlanId(plan.planId)}
                        style={isPicked ? styles.planPicked : undefined}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{plan.label}</Text>
                          {plan.recommended ? (
                            <Badge label="AI Recommended" tone="success" icon="sparkles" />
                          ) : (
                            <Badge
                              label={`Risk: ${plan.riskLevel}`}
                              tone={plan.riskLevel === 'Low' ? 'success' : plan.riskLevel === 'Medium' ? 'warning' : 'error'}
                            />
                          )}
                        </View>
                        <Text style={styles.metaText}>{plan.description}</Text>

                        <View style={{ marginTop: spacing.sm }}>
                          <ComparisonBar
                            label="Total Landed Cost"
                            valueLabel={formatINR(plan.kpis.totalCostInr)}
                            percent={(plan.kpis.totalCostInr / maxParetoCost) * 100}
                            color={colors.info}
                          />
                          <ComparisonBar
                            label="Fill Rate"
                            valueLabel={`${plan.kpis.fillRatePercent}% (+${plan.deltaVsBaseline.fillRateGainPercent}%)`}
                            percent={plan.kpis.fillRatePercent}
                            color={colors.leafGreen}
                          />
                          <ComparisonBar
                            label="SLA Compliance"
                            valueLabel={`${plan.kpis.slaCompliancePercent}%`}
                            percent={plan.kpis.slaCompliancePercent}
                            color={plan.kpis.slaCompliancePercent >= 90 ? colors.success : colors.warning}
                          />
                        </View>
                      </Card>
                    );
                  })}

                  {/* Executable Directives Preview */}
                  <Card>
                    <Text style={styles.secHeading}>
                      Executable Directives ({selectedPlan.label})
                    </Text>

                    {selectedPlan.transferDirectives.map((tr) => (
                      <View key={tr.id} style={styles.dirBox}>
                        <Badge label="WAREHOUSE TRANSFER" tone="info" />
                        <Text style={styles.dirTitle}>
                          {formatQty(tr.quantity, tr.unit)} · {tr.productName}
                        </Text>
                        <Text style={styles.metaText}>
                          {tr.fromWarehouseName} → {tr.toWarehouseName} · {tr.transitDays}d · {formatINR(tr.estimatedCostInr)}
                        </Text>
                      </View>
                    ))}

                    {selectedPlan.reorderDirectives.map((po) => (
                      <View key={po.id} style={styles.dirBox}>
                        <Badge label="SUPPLIER REORDER" tone="brand" />
                        <Text style={styles.dirTitle}>
                          {formatQty(po.quantity, po.unit)} · {po.productName}
                        </Text>
                        <Text style={styles.metaText}>
                          From {po.supplierName} ({po.mode}) · {formatINR(po.totalCostInr)} · {po.leadTimeDays}d
                        </Text>
                      </View>
                    ))}

                    {selectedPlan.rerouteDirectives.map((rr) => (
                      <View key={rr.id} style={styles.dirBox}>
                        <Badge label="SHIPMENT REROUTE" tone="warning" />
                        <Text style={styles.dirTitle}>
                          {rr.shipmentCode}: {rr.newRoute}
                        </Text>
                        <Text style={styles.metaText}>
                          {rr.newCarrierName} · Recovers {rr.daysRecovered}d (+{formatINR(rr.addedCostInr)})
                        </Text>
                      </View>
                    ))}

                    {selectedPlan.supplierCommunications.length > 0 && (
                      <View style={{ marginTop: spacing.sm }}>
                        <Text style={styles.fieldLabel}>
                          Scheduled Supplier Communications ({selectedPlan.supplierCommunications.length})
                        </Text>
                        {selectedPlan.supplierCommunications.map((c) => (
                          <View key={c.id} style={styles.commBox}>
                            <Text style={styles.commSubj}>{c.subject}</Text>
                            <Text style={styles.metaText}>{c.message}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <PrimaryButton
                      title={
                        activeRun.status === 'executed'
                          ? 'Plan Executed — View Created Orders'
                          : executing
                          ? 'Committing Directives to Firestore...'
                          : `Approve & Execute ${selectedPlan.label}`
                      }
                      icon={
                        activeRun.status === 'executed'
                          ? 'receipt-outline'
                          : 'checkmark-done-outline'
                      }
                      size="lg"
                      loading={executing}
                      disabled={executing}
                      onPress={
                        activeRun.status === 'executed'
                          ? () => navigation.navigate('Orders')
                          : handleExecutePlan
                      }
                      style={{ marginTop: spacing.md }}
                    />
                  </Card>
                </>
              )}
            </View>
          )}

          {/* TAB 3: INTER-AGENT NEGOTIATION & CRITIC VERIFIER */}
          {tab === 'agents' && (
            <View style={{ gap: spacing.md }}>
              {!activeRun ? (
                <EmptyState
                  icon="chatbubbles-outline"
                  title="No active negotiation transcript"
                  message="Run an autonomous optimization first to observe inter-agent negotiation and Critic verification."
                  actionTitle="Launch Run"
                  onAction={() => setTab('simulator')}
                />
              ) : (
                <>
                  {/* Critic Verifier Card */}
                  <Card
                    style={{
                      borderColor: activeRun.criticReport.passed
                        ? colors.successBorder
                        : colors.errorBorder,
                    }}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.secHeading}>Agent 5 — Critic & Guardrail Verifier</Text>
                      <Badge
                        label={activeRun.criticReport.passed ? 'ALL CHECKS PASSED' : 'FLAGGED'}
                        tone={activeRun.criticReport.passed ? 'success' : 'error'}
                      />
                    </View>
                    <Text style={styles.metaText}>
                      Self-healing retries used: {activeRun.criticReport.retriesUsed} ·{' '}
                      {activeRun.criticReport.approvalReason}
                    </Text>
                    <View style={{ marginTop: spacing.sm, gap: 6 }}>
                      {activeRun.criticReport.checks.map((chk) => (
                        <View key={chk.name} style={styles.checkRow}>
                          <Ionicons
                            name={chk.passed ? 'checkmark-circle' : 'close-circle'}
                            size={18}
                            color={chk.passed ? colors.success : colors.error}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.checkTitle}>{chk.name.replace(/_/g, ' ')}</Text>
                            <Text style={styles.metaText}>{chk.detail}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </Card>

                  {/* Cascading Risks */}
                  {activeRun.cascadingRisks.length > 0 && (
                    <Card>
                      <Text style={styles.secHeading}>
                        Agent 2 — Cascading Blast Radius ({activeRun.cascadingRisks.length})
                      </Text>
                      {activeRun.cascadingRisks.map((r) => (
                        <View key={r.id} style={styles.dirBox}>
                          <View style={styles.rowBetween}>
                            <Badge
                              label={r.severity.toUpperCase()}
                              tone={r.severity === 'critical' || r.severity === 'high' ? 'error' : 'warning'}
                            />
                            <Text style={styles.metaText}>+{r.estimatedDelayDays}d delay</Text>
                          </View>
                          <Text style={styles.dirTitle}>{r.title}</Text>
                          <Text style={styles.metaText}>{r.blastRadiusSummary}</Text>
                        </View>
                      ))}
                    </Card>
                  )}

                  {/* Inter-Agent Negotiation Transcript */}
                  <Card>
                    <Text style={styles.secHeading}>
                      Inter-Agent Negotiation Transcript ({activeRun.negotiationTranscript.length})
                    </Text>
                    {activeRun.negotiationTranscript.map((m, idx) => (
                      <View key={`${m.round}-${idx}`} style={styles.negBubble}>
                        <View style={styles.rowBetween}>
                          <Badge
                            label={`R${m.round} · ${m.stance.replace('_', ' ').toUpperCase()}`}
                            tone={
                              m.stance === 'consensus'
                                ? 'success'
                                : m.stance === 'counter_proposal'
                                ? 'warning'
                                : 'info'
                            }
                          />
                          <Text style={styles.negRoute}>
                            {m.fromAgent.replace('_', ' ')} → {m.toAgent.replace('_', ' ')}
                          </Text>
                        </View>
                        <Text style={styles.negMsg}>{m.message}</Text>
                      </View>
                    ))}
                  </Card>
                </>
              )}
            </View>
          )}

          {/* TAB 4: TRANSPARENT EXECUTION LOGS */}
          {tab === 'logs' && (
            <View style={{ gap: spacing.sm }}>
              {!activeRun ? (
                <EmptyState
                  icon="terminal-outline"
                  title="No execution telemetry yet"
                  message="Run the multi-agent pipeline to inspect timestamped agent thoughts, tool calls, solver timings, and audit records."
                  actionTitle="Go to Simulator"
                  onAction={() => setTab('simulator')}
                />
              ) : (
                <>
                  <DemoBanner
                    text={`Run ${activeRun.runId} · Engine: ${activeRun.llmEngine} · ${activeRun.executionLogs.length} timestamped steps logged.`}
                  />
                  {activeRun.executionLogs.map((log) => (
                    <Card key={`${log.step}-${log.timestamp}`}>
                      <View style={styles.rowBetween}>
                        <Badge
                          label={`#${log.step} · ${log.agent.replace('_', ' ')}`}
                          tone={
                            log.status === 'retry'
                              ? 'warning'
                              : log.status === 'failed'
                              ? 'error'
                              : 'brand'
                          }
                        />
                        <Text style={styles.metaText}>
                          {log.durationMs} ms · {log.phase}
                        </Text>
                      </View>
                      {log.toolName ? (
                        <Text style={styles.toolTag}>tool: {log.toolName}</Text>
                      ) : null}
                      <Text style={styles.logSummary}>{log.summary}</Text>
                      <Text style={styles.logTime}>{log.timestamp}</Text>
                    </Card>
                  ))}
                </>
              )}
            </View>
          )}

          {/* TAB 5: DEMAND FORECASTS & LEGACY RECOMMENDATIONS */}
          {tab === 'forecasts' && (
            <View style={{ gap: spacing.md }}>
              {activeRun && activeRun.forecasts.length > 0 ? (
                <>
                  <Text style={styles.secHeading}>
                    Agent 1 — Live SKU Demand & Safety Stock Forecasts
                  </Text>
                  {activeRun.forecasts.map((f) => (
                    <Card key={f.productId}>
                      <View style={styles.rowBetween}>
                        <Badge
                          label={
                            f.status === 'stockout_risk'
                              ? `Stockout in ${f.stockoutHorizonDays}d`
                              : f.status === 'overstock'
                              ? 'Overstock'
                              : 'Healthy Cover'
                          }
                          tone={
                            f.status === 'stockout_risk'
                              ? 'error'
                              : f.status === 'overstock'
                              ? 'warning'
                              : 'success'
                          }
                        />
                        <Text style={styles.skuTag}>{f.sku}</Text>
                      </View>
                      <Text style={styles.cardTitle}>{f.productName}</Text>
                      <KeyValueRow label="Available Stock" value={formatQty(f.currentAvailable, f.unit)} />
                      <KeyValueRow label="Daily Velocity" value={`${f.dailyVelocity} ${f.unit}/day`} />
                      <KeyValueRow label="30-Day Forecast" value={formatQty(f.projectedDemand30d, f.unit)} />
                      <KeyValueRow label="Safety Stock / ROP" value={`${f.safetyStock} / ${f.reorderPoint} ${f.unit}`} />
                      <KeyValueRow label="Replenishment Deficit" value={formatQty(f.deficitQty, f.unit)} />
                      <Text style={styles.toolTag}>method: {f.methodUsed}</Text>
                    </Card>
                  ))}
                </>
              ) : (
                legacyForecasts.map((f) => (
                  <Card key={f.id}>
                    <View style={styles.rowBetween}>
                      <Badge
                        label={
                          f.status === 'stockout_risk'
                            ? `Stockout in ${f.stockoutHorizonDays}d`
                            : 'Healthy Cover'
                        }
                        tone={f.status === 'stockout_risk' ? 'error' : 'success'}
                      />
                      <Text style={styles.skuTag}>{f.sku}</Text>
                    </View>
                    <Text style={styles.cardTitle}>{f.productName}</Text>
                    <View style={{ marginTop: spacing.sm }}>
                      <MiniBarChart data={f.monthlyTrend} />
                    </View>
                  </Card>
                ))
              )}

              {recommendations.length > 0 && (
                <>
                  <Text style={styles.secHeading}>Saved AI Recommendations</Text>
                  {recommendations.map((rec) => (
                    <Card
                      key={rec.id}
                      onPress={() => navigation.navigate('AIRecommendationDetail', { id: rec.id })}
                    >
                      <View style={styles.rowBetween}>
                        <Badge label={rec.status.toUpperCase()} tone={rec.status === 'accepted' ? 'success' : 'warning'} />
                        <Text style={styles.metaText}>{rec.confidencePercent}% conf.</Text>
                      </View>
                      <Text style={styles.cardTitle}>{rec.title}</Text>
                      <Text style={styles.metaText}>{rec.detectedIssue}</Text>
                    </Card>
                  ))}
                </>
              )}
            </View>
          )}
        </Screen>
      </Screen>
    </View>
  );
}

export function AIRecommendationDetailScreen({ navigation, route }: any) {
  const id = route?.params?.id;
  const rec = useAppStore((s) => s.aiRecommendations.find((r) => r.id === id));
  const updateStatus = useAppStore((s) => s.updateAIRecommendationStatus);

  if (!rec) {
    return (
      <Screen edges={['top']}>
        <AppHeader title="AI Recommendation" onBack={() => navigation.goBack()} />
        <EmptyState icon="analytics-outline" title="Not found" message="Recommendation unavailable." />
      </Screen>
    );
  }

  const maxCost = rec.options ? Math.max(...rec.options.map((o) => o.costInr)) : rec.estimatedCostInr;

  const act = (status: 'accepted' | 'rejected' | 'approval_requested', label: string) => {
    updateStatus(rec.id, status);
    Alert.alert('Decision Recorded', `Recommendation marked as "${label}".`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Decision Analysis"
          subtitle={rec.relatedReference || 'AI Control Tower'}
          onBack={() => navigation.goBack()}
        />
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.md, paddingTop: spacing.md }}>
          <Card>
            <View style={styles.rowBetween}>
              <Badge
                label={rec.status.replace('_', ' ').toUpperCase()}
                tone={rec.status === 'accepted' ? 'success' : rec.status === 'rejected' ? 'error' : 'warning'}
              />
              <Text style={styles.metaText}>Confidence: {rec.confidencePercent}%</Text>
            </View>
            <Text style={styles.heroTitle}>{rec.title}</Text>
            <KeyValueRow label="Detected Issue" value={rec.detectedIssue} />
            <KeyValueRow label="Reason" value={rec.reason} />
            <KeyValueRow label="Proposed Action" value={rec.proposedAction} />
            <KeyValueRow label="Estimated Cost" value={formatINR(rec.estimatedCostInr)} />
            <KeyValueRow label="Est. Delivery Time" value={`${rec.estimatedDeliveryDays} days`} />
            <KeyValueRow label="SLA Impact" value={rec.slaImpact} />
          </Card>

          {rec.options && rec.options.length > 0 && (
            <Card>
              <Text style={styles.secHeading}>Cost vs SLA Trade-Off Comparison</Text>
              {rec.options.map((opt) => (
                <View key={opt.id} style={styles.dirBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.dirTitle}>{opt.label}</Text>
                    {opt.recommended ? <Badge label="Recommended" tone="success" /> : null}
                  </View>
                  <Text style={styles.metaText}>{opt.description}</Text>
                  <View style={{ marginTop: spacing.xs }}>
                    <ComparisonBar
                      label="Transportation Cost"
                      valueLabel={formatINR(opt.costInr)}
                      percent={(opt.costInr / Math.max(1, maxCost)) * 100}
                      color={colors.info}
                    />
                    <ComparisonBar
                      label="SLA Compliance"
                      valueLabel={`${opt.slaCompliancePercent}%`}
                      percent={opt.slaCompliancePercent}
                      color={colors.success}
                    />
                  </View>
                </View>
              ))}
            </Card>
          )}

          <Card>
            <View style={{ gap: spacing.sm }}>
              <PrimaryButton title="Accept Recommendation" icon="checkmark-circle-outline" onPress={() => act('accepted', 'Accepted')} />
              <PrimaryButton title="Reject Recommendation" icon="close-circle-outline" variant="secondary" onPress={() => act('rejected', 'Rejected')} />
            </View>
          </Card>
        </Screen>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.darkGreen,
    flex: 1,
  },
  tabsRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  secHeading: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: 4,
  },
  fieldLabel: {
    ...typography.bodySemiBold,
    fontSize: 12.5,
    marginBottom: 6,
    marginTop: 4,
  },
  metaText: {
    ...typography.caption,
    marginTop: 2,
    lineHeight: 18,
  },
  presetCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.ivory,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetCardSelected: {
    backgroundColor: colors.lightSage,
    borderColor: colors.leafGreen,
    borderWidth: 1.6,
  },
  presetTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
    flex: 1,
  },
  presetMeta: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.leafGreen,
    marginTop: 4,
  },
  runHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  runHistoryActive: {
    backgroundColor: '#F3F8F2',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
  },
  runTitle: {
    ...typography.bodySemiBold,
    fontSize: 13,
  },
  kpiHeroCard: {
    borderColor: colors.leafGreen,
    backgroundColor: '#F7FAF5',
  },
  heroTitle: {
    ...typography.h2,
    fontSize: 18,
    marginTop: spacing.sm,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  kpiTile: {
    width: '48%',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  kpiBefore: {
    fontSize: 11.5,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
    marginTop: 2,
  },
  kpiAfter: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 1,
  },
  planPicked: {
    borderColor: colors.leafGreen,
    borderWidth: 1.8,
    backgroundColor: '#F7FAF5',
  },
  cardTitle: {
    ...typography.h3,
    fontSize: 15,
    marginTop: 4,
  },
  dirBox: {
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dirTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
    marginTop: 5,
  },
  commBox: {
    backgroundColor: '#F4F7F9',
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.infoBorder,
  },
  commSubj: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 4,
  },
  checkTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.darkGreen,
    textTransform: 'capitalize',
  },
  negBubble: {
    backgroundColor: colors.ivory,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  negRoute: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  negMsg: {
    ...typography.body,
    fontSize: 13,
    marginTop: 6,
    lineHeight: 19,
  },
  toolTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.info,
    marginTop: 4,
  },
  logSummary: {
    ...typography.body,
    fontSize: 13,
    marginTop: 4,
    lineHeight: 19,
  },
  logTime: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 4,
  },
  skuTag: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textMuted,
  },
  endpointDrawer: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.xs,
    padding: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  endpointTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
    color: colors.darkGreen,
  },
  endpointHint: {
    fontSize: 11.5,
    color: colors.textMuted,
  },
  endpointPresetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
