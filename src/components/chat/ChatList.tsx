import { useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { spacing } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatMessage } from '@/types/chat';
import type { ToolCallTrace } from '@/types/tools';
import type { JaiExecutionTrace } from '@/services/jai/types';
import type { ChatMemoryUsageRecord } from '@/stores/chatStore';
import { ENABLE_VOICE_FEATURES } from '@/services/voice/voiceFeatureFlag';
import { MemoryUsageSheet } from './MemoryUsageSheet';
import { MessageBubble } from './MessageBubble';

type ChatListProps = {
  messages: readonly ChatMessage[];
  onLongPressMessage: (message: ChatMessage) => void;
  onRetryMessage?: (message: ChatMessage) => void;
  /** JME-AUTO-GOVERNANCE-01: short inline memory note per message id. */
  memoryNotes?: Readonly<Record<string, string>>;
  /** JME-MEMORY-CONTEXT-01: memories actually injected per assistant message. */
  memoryUsage?: Readonly<Record<string, ChatMemoryUsageRecord>>;
  /** 打开原始记忆管理页。 */
  onOpenMemory?: () => void;
  /** AGENT-TOOLS-01：每条助手消息的工具调用轨迹。 */
  toolTraces?: Readonly<Record<string, readonly ToolCallTrace[]>>;
  /** 3.2：沙盒任务清单胶囊的停止回调与当前工作区名称。 */
  onStopToolExecution?: () => void;
  sandboxWorkspaceName?: string;
  /** JAI-01：每条助手消息的智能中枢执行轨迹。 */
  jaiTraces?: Readonly<Record<string, JaiExecutionTrace>>;
  onApproveJai?: (requestId: string) => void;
  onRejectJai?: (requestId: string) => void;
  onPreviewImage?: (uri: string) => void;
  speakingMessageId?: string | null;
  onToggleSpeak?: (message: ChatMessage) => void;
  onSaveMemory?: (message: ChatMessage) => void;
};

export function ChatList({
  messages,
  onLongPressMessage,
  onRetryMessage,
  memoryNotes,
  memoryUsage,
  onOpenMemory,
  toolTraces,
  onStopToolExecution,
  sandboxWorkspaceName,
  jaiTraces,
  onApproveJai,
  onRejectJai,
  onPreviewImage,
  speakingMessageId,
  onToggleSpeak,
  onSaveMemory,
}: ChatListProps) {
  const theme = useColorTheme();
  const listRef = useRef<FlatList<ChatMessage>>(null);
  // 聊天流里只显示「· 记忆 N」，完整内容按需在底部面板展示。
  const [openUsage, setOpenUsage] = useState<ChatMemoryUsageRecord | null>(null);

  const scrollToLatest = () => {
    listRef.current?.scrollToEnd({ animated: false });
  };

  return (
    <View style={styles.flex}>
      <FlatList
        contentContainerStyle={styles.content}
        data={messages}
        initialNumToRender={15}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.id}
        maxToRenderPerBatch={12}
        onContentSizeChange={scrollToLatest}
        onLayout={scrollToLatest}
        ref={listRef}
        removeClippedSubviews={false}
        renderItem={({ item }) => {
          const usage = memoryUsage?.[item.id];
          return (
            <MessageBubble
              isSpeaking={speakingMessageId === item.id}
              jaiTrace={jaiTraces?.[item.id]}
              memoryCount={usage?.items.length}
              memoryNote={memoryNotes?.[item.id]}
              message={item}
              onApproveJai={onApproveJai}
              onLongPress={onLongPressMessage}
              onOpenMemory={
                usage === undefined
                  ? undefined
                  : () => setOpenUsage(usage)
              }
              onPreviewImage={onPreviewImage}
              onRejectJai={onRejectJai}
              onRetry={onRetryMessage}
              onSaveMemory={onSaveMemory}
              onStopToolExecution={onStopToolExecution}
              onToggleSpeak={ENABLE_VOICE_FEATURES ? onToggleSpeak : undefined}
              sandboxWorkspaceName={sandboxWorkspaceName}
              toolTraces={toolTraces?.[item.id]}
            />
          );
        }}
        showsVerticalScrollIndicator={false}
        style={{ backgroundColor: theme.colors.bg }}
        ListFooterComponent={<View style={styles.footer} />}
        windowSize={9}
      />
      <MemoryUsageSheet
        onClose={() => setOpenUsage(null)}
        onOpenMemory={onOpenMemory}
        usage={openUsage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
  },
  footer: {
    height: spacing.sm,
  },
});
