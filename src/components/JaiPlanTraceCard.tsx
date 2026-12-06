import { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { FadeSlideIn, ScalePressable } from '@/components/ui';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JaiExecutionTrace, JaiPlanStep } from '@/services/jai/types';

/**
 * JAI-01：极简可折叠执行轨迹与 L2/L3 审批卡片。
 *
 * - 平时默认折叠为一行摘要（如「已完成 3 步：搜索记忆 · 查成本 · 生成结论」），点击展开；
 * - 遇到 L2/L3 受控工具时直接展示审批卡片（工具名、参数摘要、风险等级 + 「拒绝 / 批准执行」）。
 */

export interface JaiPlanTraceCardProps {
  trace: JaiExecutionTrace;
  onApprove?: (requestId: string) => void;
  onReject?: (requestId: string) => void;
}

function stepStatusLabel(step: JaiPlanStep): string {
  switch (step.status) {
    case 'pending':
      return '待执行';
    case 'running':
      return '执行中';
    case 'awaiting_approval':
      return '待审批';
    case 'approved':
      return '已批准';
    case 'rejected':
      return '已拒绝';
    case 'succeeded':
      return '已完成';
    case 'failed':
      return '失败';
    case 'skipped':
      return '已跳过';
    case 'aborted':
      return '已取消';
  }
}

function formatDuration(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined) {
    return null;
  }
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.max(0, ms)}ms`;
}

export function JaiPlanTraceCard({
  trace,
  onApprove,
  onReject,
}: JaiPlanTraceCardProps) {
  const theme = useColorTheme();
  const [expanded, setExpanded] = useState(false);

  if (trace.intent === 'direct_chat' && trace.steps.length === 0 && trace.pendingApproval === null) {
    return null;
  }

  const isRunning = trace.steps.some((step) => step.status === 'running');
  const hasError = trace.steps.some(
    (step) => step.status === 'failed' || step.status === 'rejected',
  );
  const approval = trace.pendingApproval;
  const totalDur = formatDuration(trace.totalDurationMs);

  return (
    <FadeSlideIn duration={180} offset={6} style={styles.container}>
      <View testID="jai-plan-trace-card">
        <ScalePressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((prev) => !prev)}
          style={[
            styles.summaryRow,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="jai-trace-toggle"
        >
        {isRunning ? (
          <ActivityIndicator color={theme.colors.accent} size="small" />
        ) : (
          <View
            style={[
              styles.dot,
              {
                backgroundColor: hasError
                  ? theme.colors.danger
                  : theme.colors.accent,
              },
            ]}
          />
        )}
        <Text
          numberOfLines={1}
          style={[styles.summaryText, { color: theme.colors.text }]}
        >
          {trace.summary}
        </Text>
        {totalDur !== null && !isRunning ? (
          <Text style={[styles.durationText, { color: theme.colors.textTertiary }]}>
            {totalDur}
          </Text>
        ) : null}
        <Text style={[styles.chevron, { color: theme.colors.textSecondary }]}>
          {expanded ? '收起' : '详情'}
        </Text>
      </ScalePressable>

      {expanded && trace.steps.length > 0 ? (
        <View
          style={[
            styles.stepList,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="jai-trace-steps"
        >
          {trace.steps.map((step) => {
            const stepDur = formatDuration(step.durationMs);
            return (
              <View key={step.id} style={styles.stepItem}>
                <View style={styles.stepHeader}>
                  <Text
                    numberOfLines={1}
                    style={[styles.stepTitle, { color: theme.colors.text }]}
                  >
                    {step.autoWebSearch ? '🌐 已自主联网检索 · ' : ''}
                    {step.title}
                  </Text>
                  <Text
                    style={[
                      styles.stepStatus,
                      {
                        color:
                          step.status === 'failed' || step.status === 'rejected'
                            ? theme.colors.danger
                            : theme.colors.textSecondary,
                      },
                    ]}
                  >
                    {stepStatusLabel(step)}
                    {step.retries > 0 ? ` · 重试${step.retries}次` : ''}
                    {stepDur !== null ? ` · ${stepDur}` : ''}
                  </Text>
                </View>
                {step.error ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.stepDetail, { color: theme.colors.danger }]}
                  >
                    {step.error}
                  </Text>
                ) : step.summary ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.stepDetail, { color: theme.colors.textSecondary }]}
                  >
                    {step.summary}
                  </Text>
                ) : null}
                {step.sources !== undefined && step.sources.length > 0 ? (
                  <View style={styles.sourcesWrap} testID="jai-step-sources">
                    {step.sources.slice(0, 4).map((src, idx) => (
                      <Pressable
                        key={`${step.id}-src-${idx}`}
                        onPress={() => void Linking.openURL(src.url).catch(() => undefined)}
                      >
                        <Text
                          numberOfLines={1}
                          style={[styles.sourceLink, { color: theme.colors.accent }]}
                        >
                          ↗ {src.title || src.url}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {approval !== null ? (
        <View
          style={[
            styles.approvalCard,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.accent,
            },
          ]}
          testID="jai-approval-card"
        >
          <View style={styles.approvalHeader}>
            <Text style={[styles.approvalTitle, { color: theme.colors.text }]}>
              {approval.toolLabel}
            </Text>
            <View
              style={[
                styles.riskBadge,
                { backgroundColor: theme.colors.bgSecondary },
              ]}
            >
              <Text style={[styles.riskBadgeText, { color: theme.colors.danger }]}>
                {approval.riskLevel} 受控操作
              </Text>
            </View>
          </View>
          <Text style={[styles.approvalReason, { color: theme.colors.textSecondary }]}>
            {approval.reason}
          </Text>
          <Text
            numberOfLines={3}
            style={[styles.approvalArgs, { color: theme.colors.textTertiary }]}
          >
            参数：{approval.argsSummary}
          </Text>
          <View style={styles.approvalActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onReject?.(approval.requestId)}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="jai-approval-reject"
            >
              <Text style={[styles.actionBtnText, { color: theme.colors.text }]}>
                拒绝
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => onApprove?.(approval.requestId)}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.primaryFill,
                  borderColor: theme.colors.primaryFill,
                },
              ]}
              testID="jai-approval-approve"
            >
              <Text style={[styles.actionBtnText, { color: theme.colors.primaryFillText }]}>
                批准执行
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      </View>
    </FadeSlideIn>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.xs,
    maxWidth: '94%',
    width: '100%',
    gap: spacing.xs,
  },
  summaryRow: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  dot: {
    borderRadius: 4,
    height: 7,
    width: 7,
  },
  summaryText: {
    ...typography.caption,
    flex: 1,
    fontWeight: '500',
  },
  durationText: {
    ...typography.caption,
  },
  chevron: {
    ...typography.caption,
    fontWeight: '600',
  },
  stepList: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs,
    padding: spacing.sm,
  },
  stepItem: {
    gap: 2,
  },
  stepHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  stepTitle: {
    ...typography.caption,
    flex: 1,
    fontWeight: '600',
  },
  stepStatus: {
    ...typography.caption,
  },
  stepDetail: {
    ...typography.caption,
  },
  sourcesWrap: {
    gap: 2,
    marginTop: 2,
  },
  sourceLink: {
    ...typography.caption,
    textDecorationLine: 'underline',
  },
  approvalCard: {
    borderRadius: radii.medium,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.sm,
  },
  approvalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  approvalTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  riskBadge: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  riskBadgeText: {
    ...typography.caption,
    fontWeight: '600',
  },
  approvalReason: {
    ...typography.caption,
  },
  approvalArgs: {
    ...typography.caption,
  },
  approvalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    marginTop: spacing.xs,
  },
  actionBtn: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  actionBtnText: {
    ...typography.caption,
    fontWeight: '600',
  },
});
