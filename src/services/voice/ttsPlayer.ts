import * as Speech from 'expo-speech';

/**
 * JVA-01：免 Key 本地语音播报（expo-speech），支持 Markdown/图表剥离与随时立即打断。
 */

export interface SpeakOptions {
  rate?: number;
  language?: string;
  onStart?: () => void;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: () => void;
}

/**
 * 剥离 ```jarvis-viz 图表块、代码块与 Markdown 标记，仅保留适合自然朗读的正文。
 */
export function stripForSpeech(raw: string): string {
  return raw
    .replace(/```jarvis-viz[\s\S]*?```/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' 代码内容已略过 ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\|/g, ' ')
    .replace(/^[\s:-]+$/gm, '')
    .replace(/\n{2,}/g, '。')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ttsPlayer = {
  speak(text: string, options: SpeakOptions = {}): boolean {
    const cleaned = stripForSpeech(text);
    if (cleaned.length === 0) {
      options.onDone?.();
      return false;
    }

    Speech.stop();
    Speech.speak(cleaned, {
      language: options.language ?? 'zh-CN',
      rate: options.rate ?? 1.0,
      onStart: options.onStart,
      onDone: options.onDone,
      onStopped: options.onStopped,
      onError: options.onError,
    });
    return true;
  },

  async stop(): Promise<void> {
    await Speech.stop();
  },

  async isSpeaking(): Promise<boolean> {
    return Speech.isSpeakingAsync();
  },
};
