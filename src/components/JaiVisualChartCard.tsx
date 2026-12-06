import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JaiCostBreakdownVisualData } from '@/services/jai/types';
import { formatTokenCount } from '@/utils/format';

/**
 * JAI-01：聊天内结构化可视化图表卡片（纯 React Native View，100% Expo Go 兼容）。
 *
 * 包含：
 * 1. 双端 KPI 概览（手机端 vs 电脑端 CC Switch）
 * 2. 水平对比占比条（双端 Token 占比 + 输入/输出缓存 Token 占比）
 * 3. 近 7 天消费/Token 柱状图（支持点击单柱高亮查看当天明细）
 * 4. 预算进度条（<70% 绿、70-90% 橙、≥90% 红）
 */

export interface JaiVisualChartCardProps {
  data: JaiCostBreakdownVisualData;
}

const BAR_MAX_HEIGHT = 64;

function budgetBarColor(ratio: number): string {
  if (ratio >= 0.9) return '#FF3B30';
  if (ratio >= 0.7) return '#FF9500';
  return '#34C759';
}

export function JaiVisualChartCard({ data }: JaiVisualChartCardProps) {
  const theme = useColorTheme();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const mobileTokens = data.mobile.totalTokens;
  const desktopTokens = data.desktop.connected ? data.desktop.totalTokens : 0;
  const combinedTokens = mobileTokens + desktopTokens;
  const mobileShare = combinedTokens > 0 ? Math.round((mobileTokens / combinedTokens) * 100) : 100;
  const desktopShare = combinedTokens > 0 ? 100 - mobileShare : 0;

  const totalInput = data.mobile.inputTokens + (data.desktop.connected ? data.desktop.inputTokens : 0);
  const totalOutputAndCache =
    data.mobile.outputTokens +
    (data.desktop.connected ? data.desktop.outputTokens + data.desktop.cacheTokens : 0);
  const totalIo = totalInput + totalOutputAndCache;
  const inputShare = totalIo > 0 ? Math.round((totalInput / totalIo) * 100) : 50;
  const outputShare = totalIo > 0 ? 100 - inputShare : 50;

  const trend = data.dailyTrend.slice(-7);
  const maxTrendVal = trend.reduce((max, pt) => Math.max(max, pt.value), 0);
  const activePoint =
    trend.find((pt) => pt.date === selectedDate) ??
    (trend.length > 0 ? trend[trend.length - 1] : null);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.bgElevated,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jai-visual-chart-card"
    >
      <Text style={[styles.title, { color: theme.colors.text }]}>{data.title}</Text>

      {/* 1. 双端 KPI 概览 */}
      <View style={styles.kpiRow}>
        <View
          style={[styles.kpiBox, { backgroundColor: theme.colors.bgSecondary }]}
          testID="jai-kpi-mobile"
        >
          <Text style={[styles.kpiLabel, { color: theme.colors.textSecondary }]}>
            手机端（本地）
          </Text>
          <Text style={[styles.kpiValue, { color: theme.colors.text }]}>
            {data.mobile.costCny}
          </Text>
          <Text style={[styles.kpiSub, { color: theme.colors.textTertiary }]}>
            {formatTokenCount(data.mobile.totalTokens)} tok · {data.mobile.requests} 次
          </Text>
        </View>

        <View
          style={[styles.kpiBox, { backgroundColor: theme.colors.bgSecondary }]}
          testID="jai-kpi-desktop"
        >
          <Text style={[styles.kpiLabel, { color: theme.colors.textSecondary }]}>
            电脑端（CC Switch）
          </Text>
          <Text style={[styles.kpiValue, { color: theme.colors.text }]}>
            {data.desktop.connected ? `$${data.desktop.todayUsd.toFixed(4)}` : '未连接'}
          </Text>
          <Text style={[styles.kpiSub, { color: theme.colors.textTertiary }]}>
            {data.desktop.connected
              ? `${formatTokenCount(data.desktop.totalTokens)} tok · 月 $${data.desktop.monthUsd.toFixed(2)}`
              : '未配对或离线'}
          </Text>
        </View>
      </View>

      {/* 2. 水平对比占比条 */}
      <View style={styles.section}>
        <View style={styles.ratioHeader}>
          <Text style={[styles.ratioLabel, { color: theme.colors.textSecondary }]}>
            双端 Token 占比
          </Text>
          <Text style={[styles.ratioPct, { color: theme.colors.textTertiary }]}>
            手机 {mobileShare}% · 电脑 {desktopShare}%
          </Text>
        </View>
        <View style={[styles.barTrack, { backgroundColor: theme.colors.bgSecondary }]}>
          <View
            style={[
              styles.barFill,
              { width: `${mobileShare}%`, backgroundColor: theme.colors.primaryFill },
            ]}
          />
          {desktopShare > 0 ? (
            <View
              style={[
                styles.barFill,
                { width: `${desktopShare}%`, backgroundColor: theme.colors.textTertiary },
              ]}
            />
          ) : null}
        </View>

        <View style={[styles.ratioHeader, { marginTop: spacing.xs }]}>
          <Text style={[styles.ratioLabel, { color: theme.colors.textSecondary }]}>
            输入 vs 输出/缓存
          </Text>
          <Text style={[styles.ratioPct, { color: theme.colors.textTertiary }]}>
            输入 {inputShare}% · 输出/缓存 {outputShare}%
          </Text>
        </View>
        <View style={[styles.barTrack, { backgroundColor: theme.colors.bgSecondary }]}>
          <View
            style={[
              styles.barFill,
              { width: `${inputShare}%`, backgroundColor: '#34C759' },
            ]}
          />
          <View
            style={[
              styles.barFill,
              { width: `${outputShare}%`, backgroundColor: '#FF9500' },
            ]}
          />
        </View>
      </View>

      {/* 3. 近 7 天消费/Token 柱状图 */}
      {trend.length > 0 ? (
        <View style={styles.section} testID="jai-visual-trend">
          <Text style={[styles.ratioLabel, { color: theme.colors.textSecondary }]}>
            近 {trend.length} 天趋势（点击柱子查看）
          </Text>
          {activePoint !== null && activePoint !== undefined ? (
            <Text
              numberOfLines={1}
              style={[styles.trendDetail, { color: theme.colors.accent }]}
              testID="jai-visual-trend-detail"
            >
              {activePoint.date} · {formatTokenCount(activePoint.tokens)} tok · {activePoint.costLabel}
            </Text>
          ) : null}
          <View style={styles.chartRow}>
            {trend.map((pt) => {
              const ratio = maxTrendVal > 0 ? pt.value / maxTrendVal : 0;
              const isSelected = activePoint?.date === pt.date;
              return (
                <Pressable
                  accessibilityRole="button"
                  key={pt.date}
                  onPress={() => setSelectedDate(pt.date)}
                  style={styles.chartCol}
                  testID={`jai-trend-bar-${pt.date}`}
                >
                  <View style={styles.chartTrack}>
                    <View
                      style={[
                        styles.chartBar,
                        {
                          height: Math.max(4, Math.round(BAR_MAX_HEIGHT * ratio)),
                          backgroundColor: isSelected
                            ? theme.colors.accent
                            : '#5AC8FA',
                          opacity: pt.value > 0 ? 1 : 0.35,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.chartAxis,
                      {
                        color: isSelected
                          ? theme.colors.accent
                          : theme.colors.textTertiary,
                      },
                    ]}
                  >
                    {pt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* 4. 预算进度条 */}
      {data.mobile.budgetRatio !== null ? (
        <View style={styles.section} testID="jai-visual-budget">
          <View style={styles.ratioHeader}>
            <Text style={[styles.ratioLabel, { color: theme.colors.textSecondary }]}>
              开发预算进度
            </Text>
            <Text style={[styles.ratioPct, { color: theme.colors.textTertiary }]}>
              {Math.round(data.mobile.budgetRatio * 100)}%
              {data.mobile.budgetUsedLabel && data.mobile.budgetTotalLabel
                ? ` (${data.mobile.budgetUsedLabel} / ${data.mobile.budgetTotalLabel})`
                : ''}
            </Text>
          </View>
          <View style={[styles.barTrack, { backgroundColor: theme.colors.bgSecondary }]}>
            <View
              style={[
                styles.barFill,
                {
                  width: `${Math.min(100, Math.round(data.mobile.budgetRatio * 100))}%`,
                  backgroundColor: budgetBarColor(data.mobile.budgetRatio),
                },
              ]}
              testID="jai-visual-budget-fill"
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    marginBottom: spacing.xs,
    maxWidth: '94%',
    padding: spacing.md,
    width: '100%',
  },
  title: {
    ...typography.subheadline,
    fontWeight: '700',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  kpiBox: {
    borderRadius: radii.small,
    flex: 1,
    gap: 2,
    padding: spacing.sm,
  },
  kpiLabel: {
    ...typography.caption,
  },
  kpiValue: {
    ...typography.body,
    fontWeight: '700',
  },
  kpiSub: {
    ...typography.caption,
  },
  section: {
    gap: 4,
  },
  ratioHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  ratioLabel: {
    ...typography.caption,
    fontWeight: '600',
  },
  ratioPct: {
    ...typography.caption,
    flexShrink: 1,
    textAlign: 'right',
  },
  trendDetail: {
    ...typography.caption,
    fontWeight: '600',
  },
  barTrack: {
    borderRadius: 4,
    flexDirection: 'row',
    height: 8,
    overflow: 'hidden',
    width: '100%',
  },
  barFill: {
    height: '100%',
  },
  chartRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 6,
    paddingTop: spacing.xs,
  },
  chartCol: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
  },
  chartTrack: {
    alignItems: 'center',
    height: BAR_MAX_HEIGHT,
    justifyContent: 'flex-end',
    width: '100%',
  },
  chartBar: {
    borderRadius: 4,
    maxWidth: 18,
    width: '70%',
  },
  chartAxis: {
    fontSize: 10,
  },
});
