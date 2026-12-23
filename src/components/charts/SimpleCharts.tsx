import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, spacing, typography } from '../../theme';

export function MiniBarChart({
  data,
  height = 140,
  barColor = colors.leafGreen,
  secondaryColor = colors.sage,
}: {
  data: { label: string; actual: number; forecast: number }[];
  height?: number;
  barColor?: string;
  secondaryColor?: string;
}) {
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.actual, d.forecast))
  );
  const width = 300;
  const chartBottom = height - 24;
  const chartTop = 14;
  const usableHeight = chartBottom - chartTop;
  const groupWidth = (width - 20) / Math.max(1, data.length);

  return (
    <View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line x1={8} y1={chartBottom} x2={width - 8} y2={chartBottom} stroke={colors.border} strokeWidth={1} />
        <Line
          x1={8}
          y1={chartTop + usableHeight / 2}
          x2={width - 8}
          y2={chartTop + usableHeight / 2}
          stroke={colors.border}
          strokeWidth={1}
          strokeDasharray="4,4"
        />
        {data.map((item, idx) => {
          const xCenter = 10 + groupWidth * idx + groupWidth / 2;
          const actualH = (item.actual / maxVal) * usableHeight;
          const forecastH = (item.forecast / maxVal) * usableHeight;
          return (
            <React.Fragment key={item.label}>
              {item.actual > 0 && (
                <Rect
                  x={xCenter - 11}
                  y={chartBottom - actualH}
                  width={10}
                  height={Math.max(3, actualH)}
                  rx={3}
                  fill={barColor}
                />
              )}
              <Rect
                x={xCenter + 1}
                y={chartBottom - forecastH}
                width={10}
                height={Math.max(3, forecastH)}
                rx={3}
                fill={secondaryColor}
              />
              <SvgText
                x={xCenter}
                y={height - 6}
                fontSize={10}
                fill={colors.textMuted}
                textAnchor="middle"
              >
                {item.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: barColor }]} />
          <Text style={styles.legendText}>Actual Demand</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: secondaryColor }]} />
          <Text style={styles.legendText}>Forecast (Demo)</Text>
        </View>
      </View>
    </View>
  );
}

export function ComparisonBar({
  label,
  valueLabel,
  percent,
  color,
}: {
  label: string;
  valueLabel: string;
  percent: number;
  color: string;
}) {
  const clamped = Math.max(4, Math.min(100, percent));
  return (
    <View style={styles.compRow}>
      <View style={styles.compHeader}>
        <Text style={styles.compLabel}>{label}</Text>
        <Text style={styles.compVal}>{valueLabel}</Text>
      </View>
      <View style={styles.compTrack}>
        <View style={[styles.compFill, { width: `${clamped}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export function DonutProgress({
  percent,
  size = 76,
  strokeWidth = 9,
  color = colors.leafGreen,
  label,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}) {
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          stroke={colors.lightSage}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Path
          d={`M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r}`}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      <View style={styles.donutCenter}>
        <Text style={styles.donutText}>{Math.round(clamped)}%</Text>
        {label ? <Text style={styles.donutSub}>{label}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.lg,
    marginTop: 6,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendText: {
    ...typography.caption,
  },
  compRow: {
    marginBottom: spacing.sm,
  },
  compHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  compLabel: {
    ...typography.caption,
    color: colors.darkGreen,
  },
  compVal: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  compTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.ivoryDeep,
    overflow: 'hidden',
  },
  compFill: {
    height: '100%',
    borderRadius: 4,
  },
  donutCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.darkGreen,
  },
  donutSub: {
    fontSize: 9,
    color: colors.textMuted,
    fontWeight: '600',
  },
});
