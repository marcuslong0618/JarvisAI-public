import { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { NATIVE_SEARCH_TRACE_NAME, type ToolCallTrace } from '@/types/tools';

/**
 * AGENT-TOOLS-01：助手气泡上方的工具调用状态条。
 *
 * - 运行中：柔和加载态（正在联网搜索「…」/ 正在读取网页…）；
 * - 完成：折叠为一行克制胶囊（已联网搜索 · 5 条来源），点击展开；
 * - 展开后只显示搜索词、耗时与可点击来源，绝不展示原始 JSON。
 */

type ToolCallTraceBarProps = {
  traces: readonly ToolCallTrace[];
  /** 测试 / 宿主可注入打开链接行为；默认调用系统浏览器。 */
  onOpenSource?: (url: string) => void;
};

function runningText(trace: ToolCallTrace): string {
  if (trace.name === 'web_search') {
    return trace.argsSummary.length > 0
      ? `正在联网搜索「${trace.argsSummary}」`
      : '正在联网搜索…';
  }
  if (trace.name === 'web_fetch') {
    return '正在读取网页…';
  }
  if (trace.name === 'run_local_sandbox' || trace.name === 'run_command') {
    return trace.argsSummary.length > 0
      ? `正在本地运行：${trace.argsSummary}`
      : '正在本地运行…';
  }
  return `正在执行 ${trace.label}…`;
}

function finishedText(trace: ToolCallTrace): string {
  if (trace.name === NATIVE_SEARCH_TRACE_NAME) {
    return trace.summary ?? `已启用${trace.label}`;
  }
  if (trace.name === 'run_local_sandbox' || trace.name === 'run_command') {
    if (trace.status === 'timeout') {
      return '本地执行超时';
    }
    if (trace.status === 'aborted') {
      return '本地执行已取消';
    }
    if (trace.status === 'error') {
      return '本地执行失败';
    }
    return trace.summary || '本地执行完成';
  }
  if (trace.status === 'timeout') {
    return `${trace.label}超时`;
  }
  if (trace.status === 'aborted') {
    return `${trace.label}已取消`;
  }
  if (trace.status === 'error') {
    return `${trace.label}失败`;
  }
  if (trace.name === NATIVE_SEARCH_TRACE_NAME) {
    return `已启用${trace.label}`;
  }
  if (trace.name === 'web_search') {
    return `已联网搜索 · ${trace.summary ?? `${trace.sources.length} 条来源`}`;
  }
  if (trace.name === 'web_fetch') {
    return '已读取网页';
  }
  return `已完成 ${trace.label}`;
}

function durationText(durationMs: number | null): string | null {
  if (durationMs === null) {
    return null;
  }
  return durationMs >= 1000
    ? `${(durationMs / 1000).toFixed(1)}s`
    : `${Math.max(durationMs, 0)}ms`;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function ToolCallTraceBar({
  traces,
  onOpenSource,
}: ToolCallTraceBarProps) {
  const theme = useColorTheme();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  if (traces.length === 0) {
    return null;
  }

  const toggle = (id: string) => {
    setExpanded((previous) => {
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
    <View style={styles.container} testID="tool-trace-bar">
      {traces.map((trace) => {
        const isRunning = trace.status === 'running';
        const isError =
          trace.status === 'error' ||
          trace.status === 'timeout' ||
          trace.status === 'aborted';
        const isExpanded = expanded.has(trace.id);
        const canExpand = !isRunning;
        const duration = durationText(trace.durationMs);
        return (
          <View key={trace.id} style={styles.traceBlock}>
            <Pressable
              accessibilityLabel={
                isRunning ? runningText(trace) : finishedText(trace)
              }
              accessibilityRole={canExpand ? 'button' : 'text'}
              accessibilityState={canExpand ? { expanded: isExpanded } : undefined}
              disabled={!canExpand}
              onPress={() => toggle(trace.id)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: theme.colors.controlBg,
                  borderColor: isError
                    ? theme.colors.danger
                    : theme.colors.cardBorder,
                },
                pressed && canExpand && styles.pressed,
              ]}
              testID={`tool-trace-${trace.id}`}
            >
              {isRunning ? (
                <ActivityIndicator color={theme.colors.accent} size="small" />
              ) : (
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[
                    styles.icon,
                    {
                      color: isError
                        ? theme.colors.danger
                        : theme.colors.accent,
                    },
                  ]}
                >
                  {isError ? '!' : '✓'}
                </Text>
              )}
              <Text
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                style={[
                  styles.chipText,
                  {
                    color: isError
                      ? theme.colors.danger
                      : theme.colors.textSecondary,
                  },
                ]}
              >
                {isRunning ? runningText(trace) : finishedText(trace)}
              </Text>
              {duration !== null && !isRunning ? (
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[styles.duration, { color: theme.colors.textTertiary }]}
                >
                  {duration}
                </Text>
              ) : null}
              {canExpand ? (
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[styles.chevron, { color: theme.colors.textTertiary }]}
                >
                  {isExpanded ? '⌃' : '⌄'}
                </Text>
              ) : null}
            </Pressable>

            {isRunning && trace.outputPreview ? (
              <Text
                numberOfLines={6}
                selectable
                style={[
                  styles.outputPreview,
                  {
                    backgroundColor: theme.colors.codeBg,
                    borderColor: theme.colors.cardBorder,
                    color: theme.colors.text,
                  },
                ]}
                testID={`tool-trace-live-output-${trace.id}`}
              >
                {trace.outputPreview}
              </Text>
            ) : null}

            {isExpanded ? (
              <View
                style={[
                  styles.detail,
                  {
                    backgroundColor: theme.colors.bgElevated,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID={`tool-trace-sources-${trace.id}`}
              >
                {trace.argsSummary.length > 0 ? (
                  <Text
                    style={[
                      styles.detailLine,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {trace.name === 'web_search'
                      ? '搜索词：'
                      : trace.name === 'run_local_sandbox'
                        ? '运行：'
                        : '目标：'}
                    {trace.argsSummary}
                  </Text>
                ) : null}
                {duration !== null ? (
                  <Text
                    style={[
                      styles.detailLine,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    耗时：{duration}
                  </Text>
                ) : null}
                {trace.errorMessage !== null ? (
                  <Text
                    style={[
                      styles.detailLine,
                      { color: theme.colors.danger },
                    ]}
                  >
                    {trace.errorMessage}
                  </Text>
                ) : null}
                {trace.outputPreview ? (
                  <Text
                    selectable
                    style={[
                      styles.outputPreview,
                      {
                        backgroundColor: theme.colors.codeBg,
                        borderColor: theme.colors.cardBorder,
                        color: theme.colors.text,
                      },
                    ]}
                    testID={`tool-trace-output-${trace.id}`}
                  >
                    {trace.outputPreview}
                  </Text>
                ) : null}
                {trace.sources.map((source, index) => (
                  <Pressable
                    accessibilityLabel={`打开来源：${source.title}`}
                    accessibilityRole="link"
                    key={`${source.url}-${index}`}
                    onPress={() => openSource(source.url)}
                    style={({ pressed }) => [
                      styles.sourceRow,
                      pressed && styles.pressed,
                    ]}
                    testID={`tool-trace-source-${trace.id}-${index}`}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.sourceTitle, { color: theme.colors.accent }]}
                    >
                      {source.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.sourceUrl,
                        { color: theme.colors.textTertiary },
                      ]}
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
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
    marginBottom: spacing.xs,
    maxWidth: '92%',
  },
  traceBlock: {
    gap: spacing.xs,
  },
  chip: {
    alignItems: 'center',
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 26,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  icon: {
    ...typography.caption,
    fontWeight: '700',
  },
  chipText: {
    ...typography.caption,
    flexShrink: 1,
    fontWeight: '600',
  },
  duration: {
    ...typography.caption,
  },
  chevron: {
    ...typography.caption,
    fontWeight: '700',
  },
  detail: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  detailLine: {
    ...typography.caption,
  },
  outputPreview: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
    padding: spacing.sm,
  },
  sourceRow: {
    gap: 1,
    paddingVertical: 2,
  },
  sourceTitle: {
    ...typography.footnote,
    fontWeight: '600',
  },
  sourceUrl: {
    ...typography.caption,
  },
  pressed: {
    opacity: 0.6,
  },
});