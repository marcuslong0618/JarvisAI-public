import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AttachmentBar } from '@/components/AttachmentBar';
import { ScalePressable } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ChatAttachment } from '@/services/multimodal/types';
import { ENABLE_VOICE_FEATURES } from '@/services/voice/voiceFeatureFlag';

const MIN_INPUT_HEIGHT = 40;
const MAX_INPUT_HEIGHT = 140;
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
  onOpenVoiceMode?: () => void;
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
      onOpenVoiceMode,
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
            backgroundColor: theme.colors.bg,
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
              paddingLeft: onOpenAttachmentMenu ? spacing.xs : spacing.lg,
            },
          ]}
        >
          {onOpenAttachmentMenu ? (
            <ScalePressable
              accessibilityLabel="添加图片或文档"
              accessibilityRole="button"
              onPress={onOpenAttachmentMenu}
              style={styles.attachButton}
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
            </ScalePressable>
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
            placeholder="询问 Jarvis..."
            placeholderTextColor={theme.colors.textTertiary}
            ref={inputRef}
            spellCheck
            style={[
              styles.input,
              { color: theme.colors.text, height: inputHeight },
            ]}
            textAlignVertical="center"
            value={value}
          />

          {ENABLE_VOICE_FEATURES && !isGenerating && onVoiceToggle ? (
            <ScalePressable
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
              style={[
                styles.micButton,
                isRecordingVoice && { backgroundColor: theme.colors.danger },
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
                name={isRecordingVoice ? 'stop.fill' : 'mic'}
                size={19}
                tintColor={
                  isRecordingVoice ? '#FFFFFF' : theme.colors.textSecondary
                }
              />
            </ScalePressable>
          ) : null}

          {isGenerating ? (
            <ScalePressable
              accessibilityLabel="停止生成"
              accessibilityRole="button"
              onPress={onStop}
              style={[
                styles.actionButton,
                { backgroundColor: theme.colors.primaryFill },
              ]}
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.primaryFillText },
                    ]}
                  >
                    ■
                  </Text>
                }
                name="stop.fill"
                size={17}
                tintColor={theme.colors.primaryFillText}
              />
            </ScalePressable>
          ) : canSend ? (
            <ScalePressable
              accessibilityLabel="发送消息"
              accessibilityRole="button"
              onPress={onSend}
              style={[
                styles.actionButton,
                { backgroundColor: theme.colors.primaryFill },
              ]}
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.primaryFillText },
                    ]}
                  >
                    ↑
                  </Text>
                }
                name="arrow.up"
                size={18}
                tintColor={theme.colors.primaryFillText}
              />
            </ScalePressable>
          ) : ENABLE_VOICE_FEATURES && onOpenVoiceMode ? (
            <ScalePressable
              accessibilityLabel="打开连续语音模式"
              accessibilityRole="button"
              onPress={onOpenVoiceMode}
              style={[
                styles.actionButton,
                { backgroundColor: theme.colors.primaryFill },
              ]}
              testID="composer-voice-mode-button"
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.primaryFillText },
                    ]}
                  >
                    〰
                  </Text>
                }
                name="waveform"
                size={18}
                tintColor={theme.colors.primaryFillText}
              />
            </ScalePressable>
          ) : (
            <ScalePressable
              accessibilityLabel="发送消息"
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
              disabled
              onPress={onSend}
              style={[
                styles.actionButton,
                { backgroundColor: theme.colors.bgSecondary },
              ]}
            >
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.fallbackIcon,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    ↑
                  </Text>
                }
                name="arrow.up"
                size={18}
                tintColor={theme.colors.textTertiary}
              />
            </ScalePressable>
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
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  inputShell: {
    alignItems: 'flex-end',
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingLeft: spacing.lg,
    paddingRight: 5,
    paddingVertical: 5,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontWeight: '400',
    lineHeight: 22,
    paddingBottom: spacing.xs,
    paddingTop: spacing.xs,
  },
  attachButton: {
    alignItems: 'center',
    borderRadius: 19,
    height: 38,
    justifyContent: 'center',
    width: 36,
  },
  micButton: {
    alignItems: 'center',
    borderRadius: 19,
    height: 38,
    justifyContent: 'center',
    width: 36,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 19,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  fallbackIcon: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 20,
  },
  counter: {
    ...typography.caption,
    paddingHorizontal: spacing.xs,
    textAlign: 'right',
  },
});
