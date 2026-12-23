import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import type { NetworkNode, SupplyNetworkSnapshot } from '../../types/controlTower';
import { colors, radius, spacing, typography } from '../../theme';

export function SupplyNetworkGraph({
  snapshot,
  height = 240,
}: {
  snapshot: SupplyNetworkSnapshot;
  height?: number;
}) {
  const [selectedNode, setSelectedNode] = useState<NetworkNode | null>(null);
  const width = 340;

  const nodePos = new Map<string, { cx: number; cy: number; node: NetworkNode }>();
  snapshot.nodes.forEach((n) => {
    nodePos.set(n.id, {
      cx: Math.max(24, Math.min(width - 24, (n.xPercent / 100) * width)),
      cy: Math.max(24, Math.min(height - 28, (n.yPercent / 100) * height)),
      node: n,
    });
  });

  // Render up to 14 key edges so the SVG stays legible on mobile screens
  const visibleEdges = [
    ...snapshot.edges.filter((e) => e.status === 'blocked' || e.status === 'rerouted'),
    ...snapshot.edges.filter((e) => e.status !== 'blocked' && e.status !== 'rerouted'),
  ].slice(0, 14);

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Ionicons name="git-network-outline" size={14} color={colors.leafGreen} />
        <Text style={styles.headerText}>
          Multi-Tier Supply Network ({snapshot.nodes.length} nodes · {snapshot.edges.length} lanes)
        </Text>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Rect x={0} y={0} width={width} height={height} fill="#EEF2E8" />
        {/* Tier gridlines */}
        {[0.25, 0.5, 0.75].map((f) => (
          <Line
            key={`v-${f}`}
            x1={width * f}
            y1={0}
            x2={width * f}
            y2={height}
            stroke="#D9E2CE"
            strokeWidth={0.8}
          />
        ))}
        {[0.33, 0.66].map((f) => (
          <Line
            key={`h-${f}`}
            x1={0}
            y1={height * f}
            x2={width}
            y2={height * f}
            stroke="#D9E2CE"
            strokeWidth={0.8}
          />
        ))}

        {/* Corridor edges */}
        {visibleEdges.map((edge) => {
          const from = nodePos.get(edge.fromNodeId);
          const to = nodePos.get(edge.toNodeId);
          if (!from || !to) return null;
          const isBlocked = edge.status === 'blocked';
          const isDelayed = edge.status === 'delayed';
          const isRerouted = edge.status === 'rerouted';
          const stroke = isBlocked
            ? colors.error
            : isDelayed
            ? colors.warning
            : isRerouted
            ? colors.leafGreen
            : edge.mode === 'inter_warehouse'
            ? colors.info
            : colors.sage;

          return (
            <Line
              key={edge.id}
              x1={from.cx}
              y1={from.cy}
              x2={to.cx}
              y2={to.cy}
              stroke={stroke}
              strokeWidth={isBlocked || isRerouted ? 2.6 : 1.5}
              strokeDasharray={isBlocked ? '4,4' : isRerouted ? '6,3' : undefined}
              opacity={isBlocked ? 0.95 : 0.75}
            />
          );
        })}

        {/* Supply chain nodes */}
        {snapshot.nodes.map((node) => {
          const pos = nodePos.get(node.id);
          if (!pos) return null;
          const fill =
            node.health === 'disrupted'
              ? colors.error
              : node.health === 'warning'
              ? colors.warning
              : node.tier === 'demand_hub'
              ? colors.darkGreen
              : node.tier === 'warehouse'
              ? colors.info
              : colors.leafGreen;

          return (
            <React.Fragment key={node.id}>
              {node.health !== 'healthy' ? (
                <Circle
                  cx={pos.cx}
                  cy={pos.cy}
                  r={14}
                  fill={node.health === 'disrupted' ? 'rgba(179,67,59,0.2)' : 'rgba(181,123,28,0.2)'}
                />
              ) : null}
              <Circle
                cx={pos.cx}
                cy={pos.cy}
                r={node.tier === 'demand_hub' ? 8.5 : 7}
                fill={fill}
                stroke={colors.white}
                strokeWidth={2}
              />
              <SvgText
                x={pos.cx}
                y={pos.cy > height - 42 ? pos.cy - 12 : pos.cy + 18}
                fontSize={9.5}
                fontWeight="700"
                fill={colors.darkGreen}
                textAnchor="middle"
              >
                {node.city}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legItem}>
          <View style={[styles.dot, { backgroundColor: colors.leafGreen }]} />
          <Text style={styles.legText}>Supplier</Text>
        </View>
        <View style={styles.legItem}>
          <View style={[styles.dot, { backgroundColor: colors.info }]} />
          <Text style={styles.legText}>Warehouse</Text>
        </View>
        <View style={styles.legItem}>
          <View style={[styles.dot, { backgroundColor: colors.darkGreen }]} />
          <Text style={styles.legText}>Hub</Text>
        </View>
        <View style={styles.legItem}>
          <View style={[styles.dot, { backgroundColor: colors.error }]} />
          <Text style={styles.legText}>Disrupted</Text>
        </View>
      </View>

      {/* Node Inspector Chips */}
      <View style={styles.nodeChips}>
        {snapshot.nodes.map((n) => {
          const active = selectedNode?.id === n.id;
          return (
            <TouchableOpacity
              key={n.id}
              onPress={() => setSelectedNode(active ? null : n)}
              style={[
                styles.nodeChip,
                n.health === 'disrupted' && styles.nodeChipErr,
                active && styles.nodeChipSelected,
              ]}
            >
              <Text
                style={[
                  styles.nodeChipText,
                  active && { color: colors.white },
                ]}
                numberOfLines={1}
              >
                {n.city} ({n.tier === 'demand_hub' ? 'Hub' : n.tier === 'warehouse' ? 'WH' : 'Sup'})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {selectedNode ? (
        <View style={styles.inspector}>
          <Text style={styles.inspTitle}>{selectedNode.label}</Text>
          <Text style={styles.inspSub}>
            {selectedNode.city}, {selectedNode.state} · Tier: {selectedNode.tier.replace('_', ' ')} · Health: {selectedNode.health.toUpperCase()}
          </Text>
          <Text style={styles.inspSub}>
            Available Stock/Cap: {Math.round(selectedNode.availableStock).toLocaleString('en-IN')} · Lead Time: {selectedNode.leadTimeDays}d
          </Text>
          {selectedNode.riskNotes.length > 0 ? (
            <Text style={styles.inspRisk}>{selectedNode.riskNotes.join(' · ')}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
  },
  headerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.ivory,
  },
  legItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  nodeChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    padding: spacing.sm,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  nodeChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.ivoryDeep,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nodeChipErr: {
    backgroundColor: colors.errorBg,
    borderColor: colors.errorBorder,
  },
  nodeChipSelected: {
    backgroundColor: colors.leafGreen,
    borderColor: colors.leafGreen,
  },
  nodeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.darkGreen,
  },
  inspector: {
    padding: spacing.md,
    backgroundColor: colors.ivory,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inspTitle: {
    ...typography.bodySemiBold,
    fontSize: 13.5,
  },
  inspSub: {
    ...typography.caption,
    marginTop: 2,
  },
  inspRisk: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.error,
    marginTop: 4,
  },
});
