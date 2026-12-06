import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type {
  BarChartSpec,
  BreakdownBarSpec,
  ChecklistSpec,
  ComparisonTableSpec,
  KeyValueCardSpec,
  LineChartSpec,
  MetricGridSpec,
  TimelineStepsSpec,
  VizSpec,
  VizTone,
} from './vizSchema';

/**
 * JAI Generative UI：6 种纯 React Native 原生可视化组件渲染器（100% Expo Go 兼容）。
 */

const PALETTE = ['#1C1C1E', '#48484A', '#636366', '#8E8E93', '#AEAEB2', '#D1D1D6'];

function toneColor(
  tone: VizTone | undefined,
  themeColors: ReturnType<typeof useColorTheme>['colors'],
): string {
  switch (tone) {
    case 'accent':
      return themeColors.accent;
    case 'good':
      return '#34C759';
    case 'warn':
      return '#FF9500';
    case 'danger':
      return '#FF3B30';
    default:
      return themeColors.text;
  }
}

export function JaiVizPendingPlaceholder() {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.card,
        styles.pendingRow,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-pending"
    >
      <ActivityIndicator color={theme.colors.accent} size="small" />
      <Text style={[styles.pendingText, { color: theme.colors.textSecondary }]}>
        正在生成可视化视图…
      </Text>
    </View>
  );
}

function MetricGridCard({ spec }: { spec: MetricGridSpec }) {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-metric-grid"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <View style={styles.metricGrid}>
        {spec.items.map((item, idx) => (
          <View
            key={`${item.label}-${idx}`}
            style={[styles.metricBox, { backgroundColor: theme.colors.bgSecondary }]}
          >
            <Text numberOfLines={1} style={[styles.metricLabel, { color: theme.colors.textSecondary }]}>
              {item.label}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.metricValue, { color: toneColor(item.tone, theme.colors) }]}
            >
              {item.value}
            </Text>
            {item.subtext ? (
              <Text numberOfLines={1} style={[styles.metricSub, { color: theme.colors.textTertiary }]}>
                {item.subtext}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

function BarChartCard({ spec }: { spec: BarChartSpec }) {
  const theme = useColorTheme();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const maxVal = spec.items.reduce((max, item) => Math.max(max, item.value), 0);
  const activeItem =
    selectedIdx !== null ? spec.items[selectedIdx] : spec.items[spec.items.length - 1];

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-bar-chart"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      {activeItem !== undefined ? (
        <Text
          numberOfLines={1}
          style={[styles.barDetail, { color: theme.colors.accent }]}
          testID="jai-viz-bar-detail"
        >
          {activeItem.label}：{activeItem.value.toLocaleString()}
          {activeItem.unit ? ` ${activeItem.unit}` : ''}
        </Text>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.barScroll}>
        <View style={styles.barRow}>
          {spec.items.map((item, idx) => {
            const ratio = maxVal > 0 ? item.value / maxVal : 0;
            const isSelected = selectedIdx === idx;
            return (
              <Pressable
                accessibilityRole="button"
                key={`${item.label}-${idx}`}
                onPress={() => setSelectedIdx(idx)}
                style={styles.barCol}
                testID={`jai-viz-bar-${idx}`}
              >
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: Math.max(4, Math.round(64 * ratio)),
                        backgroundColor: isSelected ? theme.colors.accent : '#5AC8FA',
                        opacity: item.value > 0 ? 1 : 0.35,
                      },
                    ]}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.barAxis,
                    { color: isSelected ? theme.colors.accent : theme.colors.textTertiary },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function BreakdownBarCard({ spec }: { spec: BreakdownBarSpec }) {
  const theme = useColorTheme();
  const total = spec.segments.reduce((sum, seg) => sum + seg.value, 0);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-breakdown-bar"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <View style={[styles.segTrack, { backgroundColor: theme.colors.bgSecondary }]}>
        {spec.segments.map((seg, idx) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          if (pct <= 0) return null;
          return (
            <View
              key={`${seg.label}-${idx}`}
              style={{
                width: `${pct}%`,
                height: '100%',
                backgroundColor: seg.color ?? PALETTE[idx % PALETTE.length],
              }}
            />
          );
        })}
      </View>
      <View style={styles.legendList}>
        {spec.segments.map((seg, idx) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          const color = seg.color ?? PALETTE[idx % PALETTE.length];
          return (
            <View key={`${seg.label}-${idx}`} style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: color }]} />
              <Text
                numberOfLines={1}
                style={[styles.legendLabel, { color: theme.colors.text }]}
              >
                {seg.label}
              </Text>
              <Text style={[styles.legendValue, { color: theme.colors.textSecondary }]}>
                {pct}%
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function ComparisonTableCard({ spec }: { spec: ComparisonTableSpec }) {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-comparison-table"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={[styles.tableBox, { borderColor: theme.colors.separator }]}>
          <View
            style={[
              styles.tableRow,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderBottomColor: theme.colors.separator,
                borderBottomWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            {spec.headers.map((header, colIdx) => (
              <View
                key={`h-${colIdx}`}
                style={[
                  styles.tableCell,
                  colIdx > 0
                    ? {
                        borderLeftColor: theme.colors.separator,
                        borderLeftWidth: StyleSheet.hairlineWidth,
                      }
                    : null,
                ]}
              >
                <Text style={[styles.tableHeaderText, { color: theme.colors.text }]}>
                  {header}
                </Text>
              </View>
            ))}
          </View>
          {spec.rows.map((row, rowIdx) => (
            <View
              key={`r-${rowIdx}`}
              style={[
                styles.tableRow,
                {
                  borderTopColor: theme.colors.separator,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              {row.map((cell, colIdx) => (
                <View
                  key={`c-${rowIdx}-${colIdx}`}
                  style={[
                    styles.tableCell,
                    colIdx > 0
                      ? {
                          borderLeftColor: theme.colors.separator,
                          borderLeftWidth: StyleSheet.hairlineWidth,
                        }
                      : null,
                  ]}
                >
                  <Text style={[styles.tableCellText, { color: theme.colors.text }]}>
                    {cell}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function TimelineStepsCard({ spec }: { spec: TimelineStepsSpec }) {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-timeline-steps"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <View style={styles.timelineList}>
        {spec.steps.map((step, idx) => (
          <View key={`${step.title}-${idx}`} style={styles.timelineRow}>
            <View style={styles.timelineRail}>
              <View
                style={[
                  styles.timelineDot,
                  {
                    backgroundColor: step.done ? '#34C759' : theme.colors.accent,
                  },
                ]}
              />
              {idx < spec.steps.length - 1 ? (
                <View
                  style={[styles.timelineLine, { backgroundColor: theme.colors.separator }]}
                />
              ) : null}
            </View>
            <View style={styles.timelineContent}>
              <View style={styles.timelineHeader}>
                <Text style={[styles.timelineTitle, { color: theme.colors.text }]}>
                  {step.title}
                </Text>
                {step.badge ? (
                  <View
                    style={[styles.badge, { backgroundColor: theme.colors.bgSecondary }]}
                  >
                    <Text style={[styles.badgeText, { color: theme.colors.accent }]}>
                      {step.badge}
                    </Text>
                  </View>
                ) : null}
              </View>
              {step.detail ? (
                <Text style={[styles.timelineDetail, { color: theme.colors.textSecondary }]}>
                  {step.detail}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function ChecklistCard({ spec }: { spec: ChecklistSpec }) {
  const theme = useColorTheme();
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of spec.items) {
      initial[item.id] = item.checked === true;
    }
    return initial;
  });

  const toggle = (id: string) => {
    setCheckedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-checklist"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <View style={styles.checkList}>
        {spec.items.map((item) => {
          const isChecked = checkedMap[item.id] === true;
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isChecked }}
              key={item.id}
              onPress={() => toggle(item.id)}
              style={styles.checkRow}
              testID={`jai-viz-check-${item.id}`}
            >
              <View
                style={[
                  styles.checkBox,
                  {
                    borderColor: isChecked ? theme.colors.accent : theme.colors.separator,
                    backgroundColor: isChecked ? theme.colors.accent : 'transparent',
                  },
                ]}
              >
                {isChecked ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <Text
                style={[
                  styles.checkText,
                  {
                    color: isChecked ? theme.colors.textTertiary : theme.colors.text,
                    textDecorationLine: isChecked ? 'line-through' : 'none',
                  },
                ]}
              >
                {item.text}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function JaiVizRenderer({ spec }: { spec: VizSpec }) {
  switch (spec.type) {
    case 'metric_grid':
      return <MetricGridCard spec={spec} />;
    case 'bar_chart':
      return <BarChartCard spec={spec} />;
    case 'breakdown_bar':
      return <BreakdownBarCard spec={spec} />;
    case 'comparison_table':
      return <ComparisonTableCard spec={spec} />;
    case 'timeline_steps':
      return <TimelineStepsCard spec={spec} />;
    case 'checklist':
      return <ChecklistCard spec={spec} />;
    case 'line_chart':
      return <LineChartCard spec={spec} />;
    case 'key_value_card':
      return <KeyValueCard spec={spec} />;
  }
}

const LINE_HEIGHT = 76;

function LineChartCard({ spec }: { spec: LineChartSpec }) {
  const theme = useColorTheme();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const minVal = spec.points.reduce((m, p) => Math.min(m, p.value), spec.points[0]?.value ?? 0);
  const maxVal = spec.points.reduce((m, p) => Math.max(m, p.value), spec.points[0]?.value ?? 0);
  const span = maxVal - minVal;
  const lineColor =
    spec.trend === 'up'
      ? '#34C759'
      : spec.trend === 'down'
        ? '#FF3B30'
        : theme.colors.accent;
  const activePoint =
    selectedIdx !== null ? spec.points[selectedIdx] : spec.points[spec.points.length - 1];

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-line-chart"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      {activePoint !== undefined ? (
        <Text
          numberOfLines={1}
          style={[styles.barDetail, { color: lineColor }]}
          testID="jai-viz-line-detail"
        >
          {activePoint.label}：{activePoint.value}
          {spec.unit ? ` ${spec.unit}` : ''}
        </Text>
      ) : null}
      <View style={styles.lineArea}>
        {spec.points.map((pt, idx) => {
          const norm = span > 0 ? (pt.value - minVal) / span : 0.5;
          const heightPx = Math.max(8, Math.round(12 + norm * (LINE_HEIGHT - 20)));
          const isSelected = selectedIdx === idx;
          return (
            <Pressable
              accessibilityRole="button"
              key={`${pt.label}-${idx}`}
              onPress={() => setSelectedIdx(idx)}
              style={styles.lineCol}
              testID={`jai-viz-line-node-${idx}`}
            >
              <View style={styles.lineTrack}>
                <View
                  style={[
                    styles.lineAreaBar,
                    {
                      height: heightPx,
                      backgroundColor: lineColor,
                      opacity: isSelected ? 0.34 : 0.16,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.lineDot,
                    {
                      bottom: heightPx - 4,
                      backgroundColor: lineColor,
                      borderColor: theme.colors.bgElevated,
                      transform: [{ scale: isSelected ? 1.35 : 1 }],
                    },
                  ]}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.barAxis,
                  { color: isSelected ? lineColor : theme.colors.textTertiary },
                ]}
              >
                {pt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function KeyValueCard({ spec }: { spec: KeyValueCardSpec }) {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-viz-key-value"
    >
      <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{spec.title}</Text>
      <View style={styles.kvList}>
        {spec.rows.map((row, idx) => (
          <View
            key={`${row.label}-${idx}`}
            style={[
              styles.kvRow,
              idx > 0
                ? {
                    borderTopColor: theme.colors.separator,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  }
                : null,
            ]}
          >
            <Text style={[styles.kvLabel, { color: theme.colors.textSecondary }]}>
              {row.label}
            </Text>
            <View style={styles.kvRight}>
              {row.badge ? (
                <View style={[styles.badge, { backgroundColor: theme.colors.bgSecondary }]}>
                  <Text style={[styles.badgeText, { color: theme.colors.accent }]}>
                    {row.badge}
                  </Text>
                </View>
              ) : null}
              <Text style={[styles.kvValue, { color: theme.colors.text }]}>
                {row.value}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    marginVertical: spacing.xs,
    padding: spacing.md,
    width: '100%',
  },
  cardTitle: {
    ...typography.subheadline,
    fontWeight: '700',
  },
  pendingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  pendingText: {
    ...typography.caption,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  metricBox: {
    borderRadius: radii.small,
    flexBasis: '48%',
    flexGrow: 1,
    gap: 2,
    minWidth: 110,
    padding: spacing.sm,
  },
  metricLabel: {
    ...typography.caption,
  },
  metricValue: {
    ...typography.body,
    fontWeight: '700',
  },
  metricSub: {
    ...typography.caption,
  },
  barDetail: {
    ...typography.caption,
    fontWeight: '600',
  },
  barScroll: {
    flexGrow: 0,
  },
  barRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 10,
    minWidth: '100%',
    paddingTop: spacing.xs,
  },
  barCol: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
    minWidth: 36,
  },
  barTrack: {
    alignItems: 'center',
    height: 64,
    justifyContent: 'flex-end',
    width: '100%',
  },
  barFill: {
    borderRadius: 4,
    maxWidth: 24,
    width: '68%',
  },
  barAxis: {
    fontSize: 10,
  },
  segTrack: {
    borderRadius: 4,
    flexDirection: 'row',
    height: 10,
    overflow: 'hidden',
    width: '100%',
  },
  legendList: {
    gap: 4,
  },
  legendRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  legendDot: {
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  legendLabel: {
    ...typography.caption,
    flex: 1,
  },
  legendValue: {
    ...typography.caption,
    fontWeight: '600',
  },
  tableBox: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableCell: {
    minWidth: 84,
    maxWidth: 180,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  tableHeaderText: {
    ...typography.caption,
    fontWeight: '700',
  },
  tableCellText: {
    ...typography.caption,
  },
  timelineList: {
    gap: spacing.xs,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  timelineRail: {
    alignItems: 'center',
    width: 14,
  },
  timelineDot: {
    borderRadius: 5,
    height: 10,
    marginTop: 4,
    width: 10,
  },
  timelineLine: {
    flex: 1,
    marginTop: 2,
    width: 2,
  },
  timelineContent: {
    flex: 1,
    gap: 2,
    paddingBottom: spacing.xs,
  },
  timelineHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  timelineTitle: {
    ...typography.caption,
    flexShrink: 1,
    fontWeight: '600',
  },
  badge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  timelineDetail: {
    ...typography.caption,
  },
  checkList: {
    gap: spacing.xs,
  },
  checkRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  checkBox: {
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 1.5,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  checkMark: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  checkText: {
    ...typography.caption,
    flex: 1,
  },
  lineArea: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 6,
    paddingTop: spacing.xs,
  },
  lineCol: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
  },
  lineTrack: {
    alignItems: 'center',
    height: LINE_HEIGHT,
    justifyContent: 'flex-end',
    position: 'relative',
    width: '100%',
  },
  lineAreaBar: {
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    maxWidth: 20,
    width: '62%',
  },
  lineDot: {
    borderRadius: 5,
    borderWidth: 1.5,
    height: 9,
    position: 'absolute',
    width: 9,
  },
  kvList: {
    gap: 2,
  },
  kvRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 6,
  },
  kvLabel: {
    ...typography.caption,
    flexShrink: 1,
  },
  kvRight: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  kvValue: {
    ...typography.caption,
    fontWeight: '600',
  },
});
