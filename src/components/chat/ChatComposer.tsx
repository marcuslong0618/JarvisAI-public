import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AttachmentBar } from '@/components/AttachmentBar';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatAttachment } from '@/services/multimodal/types';

const MIN_INPUT_HEIGHT = 40;
const MAX_INPUT_HEIGHT = 160;
const MAX_MESSAGE_LENGTH = 8000;

export type ChatComposerHandle = {
  focus: () => void;
};

type ChatComposerProps = {
  value: string;
  onChangeText: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  isGenerating: boolean;
  bottomInset?: number;
  attachments?: readonly ChatAttachment[];
  onRemoveAttachment?: (id: string) => void;
  onPreviewAttachment?: (uri: string) => void;
  onOpenAttachmentMenu?: () => void;
  onVoiceToggle?: () => void;
  isRecordingVoice?: boolean;
  isTranscribingVoice?: boolean;
};

export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(
  function ChatComposer(
    {
      value,
      onChangeText,
      onSend,
      onStop,
      isGenerating,
      bottomInset = 0,
      attachments = [],
      onRemoveAttachment,
      onPreviewAttachment,
      onOpenAttachmentMenu,
      onVoiceToggle,
      isRecordingVoice = false,
      isTranscribingVoice = false,
    },
    ref,
  ) {
    const theme = useColorTheme();
    const inputRef = useRef<TextInputInstance>(null);
    const [inputHeight, setInputHeight] = useState(MIN_INPUT_HEIGHT);
    const canSend = value.trim().length > 0 || attachments.length > 0;

    useImperativeHandle(
      ref,
      () => ({
        focus: () => inputRef.current?.focus(),
      }),
      [],
    );

    useEffect(() => {
      if (value.length === 0) {
        setInputHeight(MIN_INPUT_HEIGHT);
      }
    }, [value]);

    const showCounter = value.length >= 7000;

    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.colors.bgElevated,
            borderTopColor: theme.colors.separator,
            paddingBottom: spacing.sm + bottomInset,
          },
        ]}
      >
        <AttachmentBar
          attachments={attachments}
          onPreviewImage={onPreviewAttachment}
          onRemove={(id) => onRemoveAttachment?.(id)}
        />
        <View
          style={[
            styles.inputShell,
            {
              backgroundColor: theme.colors.controlBg,
              borderColor: theme.colors.cardBorder,
              borderWidth: StyleSheet.hairlineWidth,
              paddingLeft: onOpenAttachmentMenu ? spacing.xs : spacing.lg,
            },
          ]}
        >
          {onOpenAttachmentMenu ? (
            <Pressable
              accessibilityLabel="添加图片或文档"
              accessibilityRole="button"
              onPress={onOpenAttachmentMenu}
              style={({ pressed }) => [
                styles.attachButton,
                pressed && styles.pressed,
              ]}
              testID="composer-attach-button"
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    ＋
                  </Text>
                }
                name="plus"
                size={20}
                tintColor={theme.colors.textSecondary}
              />
            </Pressable>
          ) : null}
          <TextInput
            accessibilityLabel="消息输入框"
            autoCapitalize="sentences"
            autoCorrect
            maxLength={MAX_MESSAGE_LENGTH}
            multiline
            onChangeText={onChangeText}
            onContentSizeChange={(event) => {
              const nextHeight = Math.min(
                MAX_INPUT_HEIGHT,
                Math.max(
                  MIN_INPUT_HEIGHT,
                  Math.ceil(event.nativeEvent.contentSize.height),
                ),
              );
              setInputHeight(nextHeight);
            }}
            placeholder="发消息给 Jarvis…"
            placeholderTextColor={theme.colors.textTertiary}
            ref={inputRef}
            spellCheck
            style={[
              styles.input,
              { color: theme.colors.text, height: inputHeight },
            ]}
            textAlignVertical="top"
            value={value}
          />

          {isGenerating ? (
            <Pressable
              accessibilityLabel="停止生成"
              accessibilityRole="button"
              onPress={onStop}
              style={({ pressed }) => [
                styles.actionButton,
                { backgroundColor: theme.colors.danger },
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.userBubbleText },
                    ]}
                  >
                    ■
                  </Text>
                }
                name="stop.fill"
                size={19}
                tintColor={theme.colors.userBubbleText}
              />
            </Pressable>
          ) : !canSend && onVoiceToggle ? (
            <Pressable
              accessibilityLabel={
                isRecordingVoice
                  ? '停止录音并转文字'
                  : isTranscribingVoice
                    ? '正在转写语音'
                    : '语音输入'
              }
              accessibilityRole="button"
              disabled={isTranscribingVoice}
              onPress={onVoiceToggle}
              style={({ pressed }) => [
                styles.actionButton,
                {
                  backgroundColor: isRecordingVoice
                    ? theme.colors.danger
                    : theme.colors.controlBg,
                },
                pressed && styles.pressed,
              ]}
              testID="composer-voice-button"
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      {
                        color: isRecordingVoice
                          ? '#FFFFFF'
                          : theme.colors.textSecondary,
                      },
                    ]}
                  >
                    {isRecordingVoice ? '■' : isTranscribingVoice ? '…' : '🎙'}
                  </Text>
                }
                name={isRecordingVoice ? 'stop.fill' : 'mic.fill'}
                size={20}
                tintColor={isRecordingVoice ? '#FFFFFF' : theme.colors.textSecondary}
              />
            </Pressable>
          ) : (
            <Pressable
              accessibilityLabel="发送消息"
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              onPress={onSend}
              style={({ pressed }) => [
                styles.actionButton,
                {
                  backgroundColor: canSend
                    ? theme.colors.primaryFill
                    : theme.colors.controlBg,
                },
                pressed && canSend && styles.pressed,
              ]}
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      {
                        color: canSend
                          ? theme.colors.primaryFillText
                          : theme.colors.textTertiary,
                      },
                    ]}
                  >
                    ↑
                  </Text>
                }
                name="arrow.up"
                size={20}
                tintColor={
                  canSend
                    ? theme.colors.primaryFillText
                    : theme.colors.textTertiary
                }
              />
            </Pressable>
          )}
        </View>

        {showCounter ? (
          <Text
            style={[
              styles.counter,
              {
                color:
                  value.length >= MAX_MESSAGE_LENGTH
                    ? theme.colors.warning
                    : theme.colors.textTertiary,
              },
            ]}
          >
            {value.length} / {MAX_MESSAGE_LENGTH}
          </Text>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  container: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  inputShell: {
    alignItems: 'flex-end',
    borderRadius: radii.card,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
  },
  input: {
    ...typography.body,
    flex: 1,
    paddingBottom: spacing.sm,
    paddingTop: spacing.sm,
  },
  attachButton: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    marginBottom: 2,
    width: 38,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    marginBottom: 1,
    width: 44,
  },
  fallbackIcon: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 22,
  },
  pressed: {
    opacity: 0.65,
  },
  counter: {
    ...typography.caption,
    paddingHorizontal: spacing.xs,
    textAlign: 'right',
  },
});
