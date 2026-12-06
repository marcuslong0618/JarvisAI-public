import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  cleanupAudioFile,
  VoiceRecorder,
} from '@/services/voice/voiceRecorder';
import {
  resolveSttTarget,
  transcribeAudio,
} from '@/services/voice/sttClient';
import { ttsPlayer } from '@/services/voice/ttsPlayer';
import { speechRateToNumber } from '@/services/voice/voiceSettings';
import { useChatStore } from '@/stores/chatStore';
import { useVoiceStore } from '@/stores/voiceStore';

/**
 * JVA-01：沉浸连续语音对话弹窗（可随时打断）。
 *
 * 状态流转：listening → transcribing → thinking → speaking → listening
 * 安全边界：语音输入统一经 chatStore.sendMessage() 进入 ChatEngine 与 JAI L2/L3 审批，
 * 绝不绕过人工确认。
 */

export type VoicePhase =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'approval_pending'
  | 'error';

type VoiceModeModalProps = {
  visible: boolean;
  onClose: () => void;
};

export function VoiceModeModal({ visible, onClose }: VoiceModeModalProps) {
  const theme = useColorTheme();
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [meterDb, setMeterDb] = useState(-60);
  const [transcript, setTranscript] = useState('');
  const [replySubtitle, setReplySubtitle] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  const recorderRef = useRef<VoiceRecorder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const awaitingReplyRef = useRef(false);

  const voiceSettings = useVoiceStore((s) => s.settings);
  const hydrateVoice = useVoiceStore((s) => s.hydrate);
  const isGenerating = useChatStore((s) => s.isGenerating);
  const currentConversationId = useChatStore((s) => s.currentConversationId);
  const messagesByConversation = useChatStore((s) => s.messagesByConversation);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopGeneration = useChatStore((s) => s.stopGeneration);
  const jaiTraces = useChatStore((s) => s.jaiTraces);
  const hasPendingApproval = Object.values(jaiTraces).some(
    (t) => t.pendingApproval !== null,
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stopAllActive = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    await ttsPlayer.stop().catch(() => undefined);
    if (recorderRef.current?.isRecording) {
      await recorderRef.current.cancel().catch(() => undefined);
    }
    if (useChatStore.getState().isGenerating) {
      stopGeneration();
    }
    awaitingReplyRef.current = false;
  }, [stopGeneration]);

  const startListening = useCallback(async () => {
    await stopAllActive();
    if (!mountedRef.current) return;
    setErrorText(null);
    setMeterDb(-60);
    if (!recorderRef.current) {
      recorderRef.current = new VoiceRecorder();
    }
    const res = await recorderRef.current.start((db) => {
      if (mountedRef.current) {
        setMeterDb(db);
      }
    });
    if (!mountedRef.current) return;
    if (!res.ok) {
      setPhase('error');
      setErrorText(res.error ?? '无法启动录音。');
      return;
    }
    setPhase('listening');
  }, [stopAllActive]);

  useEffect(() => {
    if (visible) {
      void hydrateVoice();
      setTranscript('');
      setReplySubtitle('');
      setErrorText(null);
      void startListening();
    } else {
      void stopAllActive();
      setPhase('idle');
    }
  }, [visible, hydrateVoice, startListening, stopAllActive]);

  // 监测 JAI L2/L3 审批挂起：立即暂停语音自动循环，防止绕过人工确认。
  useEffect(() => {
    if (visible && hasPendingApproval && phase === 'thinking') {
      awaitingReplyRef.current = false;
      setPhase('approval_pending');
      setReplySubtitle('检测到高风险操作需要人工审批，请退出语音模式并在聊天页面确认。');
    }
  }, [visible, hasPendingApproval, phase]);

  // 监听本轮 AI 回复完成并自动播报
  useEffect(() => {
    if (!visible || phase !== 'thinking' || !awaitingReplyRef.current || isGenerating) {
      return;
    }
    awaitingReplyRef.current = false;
    const convId = currentConversationId;
    const list = convId ? messagesByConversation[convId] ?? [] : [];
    const lastAssistant = [...list].reverse().find((m) => m.role === 'assistant');
    const answerText = lastAssistant?.content.trim() ?? '';

    if (answerText.length === 0) {
      void startListening();
      return;
    }

    setReplySubtitle(answerText);

    if (!voiceSettings.autoSpeakInVoiceMode) {
      setPhase('idle');
      return;
    }

    setPhase('speaking');
    const rate = speechRateToNumber(voiceSettings.speechRate);
    const started = ttsPlayer.speak(answerText, {
      rate,
      onDone: () => {
        if (mountedRef.current && visible) {
          void startListening();
        }
      },
      onStopped: () => {
        // 手动打断由触发方切入 listening，这里不重复启动
      },
      onError: () => {
        if (mountedRef.current && visible) {
          setPhase('idle');
        }
      },
    });
    if (!started) {
      void startListening();
    }
  }, [
    visible,
    phase,
    isGenerating,
    currentConversationId,
    messagesByConversation,
    voiceSettings.autoSpeakInVoiceMode,
    voiceSettings.speechRate,
    startListening,
  ]);

  const handleFinishSpeakingTurn = useCallback(async () => {
    if (!recorderRef.current?.isRecording) return;
    setPhase('transcribing');
    const rec = await recorderRef.current.stop();
    if (!rec) {
      setPhase('error');
      setErrorText('录音时间过短或未录到音频。');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const target = await resolveSttTarget(
        voiceSettings.sttProviderId,
        voiceSettings.sttModel,
      );
      if (!target) {
        setPhase('error');
        setErrorText('尚未配置可用的语音转文字（STT）服务商，请先在设置中配置。');
        return;
      }

      const text = await transcribeAudio({
        audioUri: rec.uri,
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        model: target.model,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;

      setTranscript(text);
      setReplySubtitle('');
      setPhase('thinking');
      awaitingReplyRef.current = true;
      const sent = await sendMessage(text);
      if (!sent.ok && mountedRef.current) {
        awaitingReplyRef.current = false;
        setPhase('error');
        setErrorText(sent.message ?? '消息发送失败。');
      }
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setPhase('error');
      setErrorText(error instanceof Error ? error.message : '语音识别失败。');
    } finally {
      await cleanupAudioFile(rec.uri);
    }
  }, [voiceSettings.sttProviderId, voiceSettings.sttModel, sendMessage]);

  const handlePrimaryOrbPress = () => {
    if (phase === 'listening') {
      void handleFinishSpeakingTurn();
    } else if (phase === 'speaking' || phase === 'thinking' || phase === 'error' || phase === 'idle') {
      void startListening();
    } else if (phase === 'approval_pending') {
      onClose();
    }
  };

  const handleClose = () => {
    void stopAllActive().then(() => {
      onClose();
    });
  };

  // 将 [-60, 0] dB 映射到 [1.0, 1.45] 的柔和缩放
  const normalizedLevel = Math.max(0, Math.min(1, (meterDb + 60) / 55));
  const orbScale = phase === 'listening' ? 1 + normalizedLevel * 0.4 : 1;

  const statusLabel =
    phase === 'listening'
      ? '聆听中… 轻触完成说话'
      : phase === 'transcribing'
        ? '正在转写语音…'
        : phase === 'thinking'
          ? 'Jarvis 思考中…（轻触可打断）'
          : phase === 'speaking'
            ? '正在播报…（轻触立即打断）'
            : phase === 'approval_pending'
              ? '等待人工安全审批'
              : phase === 'error'
                ? '出现异常，轻触重试'
                : '轻触开始说话';

  return (
    <Modal
      animationType="fade"
      onRequestClose={handleClose}
      transparent={false}
      visible={visible}
    >
      <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
        <View style={styles.topBar}>
          <Text style={[styles.brand, { color: theme.colors.text }]}>Jarvis 语音对话</Text>
          <Pressable
            accessibilityLabel="退出语音模式"
            onPress={handleClose}
            style={[styles.exitPill, { backgroundColor: theme.colors.controlBg }]}
          >
            <Text style={[styles.exitText, { color: theme.colors.text }]}>退出语音</Text>
          </Pressable>
        </View>

        <View style={styles.centerStage}>
          <Pressable
            accessibilityLabel={statusLabel}
            accessibilityRole="button"
            onPress={handlePrimaryOrbPress}
            style={[
              styles.outerRing,
              {
                borderColor:
                  phase === 'listening'
                    ? theme.colors.accent
                    : phase === 'speaking'
                      ? theme.colors.success
                      : theme.colors.cardBorder,
                transform: [{ scale: orbScale }],
              },
            ]}
          >
            <View
              style={[
                styles.innerOrb,
                {
                  backgroundColor:
                    phase === 'listening'
                      ? theme.colors.accent
                      : phase === 'speaking'
                        ? theme.colors.success
                        : phase === 'error'
                          ? theme.colors.danger
                          : theme.colors.primaryFill,
                },
              ]}
            >
              <SymbolView
                fallback={
                  <Text style={styles.orbFallback}>
                    {phase === 'listening' ? '●' : phase === 'speaking' ? '❚❚' : '🎙'}
                  </Text>
                }
                name={
                  phase === 'listening'
                    ? 'mic.fill'
                    : phase === 'speaking'
                      ? 'speaker.wave.2.fill'
                      : 'waveform'
                }
                size={36}
                tintColor="#FFFFFF"
              />
            </View>
          </Pressable>

          <Text style={[styles.statusText, { color: theme.colors.textSecondary }]}>
            {statusLabel}
          </Text>
        </View>

        <View style={styles.subtitleBox}>
          {errorText ? (
            <Text style={[styles.errorText, { color: theme.colors.danger }]}>
              {errorText}
            </Text>
          ) : null}
          {transcript.length > 0 ? (
            <Text numberOfLines={2} style={[styles.transcriptText, { color: theme.colors.text }]}>
              你说：{transcript}
            </Text>
          ) : null}
          {replySubtitle.length > 0 ? (
            <Text
              numberOfLines={4}
              style={[styles.replyText, { color: theme.colors.textSecondary }]}
            >
              {replySubtitle}
            </Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  brand: {
    ...typography.title2,
    fontWeight: '600',
  },
  centerStage: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.xl,
    justifyContent: 'center',
  },
  errorText: {
    ...typography.footnote,
    textAlign: 'center',
  },
  exitPill: {
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  exitText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  innerOrb: {
    alignItems: 'center',
    borderRadius: 56,
    height: 112,
    justifyContent: 'center',
    width: 112,
  },
  orbFallback: {
    color: '#FFFFFF',
    fontSize: 28,
  },
  outerRing: {
    alignItems: 'center',
    borderRadius: 80,
    borderWidth: 2,
    height: 148,
    justifyContent: 'center',
    width: 148,
  },
  replyText: {
    ...typography.subheadline,
    lineHeight: 22,
    textAlign: 'center',
  },
  root: {
    flex: 1,
    paddingBottom: 42,
    paddingHorizontal: spacing.xl,
    paddingTop: 58,
  },
  statusText: {
    ...typography.body,
    fontWeight: '500',
  },
  subtitleBox: {
    gap: spacing.sm,
    minHeight: 110,
  },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  transcriptText: {
    ...typography.subheadline,
    fontWeight: '600',
    textAlign: 'center',
  },
});
