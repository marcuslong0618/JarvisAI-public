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
}: SandboxTaskChecklistCardProps) {
  const theme = useColorTheme();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [expandedSteps, setExpandedSteps] = useState<ReadonlySet<string>>(new Set());

  const subagentItems = useMemo<readonly SubagentTraceItem[]>(
    () => traces.flatMap((trace) => trace.subagents ?? []),
    [traces],
  );
  const hasParallelSubagents = subagentItems.length > 0;

  const isRunning =
    traces.some((trace) => trace.status === 'running' || trace.status === 'pending') ||
    subagentItems.some((item) => item.status === 'running' || item.status === 'pending');
  const hasErrorOrTimeout =
    traces.some((trace) => trace.status === 'error' || trace.status === 'timeout') ||
    subagentItems.some((item) => item.status === 'error' || item.status === 'timeout');
  const hasAborted =
    traces.some((trace) => trace.status === 'aborted') ||
    subagentItems.some((item) => item.status === 'aborted');

  const [now, setNow] = useState(() => Date.now());
  const wasRunningRef = useRef(isRunning);
  const [frozenElapsedMs, setFrozenElapsedMs] = useState<number | null>(() =>
    isRunning ? null : computeSumDurationMs(traces),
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

    const sumMs = computeSumDurationMs(traces);
    if (wasRunningRef.current) {
      const earliest = computeEarliestStartedAt(traces);
      const wallMs = earliest === null ? 0 : Math.max(0, Date.now() - earliest);
      setFrozenElapsedMs(Math.max(sumMs, wallMs));
      wasRunningRef.current = false;
    } else {
      setFrozenElapsedMs(sumMs);
    }
    return undefined;
  }, [isRunning, traces]);

  const summary = useMemo(() => {
    if (hasParallelSubagents) {
      const total = subagentItems.length;
      const finishedCount = subagentItems.filter(
        (item) => item.status !== 'pending' && item.status !== 'running',
      ).length;
      const succeededCount = subagentItems.filter(
        (item) => item.status === 'success',
      ).length;
      if (isRunning) {
        return `并行中 · ${finishedCount}/${total}`;
      }
      if (subagentItems.some((item) => item.status === 'aborted')) {
        return `已停止 · ${succeededCount}/${total} 路`;
      }
      if (subagentItems.some((item) => item.status === 'error' || item.status === 'timeout')) {
        return `部分失败 · ${succeededCount}/${total} 路`;
      }
      return `并行完成 · ${total} 路`;
    }

    const total = traces.length;
    const completedCount = traces.filter(
      (trace) => trace.status !== 'pending' && trace.status !== 'running',
    ).length;

    if (isRunning) {
      const runningIdx = traces.findIndex((trace) => trace.status === 'running');
      const pendingIdx = traces.findIndex((trace) => trace.status === 'pending');
      const activeIdx = runningIdx >= 0 ? runningIdx : pendingIdx;
      const activeTrace = activeIdx >= 0 ? traces[activeIdx] : undefined;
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
  }, [hasAborted, hasErrorOrTimeout, hasParallelSubagents, isRunning, subagentItems, traces]);

  if (traces.length === 0) {
    return null;
  }

  const earliestStartedAt = computeEarliestStartedAt(traces);
  const elapsedMs = isRunning
    ? earliestStartedAt === null
      ? computeSumDurationMs(traces)
      : Math.max(0, now - earliestStartedAt)
    : (frozenElapsedMs ?? computeSumDurationMs(traces));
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

        {isRunning && onStop !== undefined ? (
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
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-checklist-card"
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

          {traces.map((trace, index) => {
            const traceSubagents = trace.subagents ?? [];
            const isStepExpanded = expandedSteps.has(trace.id);
            const isFailed = isFailureStatus(trace.status);
            const hasOutput =
              typeof trace.outputPreview === 'string' && trace.outputPreview.length > 0;
            const hasSources = trace.sources.length > 0;
            const canToggleDetail = hasOutput || hasSources;
            const isLast = index === traces.length - 1;

            if (traceSubagents.length > 0) {
              return (
                <View
                  key={trace.id}
                  style={[
                    styles.subagentGroup,
                    !isLast && {
                      borderBottomColor: theme.colors.separator,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  {traceSubagents.map((item, subIdx) => {
                    const subKey = `sub:${item.id}`;
                    const isSubExpanded = expandedSteps.has(subKey);
                    const isSubFailed = isFailureStatus(item.status);
                    const hasSubOutput =
                      typeof item.outputSummary === 'string' && item.outputSummary.length > 0;
                    const isLastSub = subIdx === traceSubagents.length - 1;

                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.stepItem,
                          !isLastSub && {
                            borderBottomColor: theme.colors.separator,
                            borderBottomWidth: StyleSheet.hairlineWidth,
                          },
                        ]}
                      >
                        <Pressable
                          accessibilityLabel={`${item.role}，${formatStepDuration(item, now)}`}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isSubExpanded }}
                          onPress={() => toggleStep(subKey)}
                          style={({ pressed }) => [styles.stepRow, pressed && styles.pressed]}
                          testID={`sandbox-subagent-${item.id}`}
                        >
                          <StepStatusMark
                            status={item.status}
                            testID={`sandbox-subagent-status-${item.id}`}
                          />

                          <View style={styles.stepContent}>
                            <View style={styles.stepTitleRow}>
                              <View style={styles.subagentTitleWrap}>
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
                                    styles.modelTag,
                                    {
                                      backgroundColor: theme.colors.controlBg,
                                      borderColor: theme.colors.cardBorder,
                                    },
                                  ]}
                                  testID={`sandbox-subagent-model-${item.id}`}
                                >
                                  <Text
                                    maxFontSizeMultiplier={1.1}
                                    numberOfLines={1}
                                    style={[
                                      styles.modelTagText,
                                      { color: theme.colors.textSecondary },
                                    ]}
                                  >
                                    {item.modelId}
                                  </Text>
                                </View>
                              </View>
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
                            </View>

                            <Text
                              maxFontSizeMultiplier={1.2}
                              numberOfLines={1}
                              style={[
                                styles.stepArgs,
                                { color: theme.colors.textSecondary },
                              ]}
                            >
                              {item.task}
                            </Text>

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

                          {hasSubOutput ? (
                            <View style={styles.stepChevronWrap}>
                              <View
                                style={[
                                  styles.chevronSmall,
                                  { borderColor: theme.colors.textTertiary },
                                  isSubExpanded ? styles.chevronExpanded : styles.chevronCollapsed,
                                ]}
                              />
                            </View>
                          ) : null}
                        </Pressable>

                        {isSubExpanded && hasSubOutput ? (
                          <View
                            style={[
                              styles.outputContainer,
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
                    );
                  })}
                </View>
              );
            }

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
  subagentGroup: {
    width: '100%',
  },
  subagentTitleWrap: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  subagentRoleText: {
    ...typography.footnote,
    flexShrink: 1,
    fontWeight: '600',
  },
  modelTag: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 1,
    maxWidth: 132,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  modelTagText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    lineHeight: 13,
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
