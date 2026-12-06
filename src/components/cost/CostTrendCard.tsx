import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Card, SegmentedControl } from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatCompactTokenCount, formatMicroCny } from '@/utils/format';

/**
 * 成本趋势卡片（COST-CCSWITCH-01）。
 *
 * 只吃「已按天对齐、缺失日补 0」的序列，不再自己截断：
 * 7 天 / 30 天由分段控件切换，默认 30 天（由调用方决定）。
 * 视觉沿用 COST-UI-01 的竖柱：88px 轨道 + 品牌色柱 + 日期标签。
 */

export type TrendRange = 1 | 7 | 30 | 'custom';

export type CostTrendPoint = {
  /** 稳定 key（本地日期，YYYY-MM-DD）。 */
  key: string;
  /** 轴标签（MM-DD）。 */
  label: string;
  costMicroCny: number;
  tokens?: number;
};

export type TrendTokenSummary = {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
};

type TrendRangeValue = '1' | '7' | '30' | 'custom';

const RANGE_OPTIONS: readonly SegmentedControlOption<TrendRangeValue>[] = [
  { value: '1', label: '当日' },
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
  { value: 'custom', label: '自定义' },
];

type CostTrendCardProps = {
  points: readonly CostTrendPoint[];
  mode: TrendRange;
  onChangeMode: (mode: TrendRange) => void;
  customStartDate?: string;
  customEndDate?: string;
  onApplyCustomRange?: (startDate: string, endDate: string) => void;
  tokenSummary?: TrendTokenSummary | null;
  title?: string;
  /** 由调用方给出的口径说明，例如「手机端 + 电脑端折算」。 */
  scopeLabel?: string;
  emptyDescription?: string;
  footer?: string;
  testID?: string;
};

const BAR_TRACK_HEIGHT = 88;
const MAX_BAR_COUNT = 10;

export function CostTrendCard({
  points,
  mode,
  onChangeMode,
  customStartDate = '',
  customEndDate = '',
  onApplyCustomRange,
  tokenSummary,
  title = '成本趋势',
  scopeLabel,
  emptyDescription,
  footer,
  testID = 'cost-trend-card',
}: CostTrendCardProps) {
  const theme = useColorTheme();
  const [draftStart, setDraftStart] = useState(customStartDate);
  const [draftEnd, setDraftEnd] = useState(customEndDate);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const maxCost = useMemo(
    () => points.reduce((max, item) => Math.max(max, item.costMicroCny), 0),
    [points],
  );
  const activeDays = useMemo(
    () => points.filter((item) => item.costMicroCny > 0 || (item.tokens ?? 0) > 0).length,
    [points],
  );
  const pointsTotalTokens = useMemo(
    () => points.reduce((sum, item) => sum + (item.tokens ?? 0), 0),
    [points],
  );
  const totalTokens = tokenSummary ? tokenSummary.totalTokens : pointsTotalTokens;
  const rangeText =
    mode === 1
      ? '当日'
      : mode === 'custom'
        ? customStartDate && customEndDate
          ? `${customStartDate} ~ ${customEndDate}`
          : '自定义时间'
        : `近 ${mode} 天`;
  const empty = points.length === 0 || maxCost <= 0;
  const compact = points.length <= MAX_BAR_COUNT;
  const selectedPoint =
    selectedKey === null ? null : (points.find((pt) => pt.key === selectedKey) ?? null);

  const bars = points.map((item) => {
    const ratio = maxCost > 0 ? item.costMicroCny / maxCost : 0;
    const isSelected = selectedKey === item.key;
    return (
      <Pressable
        accessibilityLabel={`${item.key} 成本 ${formatMicroCny(
          item.costMicroCny,
        )}`}
        accessibilityRole="button"
        key={item.key}
        onPress={() => setSelectedKey((prev) => (prev === item.key ? null : item.key))}
        style={[styles.column, compact ? styles.columnFlex : styles.columnFixed]}
        testID={`${testID}-bar-${item.key}`}
      >
        <View style={styles.track}>
          <View
            style={[
              styles.bar,
              {
                backgroundColor: isSelected ? theme.colors.accent : theme.colors.brandStart,
                height: Math.max(4, Math.round(BAR_TRACK_HEIGHT * ratio)),
                opacity: isSelected ? 1 : item.costMicroCny > 0 ? 0.85 : 0.35,
              },
            ]}
          />
        </View>
        {compact ? (
          <Text
            style={[
              styles.axisLabel,
              { color: isSelected ? theme.colors.accent : theme.colors.textTertiary },
            ]}
          >
            {item.label}
          </Text>
        ) : null}
      </Pressable>
    );
  });

  return (
    <Card style={styles.card} testID={testID}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
          <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
            {rangeText} · {activeDays} 天有流水
            {scopeLabel !== undefined ? ` · ${scopeLabel}` : ''}
          </Text>
          <Text style={[styles.tokenMeta, { color: theme.colors.textSecondary }]} testID={`${testID}-tokens`}>
            使用 Token：{formatCompactTokenCount(totalTokens)}
            {tokenSummary && (tokenSummary.inputTokens > 0 || tokenSummary.outputTokens > 0)
              ? `（输入 ${formatCompactTokenCount(tokenSummary.inputTokens)} · 输出 ${formatCompactTokenCount(tokenSummary.outputTokens)}）`
              : ''}
          </Text>
        </View>
      </View>

      <SegmentedControl
        onChange={(value) => {
          if (value === '1') {
            onChangeMode(1);
          } else if (value === '7') {
            onChangeMode(7);
          } else if (value === '30') {
            onChangeMode(30);
          } else {
            onChangeMode('custom');
          }
        }}
        options={RANGE_OPTIONS}
        value={mode === 1 ? '1' : mode === 7 ? '7' : mode === 'custom' ? 'custom' : '30'}
      />

      {mode === 'custom' && onApplyCustomRange !== undefined ? (
        <View style={styles.customRow}>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setDraftStart}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={theme.colors.textTertiary}
            style={[
              styles.dateInput,
              {
                borderColor: theme.colors.separator,
                color: theme.colors.text,
                backgroundColor: theme.colors.controlBg,
              },
            ]}
            value={draftStart}
          />
          <Text style={[styles.axisLabel, { color: theme.colors.textTertiary }]}>~</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setDraftEnd}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={theme.colors.textTertiary}
            style={[
              styles.dateInput,
              {
                borderColor: theme.colors.separator,
                color: theme.colors.text,
                backgroundColor: theme.colors.controlBg,
              },
            ]}
            value={draftEnd}
          />
          <Pressable
            onPress={() => onApplyCustomRange(draftStart.trim(), draftEnd.trim())}
            style={[styles.applyBtn, { backgroundColor: theme.colors.accent }]}
          >
            <Text style={[styles.applyBtnText, { color: theme.colors.userBubbleText }]}>应用</Text>
          </Pressable>
        </View>
      ) : null}

      {empty ? (
        <>
          <Text style={[styles.emptyTitle, { color: theme.colors.textSecondary }]}>
            暂无数据
          </Text>
          {selectedPoint !== null ? (
        <View
          style={[styles.selectedDetail, { backgroundColor: theme.colors.controlBg }]}
          testID={`${testID}-selected-detail`}
        >
          <Text style={[styles.selectedDetailText, { color: theme.colors.text }]}>
            {selectedPoint.key} · {formatMicroCny(selectedPoint.costMicroCny)}
            {selectedPoint.tokens !== undefined
              ? ` · ${formatCompactTokenCount(selectedPoint.tokens)} tok`
              : ''}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
            {emptyDescription ?? `近 ${mode} 天没有按日流水，暂不绘制趋势。`}
          </Text>
        </>
      ) : compact ? (
        <View style={styles.chartRow}>{bars}</View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={styles.scrollRow}
            horizontal
            showsHorizontalScrollIndicator={false}
            testID={`${testID}-scroll`}
          >
            {bars}
          </ScrollView>
          <View style={styles.axisRow}>
            <Text style={[styles.axisLabel, { color: theme.colors.textTertiary }]}>
              {points[0]?.label}
            </Text>
            <Text style={[styles.axisLabel, { color: theme.colors.textTertiary }]}>
              {points[Math.floor(points.length / 2)]?.label}
            </Text>
            <Text style={[styles.axisLabel, { color: theme.colors.textTertiary }]}>
              {points[points.length - 1]?.label}
            </Text>
          </View>
        </>
      )}

      {selectedPoint !== null ? (
        <View
          style={[styles.selectedDetail, { backgroundColor: theme.colors.controlBg }]}
          testID={`${testID}-selected-detail`}
        >
          <Text style={[styles.selectedDetailText, { color: theme.colors.text }]}>
            {selectedPoint.key} · {formatMicroCny(selectedPoint.costMicroCny)}
            {selectedPoint.tokens !== undefined
              ? ` · ${formatCompactTokenCount(selectedPoint.tokens)} tok`
              : ''}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
        {footer ??
          '按本地日期聚合；缺失日期补 0，金额四舍五入展示。'}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  headerText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  title: {
    ...typography.title2,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
  },
  chartRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 120,
  },
  scrollRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 110,
    paddingRight: spacing.xs,
  },
  column: {
    alignItems: 'center',
    gap: spacing.xs,
    minWidth: 0,
  },
  columnFlex: {
    flex: 1,
  },
  columnFixed: {
    width: 18,
  },
  track: {
    alignItems: 'center',
    height: BAR_TRACK_HEIGHT,
    justifyContent: 'flex-end',
    width: '100%',
  },
  bar: {
    borderRadius: radii.small,
    maxWidth: 32,
    width: '62%',
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  axisLabel: {
    ...typography.caption,
  },
  emptyTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  hint: {
    ...typography.footnote,
  },
  tokenMeta: {
    ...typography.footnote,
    fontWeight: '600',
  },
  customRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  dateInput: {
    ...typography.caption,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    minHeight: 34,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  applyBtn: {
    alignItems: 'center',
    borderRadius: radii.small,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: spacing.md,
  },
  applyBtnText: {
    ...typography.caption,
    fontWeight: '600',
  },
  selectedDetail: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  selectedDetailText: {
    ...typography.caption,
    fontWeight: '600',
  },
});
