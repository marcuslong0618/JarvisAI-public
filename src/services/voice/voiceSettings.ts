import * as SecureStore from 'expo-secure-store';

/**
 * JVA-01：语音交互配置（持久化至 expo-secure-store，键 jarvisai.voice.settings）。
 */

export type SpeechRatePreset = 'slow' | 'normal' | 'fast';

export interface VoiceSettings {
  autoSpeakInVoiceMode: boolean;
  sttProviderId: string | null;
  sttModel: string;
  speechRate: SpeechRatePreset;
}

export const VOICE_SETTINGS_KEY = 'jarvisai.voice.settings';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  autoSpeakInVoiceMode: true,
  sttProviderId: null,
  sttModel: 'whisper-1',
  speechRate: 'normal',
};

export function speechRateToNumber(preset: SpeechRatePreset): number {
  switch (preset) {
    case 'slow':
      return 0.85;
    case 'fast':
      return 1.25;
    case 'normal':
    default:
      return 1.0;
  }
}

export function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const rate =
    obj.speechRate === 'slow' || obj.speechRate === 'fast' || obj.speechRate === 'normal'
      ? obj.speechRate
      : 'normal';
  const sttModel =
    typeof obj.sttModel === 'string' && obj.sttModel.trim().length > 0
      ? obj.sttModel.trim()
      : DEFAULT_VOICE_SETTINGS.sttModel;
  const sttProviderId =
    typeof obj.sttProviderId === 'string' && obj.sttProviderId.trim().length > 0
      ? obj.sttProviderId.trim()
      : null;

  return {
    autoSpeakInVoiceMode:
      typeof obj.autoSpeakInVoiceMode === 'boolean'
        ? obj.autoSpeakInVoiceMode
        : DEFAULT_VOICE_SETTINGS.autoSpeakInVoiceMode,
    sttProviderId,
    sttModel,
    speechRate: rate,
  };
}

export async function readVoiceSettings(): Promise<VoiceSettings> {
  try {
    const raw = await SecureStore.getItemAsync(VOICE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    return normalizeVoiceSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export async function saveVoiceSettings(settings: VoiceSettings): Promise<VoiceSettings> {
  const normalized = normalizeVoiceSettings(settings);
  await SecureStore.setItemAsync(VOICE_SETTINGS_KEY, JSON.stringify(normalized));
  return normalized;
}
