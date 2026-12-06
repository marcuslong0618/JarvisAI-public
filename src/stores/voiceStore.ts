import { create } from 'zustand';
import {
  DEFAULT_VOICE_SETTINGS,
  readVoiceSettings,
  saveVoiceSettings,
  speechRateToNumber,
  type VoiceSettings,
} from '@/services/voice/voiceSettings';
import { ttsPlayer } from '@/services/voice/ttsPlayer';

/**
 * JVA-01：语音设置与当前消息朗读状态管理。
 */

interface VoiceState {
  settings: VoiceSettings;
  hydrated: boolean;
  speakingMessageId: string | null;
  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<VoiceSettings>) => Promise<void>;
  speakMessage: (messageId: string, content: string) => Promise<void>;
  stopSpeaking: () => Promise<void>;
}

export const useVoiceStore = create<VoiceState>((set, get) => ({
  settings: { ...DEFAULT_VOICE_SETTINGS },
  hydrated: false,
  speakingMessageId: null,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const loaded = await readVoiceSettings();
      set({ settings: loaded, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },

  updateSettings: async (patch) => {
    const next: VoiceSettings = { ...get().settings, ...patch };
    set({ settings: next });
    try {
      const saved = await saveVoiceSettings(next);
      set({ settings: saved });
    } catch {
      // keep in-memory state if store unavailable
    }
  },

  speakMessage: async (messageId, content) => {
    if (get().speakingMessageId === messageId) {
      await get().stopSpeaking();
      return;
    }

    const rate = speechRateToNumber(get().settings.speechRate);
    set({ speakingMessageId: messageId });
    const started = ttsPlayer.speak(content, {
      rate,
      onDone: () => {
        if (get().speakingMessageId === messageId) {
          set({ speakingMessageId: null });
        }
      },
      onStopped: () => {
        if (get().speakingMessageId === messageId) {
          set({ speakingMessageId: null });
        }
      },
      onError: () => {
        if (get().speakingMessageId === messageId) {
          set({ speakingMessageId: null });
        }
      },
    });
    if (!started) {
      set({ speakingMessageId: null });
    }
  },

  stopSpeaking: async () => {
    set({ speakingMessageId: null });
    await ttsPlayer.stop();
  },
}));
