import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { FadeSlideIn } from '@/components/ui';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatMessage } from '@/types/chat';
import { isSandboxToolName, type ToolCallTrace } from '@/types/tools';
import type { JaiExecutionTrace, JaiMediaFileItem } from '@/services/jai/types';
import { formatBytes } from '@/services/multimodal/types';
import { ENABLE_VOICE_FEATURES } from '@/services/voice/voiceFeatureFlag';
import { formatClock } from '@/utils/format';
import { JaiPlanTraceCard } from '@/components/JaiPlanTraceCard';
import { JaiVisualChartCard } from '@/components/JaiVisualChartCard';
import { ExternalOpenSheet } from '@/components/media/ExternalOpenSheet';
import { StreamMediaCard } from '@/components/media/StreamMediaCard';
import { StreamPlayerModal } from '@/components/media/StreamPlayerModal';
import {
  JaiVizPendingPlaceholder,
  JaiVizRenderer,
} from '@/components/viz/JaiVizRenderer';
import {
  JarvisUiPendingPlaceholder,
  HtmlPreviewCard,
  JarvisUiSandboxCard,
} from '@/components/viz/JarvisUiSandboxCard';
import { extractHtmlPreviewTargets } from '@/services/sandbox/htmlPreview';
import { splitContentWithViz } from '@/components/viz/vizSchema';
import { MarkdownText } from './MarkdownText';
import { SandboxTaskChecklistCard } from './SandboxTaskChecklistCard';
import { ToolCallTraceBar } from './ToolCallTraceBar';

type MessageBubbleProps = {
  message: ChatMessage;
  onLongPress: (message: ChatMessage) => void;
  /** T1.7：错误消息内联重试（重新生成 = 新预算预留）。 */
  onRetry?: (message: ChatMessage) => void;
  /** JME-AUTO-GOVERNANCE-01: one short memory note under the answer. */
  memoryNote?: string;
  /**
   * JME-MEMORY-CONTEXT-01：本次回答使用的记忆条数。
   * undefined 表示未使用记忆；0 条也不显示，不做任何展示。
   */
  memoryCount?: number;
  /** 点击记忆条数时回调（打开详情面板）。 */
  onOpenMemory?: () => void;
  /** AGENT-TOOLS-01：本条回复的工具调用轨迹。 */
  toolTraces?: readonly ToolCallTrace[];
  /** 3.2：沙盒任务清单胶囊的停止回调与当前工作区名称。 */
  onStopToolExecution?: () => void;
  sandboxWorkspaceName?: string;
  /** JAI-01：智能中枢执行轨迹与待审批回调。 */
  jaiTrace?: JaiExecutionTrace;
  onApproveJai?: (requestId: string) => void;
  onRejectJai?: (requestId: string) => void;
  /** JMM-01 / JVA-01：图片预览、朗读与存入记忆回调。 */
  onPreviewImage?: (uri: string) => void;
  isSpeaking?: boolean;
  onToggleSpeak?: (message: ChatMessage) => void;
  onSaveMemory?: (message: ChatMessage) => void;
};

function buildAccessibilityLabel(message: ChatMessage): string {
  const preview =
    message.content.length > 80
      ? `${message.content.slice(0, 80)}…`
      : message.content;
  const speaker = message.role === 'user' ? '你说' : 'Jarvis 回复';
  return `${speaker}：${preview.length > 0 ? preview : '空'}`;
}

export function MessageBubble({
  message,
  onLongPress,
  onRetry,
  memoryNote,
  memoryCount,
  onOpenMemory,
  toolTraces,
  onStopToolExecution,
  sandboxWorkspaceName,
  jaiTrace,
  onApproveJai,
  onRejectJai,
  onPreviewImage,
  isSpeaking = false,
  onToggleSpeak,
  onSaveMemory,
}: MessageBubbleProps) {
  const theme = useColorTheme();
  const [activeMediaItem, setActiveMediaItem] = useState<JaiMediaFileItem | null>(null);
  const [externalMediaItem, setExternalMediaItem] = useState<JaiMediaFileItem | null>(null);
  const isUser = message.role === 'user';
  const isStreaming = message.status === 'streaming';
  const isSandboxMessage = Boolean(
    !isUser && toolTraces?.some((t) => isSandboxToolName(t.name)),
  );
  const useChecklistCard = Boolean(
    !isUser &&
      toolTraces !== undefined &&
      toolTraces.length > 0 &&
      (toolTraces.length > 1 ||
        toolTraces.some(
          (t) =>
            isSandboxToolName(t.name) ||
            t.name === 'run_parallel_subagents' ||
            (t.subagents?.length ?? 0) > 0,
        )),
  );
  const showMemoryCount =
    !isUser && memoryCount !== undefined && memoryCount > 0;
  const attachments = message.attachments ?? [];
  const imageAttachments = attachments.filter((a) => a.kind === 'image');
  const docAttachments = attachments.filter((a) => a.kind === 'document');

  const handleRefreshStreamToken = useCallback(async (fileId: string): Promise<JaiMediaFileItem | null> => {
    try {
      const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
      const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
      const store = await getDesktopLinkStore();
      const link = await store.readLink();
      if (!link) return null;
      const client = new MediaOpsClient({ link });
      const tok = await client.issueStreamToken(fileId);
      const baseItem = jaiTrace?.mediaFiles?.find((m) => m.fileId === fileId);
      return {
        fileId: tok.file_id,
        name: tok.name,
        kind: tok.kind,
        mimeType: tok.mime_type,
        sizeBytes: tok.size_bytes,
        rootLabel: baseItem?.rootLabel ?? '电脑',
        ...(baseItem?.deviceName ? { deviceName: baseItem.deviceName } : {}),
        canDirectPlay: tok.can_direct_play,
        needsTranscode: tok.needs_transcode,
        streamUrl: tok.stream_url,
        hlsUrl: tok.hls_url,
        previewUrl: tok.preview_url,
        expiresAt: tok.expires_at,
      };
    } catch {
      return null;
    }
  }, [jaiTrace?.mediaFiles]);

  const handleOpenMediaItem = useCallback(async (item: JaiMediaFileItem) => {
    if (!item.streamUrl && !item.previewUrl) {
      const refreshed = await handleRefreshStreamToken(item.fileId);
      setActiveMediaItem(refreshed ?? item);
      return;
    }
    setActiveMediaItem(item);
  }, [handleRefreshStreamToken]);

  return (
    <FadeSlideIn
      duration={180}
      offset={6}
      style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}
    >
      {!isUser && jaiTrace !== undefined && jaiTrace.intent !== 'direct_chat' ? (
        <JaiPlanTraceCard
          onApprove={onApproveJai}
          onReject={onRejectJai}
          trace={jaiTrace}
        />
      ) : null}
      {!isUser && jaiTrace?.vizSpecs !== undefined && jaiTrace.vizSpecs.length > 0 ? (
        <View style={{ width: '100%', maxWidth: '94%' }}>
          {jaiTrace.vizSpecs.map((spec, idx) => (
            <JaiVizRenderer key={`trace-viz-${idx}`} spec={spec} />
          ))}
        </View>
      ) : !isUser && jaiTrace?.visualData !== undefined && jaiTrace.visualData !== null ? (
        <JaiVisualChartCard data={jaiTrace.visualData} />
      ) : null}
      {!isUser && toolTraces !== undefined && toolTraces.length > 0 ? (
        useChecklistCard ? (
          <SandboxTaskChecklistCard
            isTerminated={!isStreaming}
            onStop={onStopToolExecution}
            traces={toolTraces}
            workspaceName={sandboxWorkspaceName}
          />
        ) : (
          <ToolCallTraceBar traces={toolTraces} />
        )
      ) : null}
      {!isUser && jaiTrace?.mediaFiles !== undefined && jaiTrace.mediaFiles.length > 0 ? (
        <StreamMediaCard
          items={jaiTrace.mediaFiles}
          onExternalOpen={(item) => {
            setExternalMediaItem(item);
          }}
          onOpenItem={(item) => {
            void handleOpenMediaItem(item);
          }}
        />
      ) : null}
      <StreamPlayerModal
        item={activeMediaItem}
        onClose={() => setActiveMediaItem(null)}
        onRefreshToken={handleRefreshStreamToken}
        visible={activeMediaItem !== null}
      />
      <ExternalOpenSheet
        item={externalMediaItem}
        onClose={() => setExternalMediaItem(null)}
        onEnsureToken={async (target) => handleRefreshStreamToken(target.fileId)}
        visible={externalMediaItem !== null}
      />
      {isUser ? (
        <Pressable
          accessibilityHint="长按打开复制、重新生成和删除菜单"
          accessibilityLabel={buildAccessibilityLabel(message)}
          accessibilityRole="text"
          delayLongPress={280}
          onLongPress={() => onLongPress(message)}
          style={[
            styles.bubble,
            styles.userBubble,
            { backgroundColor: theme.colors.userBubble },
          ]}
        >
          {isStreaming && message.content.length === 0 ? (
            <View style={styles.generating}>
              <ActivityIndicator color={theme.colors.textSecondary} size="small" />
              <Text
                style={[
                  styles.plainText,
                  { color: theme.colors.userBubbleText },
                ]}
              >
                正在生成…
              </Text>
            </View>
          ) : message.content.length > 0 || attachments.length > 0 ? (
            <View style={{ gap: 6 }}>
              {imageAttachments.length > 0 ? (
                <View style={styles.attachImageGrid}>
                  {imageAttachments.map((img) => (
                    <Pressable
                      accessibilityLabel={`查看大图 ${img.name}`}
                      key={img.id}
                      onPress={() => onPreviewImage?.(img.localUri)}
                    >
                      <Image source={{ uri: img.localUri }} style={styles.attachImage} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {docAttachments.length > 0 ? (
                <View style={styles.attachDocList}>
                  {docAttachments.map((doc) => (
                    <View
                      key={doc.id}
                      style={[
                        styles.attachDocChip,
                        { backgroundColor: 'rgba(255,255,255,0.16)' },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[styles.attachDocText, { color: theme.colors.userBubbleText }]}
                      >
                        📄 {doc.name} · {formatBytes(doc.sizeBytes)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {message.content.length > 0 ? (
                <Text
                  selectable
                  style={[styles.plainText, { color: theme.colors.userBubbleText }]}
                >
                  {message.content}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text
              style={[styles.plainText, { color: theme.colors.textSecondary }]}
            >
              这条消息没有内容
            </Text>
          )}
        </Pressable>
      ) : (
        <View
          accessibilityLabel={buildAccessibilityLabel(message)}
          style={[styles.assistantContainer, styles.assistantBubble]}
        >
          {isStreaming && message.content.length === 0 ? (
            <View style={styles.generating}>
              <ActivityIndicator color={theme.colors.textSecondary} size="small" />
              <Text
                style={[
                  styles.plainText,
                  { color: theme.colors.aiBubbleText },
                ]}
              >
                正在生成…
              </Text>
            </View>
          ) : message.content.length > 0 || attachments.length > 0 ? (
            <View style={{ gap: 6 }}>
              {splitContentWithViz(message.content).map((seg, idx) => {
                if (seg.kind === 'markdown') {
                  return (
                    <MarkdownText
                      content={seg.text}
                      isSandbox={isSandboxMessage}
                      key={`md-${idx}`}
                    />
                  );
                }
                if (seg.kind === 'viz') {
                  return <JaiVizRenderer key={`viz-${idx}`} spec={seg.spec} />;
                }
                if (seg.kind === 'ui') {
                  return <JarvisUiSandboxCard html={seg.html} key={`ui-${idx}`} />;
                }
                if (seg.kind === 'ui_pending') {
                  return <JarvisUiPendingPlaceholder key={`ui-pend-${idx}`} />;
                }
                return <JaiVizPendingPlaceholder key={`pend-${idx}`} />;
              })}
              {!isStreaming
                ? extractHtmlPreviewTargets(message.content).map((t, idx) => (
                    <HtmlPreviewCard
                      key={`html-${idx}`}
                      target={t}
                      testID={`html-preview-card-${idx}`}
                    />
                  ))
                : null}
            </View>
          ) : (
            <Text
              style={[styles.plainText, { color: theme.colors.textSecondary }]}
            >
              {message.status === 'stopped'
                ? '已停止生成'
                : message.status === 'error'
                  ? '生成失败，请长按消息重新生成。'
                  : '这条消息没有内容'}
            </Text>
          )}
        </View>
      )}

      <View
        style={[
          styles.metaRow,
          isUser ? styles.metaRowUser : styles.metaRowAssistant,
        ]}
      >
        <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
          {formatClock(message.createdAt)}
        </Text>
        {!isUser && memoryNote !== undefined ? (
          <Text
            accessibilityLabel={`记忆状态：${memoryNote}`}
            style={[styles.meta, { color: theme.colors.textTertiary }]}
          >
            · {memoryNote}
          </Text>
        ) : null}
        {showMemoryCount ? (
          <Pressable
            accessibilityLabel={`使用了 ${memoryCount} 条记忆，查看详情`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onOpenMemory}
          >
            <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
              · 记忆 {memoryCount}
            </Text>
          </Pressable>
        ) : null}
        {!isUser ? (
          <>
            {message.isMock ? (
              <View
                style={[
                  styles.mockTag,
                  { borderColor: theme.colors.separator },
                ]}
              >
                <Text
                  style={[styles.mockTagText, { color: theme.colors.textTertiary }]}
                >
                  模拟
                </Text>
              </View>
            ) : null}
            {message.status === 'stopped' ? (
              <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
                已停止
              </Text>
            ) : message.status === 'error' ? (
              <Text style={[styles.meta, { color: theme.colors.danger }]}>
                失败
              </Text>
            ) : isStreaming ? (
              <Text style={[styles.meta, { color: theme.colors.textTertiary }]}>
                生成中
              </Text>
            ) : null}
            {message.status === 'error' && onRetry !== undefined ? (
              <Pressable
                accessibilityLabel="重试生成"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => onRetry(message)}
              >
                <Text style={[styles.retryText, { color: theme.colors.accent }]}>
                  重试
                </Text>
              </Pressable>
            ) : null}
            {ENABLE_VOICE_FEATURES &&
            !isStreaming &&
            message.content.length > 0 &&
            onToggleSpeak !== undefined ? (
              <Pressable
                accessibilityLabel={isSpeaking ? '停止朗读' : '朗读回复'}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => onToggleSpeak(message)}
              >
                <Text
                  style={[
                    styles.meta,
                    { color: isSpeaking ? theme.colors.danger : theme.colors.accent },
                  ]}
                >
                  {isSpeaking ? '⏹ 停止' : '🔊 朗读'}
                </Text>
              </Pressable>
            ) : null}
            {!isStreaming && message.content.length > 0 && onSaveMemory !== undefined ? (
              <Pressable
                accessibilityLabel="将解析摘要存入记忆"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => onSaveMemory(message)}
              >
                <Text style={[styles.meta, { color: theme.colors.accent }]}>
                  存入记忆
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
        <Pressable
          accessibilityLabel="消息操作"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => onLongPress(message)}
          style={({ pressed }) => [
            styles.moreButton,
            pressed && styles.moreButtonPressed,
          ]}
        >
          <Text style={[styles.moreText, { color: theme.colors.textTertiary }]}>
            ⋯
          </Text>
        </Pressable>
      </View>
    </FadeSlideIn>
  );
}

const styles = StyleSheet.create({
  row: {
    marginBottom: spacing.lg,
    width: '100%',
  },
  attachImageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  attachImage: {
    borderRadius: radii.small,
    height: 76,
    width: 76,
  },
  attachDocList: {
    gap: 4,
  },
  attachDocChip: {
    borderRadius: radii.small,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  attachDocText: {
    ...typography.caption,
  },
  rowUser: {
    alignItems: 'flex-end',
    alignSelf: 'flex-end',
  },
  rowAssistant: {
    alignItems: 'flex-start',
    alignSelf: 'flex-start',
  },
  bubble: {
    borderRadius: radii.large,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  assistantContainer: {
    backgroundColor: 'transparent',
    paddingHorizontal: 18,
    paddingVertical: 2,
  },
  userBubble: {
    borderBottomRightRadius: 6,
    maxWidth: '82%',
  },
  assistantBubble: {
    width: '100%',
  },
  plainText: {
    fontSize: 16,
    fontWeight: '400',
    lineHeight: 24.5,
  },
  generating: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  metaRowUser: {
    justifyContent: 'flex-end',
  },
  metaRowAssistant: {
    justifyContent: 'flex-start',
  },
  meta: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  moreButton: {
    alignItems: 'center',
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  moreButtonPressed: {
    opacity: 0.5,
  },
  retryText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  moreText: {
    ...typography.subheadline,
    fontWeight: '700',
    lineHeight: 18,
  },
  mockTag: {
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  mockTagText: {
    ...typography.caption,
    fontSize: 10,
    lineHeight: 12,
  },
});
