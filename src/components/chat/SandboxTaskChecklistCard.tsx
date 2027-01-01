import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { SubagentTraceItem, ToolCallTrace } from '@/types/tools';

const MAX_PREVIEW_CHARS = 8_000;
const TRUNCATION_PREFIX = '… (前置输出已截断)\n';
const MONO_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

export interface SandboxTaskChecklistCardProps {
  traces: readonly ToolCallTrace[];
  onStop?: () => void;
  workspaceName?: string;
  onOpenSource?: (url: string) => void;
  defaultExpanded?: boolean;
  /** 宿主消息流是否已结束/停止；为 true 时立即冻结未完成步骤并切为「已停止」终态。 */
  isTerminated?: boolean;
}

export function formatElapsedTimer(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatStepDuration(
  trace: Pick<ToolCallTrace, 'status' | 'startedAt' | 'durationMs'>,
  now: number,
): string {
  if (trace.status === 'pending') {
    return '待执行';
  }
  if (trace.status === 'running') {
    const elapsedSec = Math.max(0, (now - trace.startedAt) / 1000);
    return `${elapsedSec.toFixed(1)}s`;
  }
  const ms = Math.max(0, trace.durationMs ?? 0);
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  return `${ms}ms`;
}

export function truncatePreviewOutput(raw: string): string {
  if (raw.length <= MAX_PREVIEW_CHARS) {
    return raw;
  }
  return `${TRUNCATION_PREFIX}${raw.slice(raw.length - MAX_PREVIEW_CHARS)}`;
}

function isFailureStatus(status: ToolCallTrace['status']): boolean {
  return status === 'error' || status === 'timeout' || status === 'aborted';
}

function computeSumDurationMs(traces: readonly ToolCallTrace[]): number {
  return traces.reduce((sum, trace) => sum + Math.max(0, trace.durationMs ?? 0), 0);
}

function computeEarliestStartedAt(traces: readonly ToolCallTrace[]): number | null {
  let min: number | null = null;
  for (const trace of traces) {
    if (typeof trace.startedAt === 'number' && Number.isFinite(trace.startedAt)) {
      if (min === null || trace.startedAt < min) {
        min = trace.startedAt;
      }
    }
  }
  return min;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function SandboxTaskChecklistCard({
  traces,
  onStop,
  workspaceName,
  onOpenSource,
  defaultExpanded = false,
  isTerminated = false,
}: SandboxTaskChecklistCardProps) {
  const theme = useColorTheme();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [expandedSteps, setExpandedSteps] = useState<ReadonlySet<string>>(new Set());

  const effectiveTraces = useMemo<readonly ToolCallTrace[]>(() => {
    if (!isTerminated) {
      return traces;
    }
    return traces.map((trace) => {
      const nextSubagents = trace.subagents?.map((sub) =>
        sub.status === 'pending' || sub.status === 'running'
          ? {
              ...sub,
              status: 'aborted' as const,
              errorMessage: sub.errorMessage ?? '已停止',
            }
          : sub,
      );
      const isTraceUnfinished =
        trace.status === 'pending' || trace.status === 'running';
      if (!isTraceUnfinished && nextSubagents === undefined) {
        return trace;
      }
      return {
        ...trace,
        ...(isTraceUnfinished
          ? {
              status: 'aborted' as const,
              errorMessage: trace.errorMessage ?? '已停止',
            }
          : {}),
        ...(nextSubagents === undefined ? {} : { subagents: nextSubagents }),
      };
    });
  }, [isTerminated, traces]);

  const subagentItems = useMemo<readonly SubagentTraceItem[]>(
    () => effectiveTraces.flatMap((trace) => trace.subagents ?? []),
    [effectiveTraces],
  );
  const hasParallelSubagents = subagentItems.length > 0;

  const isRunning =
    !isTerminated &&
    (effectiveTraces.some((trace) => trace.status === 'running' || trace.status === 'pending') ||
      subagentItems.some((item) => item.status === 'running' || item.status === 'pending'));
  const hasErrorOrTimeout =
    effectiveTraces.some((trace) => trace.status === 'error' || trace.status === 'timeout') ||
    subagentItems.some((item) => item.status === 'error' || item.status === 'timeout');
  const hasAborted =
    effectiveTraces.some((trace) => trace.status === 'aborted') ||
    subagentItems.some((item) => item.status === 'aborted');

  const [now, setNow] = useState(() => Date.now());
  const wasRunningRef = useRef(isRunning);
  const [frozenElapsedMs, setFrozenElapsedMs] = useState<number | null>(() =>
    isRunning ? null : computeSumDurationMs(effectiveTraces),
  );

  // 脉冲透明度动画：仅在运行中启动，完成/卸载时立即停止并复位。
  const pulseOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!isRunning) {
      pulseOpacity.stopAnimation();
      pulseOpacity.setValue(1);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseOpacity, {
          toValue: 0.3,
          duration: 650,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      pulseOpacity.setValue(1);
    };
  }, [isRunning, pulseOpacity]);

  // 实时计时器：仅在运行中每秒刷新，结束瞬间定格总耗时。
  useEffect(() => {
    if (isRunning) {
      wasRunningRef.current = true;
      setFrozenElapsedMs(null);
      setNow(Date.now());
      const timer = setInterval(() => {
        setNow(Date.now());
      }, 1000);
      return () => {
        clearInterval(timer);
      };
    }

    const sumMs = computeSumDurationMs(effectiveTraces);
    if (wasRunningRef.current) {
      const earliest = computeEarliestStartedAt(effectiveTraces);
      const wallMs = earliest === null ? 0 : Math.max(0, Date.now() - earliest);
      setFrozenElapsedMs(Math.max(sumMs, wallMs));
      wasRunningRef.current = false;
      // 并行全部结束后自动折叠单路详情，保持界面克制整洁。
      setExpandedSteps((previous) => {
        let changed = false;
        const next = new Set<string>();
        for (const key of previous) {
          if (key.startsWith('sub:')) {
            changed = true;
          } else {
            next.add(key);
          }
        }
        return changed ? next : previous;
      });
    } else {
      setFrozenElapsedMs(sumMs);
    }
    return undefined;
  }, [effectiveTraces, isRunning]);

  const summary = useMemo(() => {
    if (hasParallelSubagents) {
      const total = subagentItems.length;
      const succeededCount = subagentItems.filter(
        (item) => item.status === 'success',
      ).length;
      if (isRunning) {
        return `并行中 · ${succeededCount}/${total}`;
      }
      if (subagentItems.some((item) => item.status === 'aborted')) {
        return `已停止 · ${succeededCount}/${total} 路`;
      }
      if (subagentItems.some((item) => item.status === 'error' || item.status === 'timeout')) {
        return `部分失败 · ${succeededCount}/${total} 路`;
      }
      return `并行完成 · ${succeededCount}/${total} 路`;
    }

    const total = effectiveTraces.length;
    const completedCount = effectiveTraces.filter(
      (trace) => trace.status !== 'pending' && trace.status !== 'running',
    ).length;

    if (isRunning) {
      const runningIdx = effectiveTraces.findIndex((trace) => trace.status === 'running');
      const pendingIdx = effectiveTraces.findIndex((trace) => trace.status === 'pending');
      const activeIdx = runningIdx >= 0 ? runningIdx : pendingIdx;
      const activeTrace = activeIdx >= 0 ? effectiveTraces[activeIdx] : undefined;
      const stepNumber = activeIdx >= 0 ? activeIdx + 1 : Math.min(completedCount + 1, total);
      return activeTrace
        ? `执行中 · ${stepNumber}/${total} · ${activeTrace.label}`
        : `执行中 · ${stepNumber}/${total}`;
    }

    if (hasErrorOrTimeout) {
      return `执行失败 · ${completedCount}/${total} 步`;
    }
    if (hasAborted) {
      return `已停止 · ${completedCount}/${total} 步`;
    }
    return `已完成 · ${total} 步`;
  }, [effectiveTraces, hasAborted, hasErrorOrTimeout, hasParallelSubagents, isRunning, subagentItems]);

  if (effectiveTraces.length === 0) {
    return null;
  }

  const earliestStartedAt = computeEarliestStartedAt(effectiveTraces);
  const elapsedMs = isRunning
    ? earliestStartedAt === null
      ? computeSumDurationMs(effectiveTraces)
      : Math.max(0, now - earliestStartedAt)
    : (frozenElapsedMs ?? computeSumDurationMs(effectiveTraces));
  const timerText = formatElapsedTimer(elapsedMs);

  const capsuleDotColor = isRunning
    ? theme.colors.text
    : hasErrorOrTimeout || hasAborted
      ? theme.colors.danger
      : theme.colors.text;

  const toggleStep = (id: string) => {
    setExpandedSteps((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const openSource = (url: string) => {
    if (onOpenSource !== undefined) {
      onOpenSource(url);
      return;
    }
    void Linking.openURL(url).catch(() => undefined);
  };

  return (
    <View style={styles.container} testID="sandbox-task-checklist">
      <View
        style={[
          styles.capsuleRow,
          {
            backgroundColor: theme.colors.controlBg,
            borderColor:
              !isRunning && (hasErrorOrTimeout || hasAborted)
                ? theme.colors.danger
                : theme.colors.cardBorder,
          },
        ]}
        testID="sandbox-capsule-row"
      >
        <Pressable
          accessibilityLabel={`${summary}，耗时 ${timerText}`}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((previous) => !previous)}
          style={({ pressed }) => [styles.capsuleToggle, pressed && styles.pressed]}
          testID="sandbox-capsule-toggle"
        >
          <Animated.View
            style={[
              styles.statusDot,
              {
                backgroundColor: capsuleDotColor,
                opacity: isRunning ? pulseOpacity : 1,
              },
            ]}
            testID="sandbox-capsule-dot"
          />
          <Text
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            style={[
              styles.capsuleStatusText,
              {
                color:
                  !isRunning && (hasErrorOrTimeout || hasAborted)
                    ? theme.colors.danger
                    : theme.colors.text,
              },
            ]}
            testID="sandbox-capsule-status"
          >
            {summary}
          </Text>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[styles.capsuleTimer, { color: theme.colors.textSecondary }]}
            testID="sandbox-capsule-timer"
          >
            {timerText}
          </Text>
          <View style={styles.chevronWrap}>
            <View
              style={[
                styles.chevron,
                { borderColor: theme.colors.textTertiary },
                expanded ? styles.chevronExpanded : styles.chevronCollapsed,
              ]}
            />
          </View>
        </Pressable>

        {isRunning && onStop !== undefined && !(hasParallelSubagents && expanded) ? (
          <Pressable
            accessibilityLabel="停止执行"
            accessibilityRole="button"
            onPress={onStop}
            style={({ pressed }) => [
              styles.stopButton,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
              pressed && styles.pressed,
            ]}
            testID="sandbox-capsule-stop"
          >
            <View style={[styles.stopSquare, { backgroundColor: theme.colors.danger }]} />
            <Text
              maxFontSizeMultiplier={1.2}
              style={[styles.stopText, { color: theme.colors.danger }]}
            >
              停止
            </Text>
          </Pressable>
        ) : null}
      </View>

      {expanded ? (
        <View style={styles.expandedStack} testID="sandbox-checklist-card">
          {hasParallelSubagents ? (() => {
            const total = subagentItems.length;
            const succeededCount = subagentItems.filter(
              (item) => item.status === 'success',
            ).length;
            const parallelAnyAborted = subagentItems.some((item) => item.status === 'aborted');
            const parallelAnyError = subagentItems.some(
              (item) => item.status === 'error' || item.status === 'timeout',
            );
            const step2Status: ToolCallTrace['status'] = isRunning
              ? 'running'
              : parallelAnyAborted
                ? 'aborted'
                : parallelAnyError
                  ? 'error'
                  : 'success';
            const step3Status: ToolCallTrace['status'] = isRunning
              ? 'pending'
              : parallelAnyAborted
                ? 'aborted'
                : 'success';
            const headerStateLabel = isRunning
              ? '执行中'
              : parallelAnyAborted
                ? '已停止'
                : parallelAnyError
                  ? '部分失败'
                  : '已完成';

            return (
              <>
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: theme.colors.bgElevated,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                  testID="sandbox-parallel-workflow-card"
                >
                  {workspaceName && workspaceName.trim().length > 0 ? (
                    <View
                      style={[
                        styles.workspaceHeader,
                        { borderBottomColor: theme.colors.separator },
                      ]}
                    >
                      <Text
                        maxFontSizeMultiplier={1.2}
                        numberOfLines={1}
                        style={[styles.workspaceLabel, { color: theme.colors.textTertiary }]}
                      >
                        工作区 · {workspaceName.trim()}
                      </Text>
                    </View>
                  ) : null}

                  {[
                    {
                      id: 'wf-1',
                      label: '主 Agent 拆解任务并分配独立工作区',
                      status: 'success' as ToolCallTrace['status'],
                    },
                    {
                      id: 'wf-2',
                      label: `并行调度 ${total} 个轻量路由子 Agent（禁嵌套派生）`,
                      status: step2Status,
                    },
                    {
                      id: 'wf-3',
                      label: `主 Agent 汇总 ${total} 路结果并生成结论`,
                      status: step3Status,
                    },
                  ].map((wf, wfIdx, arr) => (
                    <View
                      key={wf.id}
                      style={[
                        styles.workflowRow,
                        wfIdx < arr.length - 1 && {
                          borderBottomColor: theme.colors.separator,
                          borderBottomWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <StepStatusMark
                        status={wf.status}
                        testID={`sandbox-workflow-status-${wfIdx + 1}`}
                      />
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={[
                          styles.workflowText,
                          {
                            color:
                              wf.status === 'pending'
                                ? theme.colors.textSecondary
                                : isFailureStatus(wf.status)
                                  ? theme.colors.danger
                                  : theme.colors.text,
                          },
                        ]}
                      >
                        {wf.label}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={styles.parallelHeader} testID="sandbox-parallel-header">
                  <Text
                    maxFontSizeMultiplier={1.2}
                    numberOfLines={1}
                    style={[styles.parallelHeaderTitle, { color: theme.colors.textSecondary }]}
                    testID="sandbox-parallel-header-title"
                  >
                    {`并行子智能体 · ${succeededCount}/${total} 路${headerStateLabel}`}
                  </Text>
                  {isRunning && onStop !== undefined ? (
                    <Pressable
                      accessibilityLabel="全部停止"
                      accessibilityRole="button"
                      onPress={onStop}
                      style={({ pressed }) => [
                        styles.stopAllPill,
                        {
                          backgroundColor: theme.colors.card,
                          borderColor: theme.colors.cardBorder,
                        },
                        pressed && styles.pressed,
                      ]}
                      testID="sandbox-parallel-stop-all"
                    >
                      <View style={[styles.stopSquare, { backgroundColor: theme.colors.text }]} />
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={[styles.stopAllText, { color: theme.colors.text }]}
                      >
                        全部停止
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.subagentCardList}>
                  {subagentItems.map((item) => {
                    const subKey = `sub:${item.id}`;
                    const isSubExpanded = expandedSteps.has(subKey);
                    const isSubFailed = isFailureStatus(item.status);
                    const hasSubOutput =
                      typeof item.outputSummary === 'string' && item.outputSummary.length > 0;

                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.subagentCard,
                          {
                            backgroundColor: theme.colors.bgElevated,
                            borderColor: isSubFailed
                              ? theme.colors.danger
                              : theme.colors.cardBorder,
                          },
                        ]}
                        testID={`sandbox-subagent-card-${item.id}`}
                      >
                        <Pressable
                          accessibilityLabel={`${item.role}，${formatStepDuration(item, now)}`}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isSubExpanded }}
                          onPress={() => toggleStep(subKey)}
                          style={({ pressed }) => [styles.subagentRow, pressed && styles.pressed]}
                          testID={`sandbox-subagent-${item.id}`}
                        >
                          <StepStatusMark
                            status={item.status}
                            testID={`sandbox-subagent-status-${item.id}`}
                          />

                          <View style={styles.subagentMain}>
                            <View style={styles.subagentTitleLine}>
                              <Text
                                maxFontSizeMultiplier={1.2}
                                numberOfLines={1}
                                style={[
                                  styles.subagentRoleText,
                                  {
                                    color: isSubFailed
                                      ? theme.colors.danger
                                      : item.status === 'pending'
                                        ? theme.colors.textSecondary
                                        : theme.colors.text,
                                  },
                                ]}
                              >
                                {item.role}
                              </Text>
                              <View
                                style={[
                                  styles.routePill,
                                  {
                                    backgroundColor: theme.colors.controlBg,
                                    borderColor: theme.colors.cardBorder,
                                  },
                                ]}
                                testID={`sandbox-subagent-route-tag-${item.id}`}
                              >
                                <Text
                                  maxFontSizeMultiplier={1.1}
                                  style={[
                                    styles.routePillText,
                                    { color: theme.colors.textSecondary },
                                  ]}
                                >
                                  轻量路由
                                </Text>
                              </View>
                            </View>

                            {isSubFailed && item.errorMessage ? (
                              <Text
                                maxFontSizeMultiplier={1.2}
                                numberOfLines={2}
                                style={[styles.stepError, { color: theme.colors.danger }]}
                                testID={`sandbox-subagent-error-${item.id}`}
                              >
                                {item.errorMessage}
                              </Text>
                            ) : null}
                          </View>

                          <View style={styles.subagentRight}>
                            <Text
                              maxFontSizeMultiplier={1.2}
                              style={[
                                styles.stepDuration,
                                {
                                  color: isSubFailed
                                    ? theme.colors.danger
                                    : theme.colors.textTertiary,
                                },
                              ]}
                              testID={`sandbox-subagent-duration-${item.id}`}
                            >
                              {formatStepDuration(item, now)}
                            </Text>
                            <View style={styles.stepChevronWrap}>
                              <View
                                style={[
                                  styles.chevronSmall,
                                  { borderColor: theme.colors.textTertiary },
                                  isSubExpanded ? styles.chevronDown : styles.chevronRight,
                                ]}
                              />
                            </View>
                          </View>
                        </Pressable>

                        {isSubExpanded ? (
                          <View
                            style={[
                              styles.subagentDetail,
                              { borderTopColor: theme.colors.separator },
                            ]}
                            testID={`sandbox-subagent-detail-${item.id}`}
                          >
                            <Text
                              maxFontSizeMultiplier={1.2}
                              style={[
                                styles.subagentModelLine,
                                { color: theme.colors.textSecondary },
                              ]}
                              testID={`sandbox-subagent-model-${item.id}`}
                            >
                              {`模型 · ${item.modelId}`}
                            </Text>
                            <Text
                              maxFontSizeMultiplier={1.2}
                              style={[
                                styles.stepArgs,
                                { color: theme.colors.textSecondary },
                              ]}
                            >
                              {item.task}
                            </Text>
                            {hasSubOutput ? (
                              <View
                                style={[
                                  styles.subagentOutputBox,
                                  {
                                    backgroundColor: theme.colors.codeBg,
                                    borderColor: theme.colors.cardBorder,
                                  },
                                ]}
                                testID={`sandbox-subagent-output-${item.id}`}
                              >
                                <ScrollView
                                  nestedScrollEnabled
                                  showsVerticalScrollIndicator
                                  style={styles.outputScroll}
                                >
                                  <Text
                                    selectable
                                    style={[styles.outputText, { color: theme.colors.text }]}
                                    testID={`sandbox-subagent-output-text-${item.id}`}
                                  >
                                    {truncatePreviewOutput(item.outputSummary ?? '')}
                                  </Text>
                                </ScrollView>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </>
            );
          })() : null}

          {effectiveTraces.some((trace) => (trace.subagents?.length ?? 0) === 0) ? (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.bgElevated,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              {!hasParallelSubagents && workspaceName && workspaceName.trim().length > 0 ? (
                <View
                  style={[
                    styles.workspaceHeader,
                    { borderBottomColor: theme.colors.separator },
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.2}
                    numberOfLines={1}
                    style={[styles.workspaceLabel, { color: theme.colors.textTertiary }]}
                  >
                    工作区 · {workspaceName.trim()}
                  </Text>
                </View>
              ) : null}

              {effectiveTraces
                .filter((trace) => (trace.subagents?.length ?? 0) === 0)
                .map((trace, index, filteredTraces) => {
                  const isStepExpanded = expandedSteps.has(trace.id);
                  const isFailed = isFailureStatus(trace.status);
                  const hasOutput =
                    typeof trace.outputPreview === 'string' && trace.outputPreview.length > 0;
                  const hasSources = trace.sources.length > 0;
                  const canToggleDetail = hasOutput || hasSources;
                  const isLast = index === filteredTraces.length - 1;

            return (
              <View
                key={trace.id}
                style={[
                  styles.stepItem,
                  !isLast && {
                    borderBottomColor: theme.colors.separator,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <Pressable
                  accessibilityLabel={`${trace.label}，${formatStepDuration(trace, now)}`}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isStepExpanded }}
                  onPress={() => toggleStep(trace.id)}
                  style={({ pressed }) => [styles.stepRow, pressed && styles.pressed]}
                  testID={`sandbox-step-${trace.id}`}
                >
                  <StepStatusMark status={trace.status} testID={`sandbox-step-status-${trace.id}`} />

                  <View style={styles.stepContent}>
                    <View style={styles.stepTitleRow}>
                      <Text
                        maxFontSizeMultiplier={1.2}
                        numberOfLines={1}
                        style={[
                          styles.stepTitle,
                          {
                            color: isFailed
                              ? theme.colors.danger
                              : trace.status === 'pending'
                                ? theme.colors.textSecondary
                                : theme.colors.text,
                          },
                        ]}
                      >
                        {trace.label}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={[
                          styles.stepDuration,
                          {
                            color: isFailed
                              ? theme.colors.danger
                              : theme.colors.textTertiary,
                          },
                        ]}
                        testID={`sandbox-step-duration-${trace.id}`}
                      >
                        {formatStepDuration(trace, now)}
                      </Text>
                    </View>

                    {trace.argsSummary.length > 0 ? (
                      <Text
                        maxFontSizeMultiplier={1.2}
                        numberOfLines={1}
                        style={[
                          styles.stepArgs,
                          { color: theme.colors.textSecondary },
                        ]}
                      >
                        {trace.argsSummary}
                      </Text>
                    ) : null}

                    {isFailed && trace.errorMessage ? (
                      <Text
                        maxFontSizeMultiplier={1.2}
                        numberOfLines={2}
                        style={[styles.stepError, { color: theme.colors.danger }]}
                        testID={`sandbox-step-error-${trace.id}`}
                      >
                        {trace.errorMessage}
                      </Text>
                    ) : null}
                  </View>

                  {canToggleDetail ? (
                    <View style={styles.stepChevronWrap}>
                      <View
                        style={[
                          styles.chevronSmall,
                          { borderColor: theme.colors.textTertiary },
                          isStepExpanded ? styles.chevronExpanded : styles.chevronCollapsed,
                        ]}
                      />
                    </View>
                  ) : null}
                </Pressable>

                {isStepExpanded && hasOutput ? (
                  <View
                    style={[
                      styles.outputContainer,
                      {
                        backgroundColor: theme.colors.codeBg,
                        borderColor: theme.colors.cardBorder,
                      },
                    ]}
                    testID={`sandbox-step-output-${trace.id}`}
                  >
                    <ScrollView
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                      style={styles.outputScroll}
                    >
                      <Text
                        selectable
                        style={[styles.outputText, { color: theme.colors.text }]}
                        testID={`sandbox-step-output-text-${trace.id}`}
                      >
                        {truncatePreviewOutput(trace.outputPreview ?? '')}
                      </Text>
                    </ScrollView>
                  </View>
                ) : null}

                {isStepExpanded && hasSources ? (
                  <View style={styles.sourcesList}>
                    {trace.sources.map((source, sourceIndex) => (
                      <Pressable
                        accessibilityLabel={`打开来源：${source.title}`}
                        accessibilityRole="link"
                        key={`${source.url}-${sourceIndex}`}
                        onPress={() => openSource(source.url)}
                        style={({ pressed }) => [styles.sourceRow, pressed && styles.pressed]}
                        testID={`sandbox-step-source-${trace.id}-${sourceIndex}`}
                      >
                        <Text
                          numberOfLines={1}
                          style={[styles.sourceTitle, { color: theme.colors.text }]}
                        >
                          {source.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.sourceHost, { color: theme.colors.textTertiary }]}
                        >
                          {hostnameOf(source.url)}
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
        </View>
      ) : null}
    </View>
  );
}

function StepStatusMark({
  status,
  testID,
}: {
  status: ToolCallTrace['status'];
  testID: string;
}) {
  const theme = useColorTheme();

  if (status === 'pending') {
    return (
      <View
        accessibilityLabel="待执行"
        style={[
          styles.markCircle,
          { borderColor: theme.colors.textTertiary },
        ]}
        testID={testID}
      />
    );
  }

  if (status === 'running') {
    return (
      <View
        accessibilityLabel="进行中"
        style={[
          styles.markCircle,
          { borderColor: theme.colors.text },
        ]}
        testID={testID}
      >
        <View
          style={[
            styles.markInnerDot,
            { backgroundColor: theme.colors.text },
          ]}
        />
      </View>
    );
  }

  if (status === 'success') {
    return (
      <View
        accessibilityLabel="已完成"
        style={[
          styles.markCircleFilled,
          { backgroundColor: theme.colors.text },
        ]}
        testID={testID}
      >
        <View
          style={[
            styles.markCheck,
            { borderColor: theme.colors.primaryFillText },
          ]}
        />
      </View>
    );
  }

  return (
    <View
      accessibilityLabel={status === 'aborted' ? '已停止' : '失败'}
      style={[
        styles.markCircle,
        { borderColor: theme.colors.danger },
      ]}
      testID={testID}
    >
      <View
        style={[
          styles.markCrossA,
          { backgroundColor: theme.colors.danger },
        ]}
      />
      <View
        style={[
          styles.markCrossB,
          { backgroundColor: theme.colors.danger },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
    marginBottom: spacing.xs,
    maxWidth: '94%',
    width: '100%',
  },
  capsuleRow: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.large,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    maxWidth: '100%',
    minHeight: 32,
    paddingRight: spacing.xs,
  },
  capsuleToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  statusDot: {
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  capsuleStatusText: {
    ...typography.footnote,
    flexShrink: 1,
    fontWeight: '600',
  },
  capsuleTimer: {
    ...typography.caption,
    fontFamily: MONO_FONT,
    fontVariant: ['tabular-nums'],
  },
  chevronWrap: {
    alignItems: 'center',
    height: 12,
    justifyContent: 'center',
    width: 12,
  },
  chevron: {
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    height: 6,
    width: 6,
  },
  chevronSmall: {
    borderBottomWidth: 1.25,
    borderRightWidth: 1.25,
    height: 5,
    width: 5,
  },
  chevronCollapsed: {
    marginTop: -2,
    transform: [{ rotate: '45deg' }],
  },
  chevronExpanded: {
    marginTop: 2,
    transform: [{ rotate: '225deg' }],
  },
  stopButton: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  stopSquare: {
    borderRadius: 1,
    height: 6,
    width: 6,
  },
  stopText: {
    ...typography.caption,
    fontWeight: '600',
  },
  card: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    width: '100%',
  },
  workspaceHeader: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  workspaceLabel: {
    ...typography.caption,
    fontFamily: MONO_FONT,
  },
  stepItem: {
    paddingVertical: 2,
  },
  expandedStack: {
    gap: spacing.sm,
    width: '100%',
  },
  workflowRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm - 1,
  },
  workflowText: {
    ...typography.footnote,
    flex: 1,
  },
  parallelHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  parallelHeaderTitle: {
    ...typography.caption,
    flex: 1,
    fontWeight: '600',
  },
  stopAllPill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
  },
  stopAllText: {
    ...typography.caption,
    fontWeight: '600',
  },
  subagentCardList: {
    gap: spacing.xs + 2,
    width: '100%',
  },
  subagentCard: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    width: '100%',
  },
  subagentRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 1,
  },
  subagentMain: {
    flex: 1,
    gap: 2,
  },
  subagentTitleLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  subagentRoleText: {
    ...typography.footnote,
    flexShrink: 1,
    fontWeight: '600',
  },
  routePill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  routePillText: {
    fontSize: 10,
    fontWeight: '500',
    lineHeight: 13,
  },
  subagentRight: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  chevronRight: {
    marginLeft: -2,
    transform: [{ rotate: '-45deg' }],
  },
  chevronDown: {
    marginTop: -2,
    transform: [{ rotate: '45deg' }],
  },
  subagentDetail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  subagentModelLine: {
    ...typography.caption,
    fontFamily: MONO_FONT,
  },
  subagentOutputBox: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
    overflow: 'hidden',
  },
  stepRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  markCircle: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1.5,
    height: 14,
    justifyContent: 'center',
    marginTop: 2,
    width: 14,
  },
  markCircleFilled: {
    alignItems: 'center',
    borderRadius: 7,
    height: 14,
    justifyContent: 'center',
    marginTop: 2,
    width: 14,
  },
  markInnerDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  markCheck: {
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    height: 7,
    marginTop: -2,
    transform: [{ rotate: '40deg' }],
    width: 4,
  },
  markCrossA: {
    height: 1.5,
    position: 'absolute',
    transform: [{ rotate: '45deg' }],
    width: 7,
  },
  markCrossB: {
    height: 1.5,
    position: 'absolute',
    transform: [{ rotate: '-45deg' }],
    width: 7,
  },
  stepContent: {
    flex: 1,
    gap: 2,
  },
  stepTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  stepTitle: {
    ...typography.footnote,
    flex: 1,
    fontWeight: '600',
  },
  stepDuration: {
    ...typography.caption,
    fontFamily: MONO_FONT,
    fontVariant: ['tabular-nums'],
  },
  stepArgs: {
    ...typography.caption,
    fontFamily: MONO_FONT,
  },
  stepError: {
    ...typography.caption,
    marginTop: 2,
  },
  stepChevronWrap: {
    alignItems: 'center',
    height: 16,
    justifyContent: 'center',
    marginTop: 1,
    width: 12,
  },
  outputContainer: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.sm,
    marginHorizontal: spacing.md,
    overflow: 'hidden',
  },
  outputScroll: {
    maxHeight: 160,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
  },
  outputText: {
    ...typography.caption,
    fontFamily: MONO_FONT,
    lineHeight: 16,
  },
  sourcesList: {
    gap: 2,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  sourceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 3,
  },
  sourceTitle: {
    ...typography.caption,
    flex: 1,
    textDecorationLine: 'underline',
  },
  sourceHost: {
    ...typography.caption,
  },
  pressed: {
    opacity: 0.65,
  },
});
