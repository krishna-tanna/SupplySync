import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { RouteWaypoint } from '../../types';
import { colors, radius, spacing } from '../../theme';

export function SimulatedRouteMap({
  waypoints,
  isDelayed = false,
  height = 200,
}: {
  waypoints: RouteWaypoint[];
  isDelayed?: boolean;
  height?: number;
}) {
  const width = 340;
  const pts = waypoints.map((wp) => ({
    ...wp,
    cx: (wp.xPercent / 100) * width,
    cy: (wp.yPercent / 100) * height,
  }));

  return (
    <View style={styles.wrap}>
      <View style={styles.topLabel}>
        <Ionicons name="map-outline" size={13} color={colors.leafGreen} />
        <Text style={styles.topLabelText}>
          Simulated Route Map (Sample Coordinates — Not Live GPS)
        </Text>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Subtle terrain backdrop */}
        <Rect x={0} y={0} width={width} height={height} fill="#EEF2E8" rx={12} />
        <Path
          d={`M 0 ${height * 0.65} Q ${width * 0.25} ${height * 0.55}, ${width * 0.5} ${height * 0.72} T ${width} ${height * 0.5} L ${width} ${height} L 0 ${height} Z`}
          fill="#E2E9D9"
        />
        {/* Subtle grid */}
        {[0.25, 0.5, 0.75].map((f) => (
          <Line
            key={`v-${f}`}
            x1={width * f}
            y1={0}
            x2={width * f}
            y2={height}
            stroke="#D6DFCB"
            strokeWidth={0.8}
          />
        ))}
        {[0.3, 0.65].map((f) => (
          <Line
            key={`h-${f}`}
            x1={0}
            y1={height * f}
            x2={width}
            y2={height * f}
            stroke="#D6DFCB"
            strokeWidth={0.8}
          />
        ))}

        {/* Route segments */}
        {pts.slice(0, -1).map((p, idx) => {
          const next = pts[idx + 1];
          const done = p.completed && next.completed;
          return (
            <Line
              key={`seg-${idx}`}
              x1={p.cx}
              y1={p.cy}
              x2={next.cx}
              y2={next.cy}
              stroke={done ? (isDelayed && next.isCurrent ? colors.warning : colors.leafGreen) : colors.sage}
              strokeWidth={done ? 4 : 3}
              strokeDasharray={done ? undefined : '6,5'}
              strokeLinecap="round"
            />
          );
        })}

        {/* Waypoint markers */}
        {pts.map((p, idx) => {
          const markerColor = p.isCurrent
            ? isDelayed
              ? colors.warning
              : colors.leafGreen
            : p.completed
            ? colors.leafGreen
            : colors.white;
          const strokeColor = p.isCurrent
            ? isDelayed
              ? colors.warning
              : colors.darkGreen
            : colors.leafGreen;

          return (
            <React.Fragment key={`${p.city}-${idx}`}>
              {p.isCurrent ? (
                <Circle
                  cx={p.cx}
                  cy={p.cy}
                  r={15}
                  fill={isDelayed ? 'rgba(181,123,28,0.2)' : 'rgba(71,122,80,0.2)'}
                />
              ) : null}
              <Circle
                cx={p.cx}
                cy={p.cy}
                r={p.isCurrent ? 8 : 6.5}
                fill={markerColor}
                stroke={strokeColor}
                strokeWidth={2.2}
              />
              <SvgText
                x={p.cx}
                y={p.cy > height * 0.7 ? p.cy - 14 : p.cy + 20}
                fontSize={10.5}
                fontWeight="700"
                fill={colors.darkGreen}
                textAnchor="middle"
              >
                {p.city}
              </SvgText>
              <SvgText
                x={p.cx}
                y={p.cy > height * 0.7 ? p.cy - 3 : p.cy + 31}
                fontSize={8.5}
                fill={colors.textSecondary}
                textAnchor="middle"
              >
                {p.role}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#EEF2E8',
  },
  topLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topLabelText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    flex: 1,
  },
});
