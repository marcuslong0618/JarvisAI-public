import type { AudioRecorder } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * JVA-01：基于 expo-audio 的录音封装（Expo Go 原生托管，支持音量分贝回调与临时文件清理）。
 */

export interface RecordingResult {
  uri: string;
  durationMs: number;
}

export type MeteringCallback = (db: number) => void;

export interface StartRecordingResult {
  ok: boolean;
  error?: string;
}

export async function cleanupAudioFile(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // best effort cleanup
  }
}

export class VoiceRecorder {
  private recorder: AudioRecorder | null = null;
  private meteringTimer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;

  get isRecording(): boolean {
    return this.recorder !== null;
  }

  private clearMetering(): void {
    if (this.meteringTimer !== null) {
      clearInterval(this.meteringTimer);
      this.meteringTimer = null;
    }
  }

  async start(onMetering?: MeteringCallback): Promise<StartRecordingResult> {
    if (this.recorder !== null) {
      await this.cancel();
    }

    try {
      // Lazy-load expo-audio so Jest / non-recording screens never evaluate ExpoAudio's top-level native prototype patch at import time.
      const { AudioModule, RecordingPresets } = require('expo-audio') as typeof import('expo-audio');
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        return {
          ok: false,
          error: '未获得麦克风权限，请在系统设置中允许访问麦克风后重试。',
        };
      }

      await AudioModule.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      const recorder = new AudioModule.AudioRecorder({
        ...RecordingPresets.HIGH_QUALITY,
        isMeteringEnabled: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      this.recorder = recorder;
      this.startedAt = Date.now();

      if (onMetering) {
        this.meteringTimer = setInterval(() => {
          if (!this.recorder) return;
          try {
            const st = this.recorder.getStatus();
            if (typeof st.metering === 'number' && Number.isFinite(st.metering)) {
              onMetering(st.metering);
            }
          } catch {
            // ignore transient metering read errors
          }
        }, 100);
      }

      return { ok: true };
    } catch {
      this.clearMetering();
      this.recorder = null;
      return {
        ok: false,
        error: '无法启动麦克风录音，请稍后重试。',
      };
    }
  }

  async stop(): Promise<RecordingResult | null> {
    this.clearMetering();
    const rec = this.recorder;
    this.recorder = null;
    if (!rec) return null;

    const elapsed = Math.max(0, Date.now() - this.startedAt);
    try {
      const { AudioModule } = require('expo-audio') as typeof import('expo-audio');
      const status = rec.getStatus();
      await rec.stop();
      const uri = rec.uri ?? status.url ?? null;
      await AudioModule.setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => undefined);
      if (!uri) return null;
      const durationMs =
        typeof status.durationMillis === 'number' && status.durationMillis > 0
          ? status.durationMillis
          : elapsed;
      return { uri, durationMs };
    } catch {
      return null;
    }
  }

  async cancel(): Promise<void> {
    const res = await this.stop();
    if (res?.uri) {
      await cleanupAudioFile(res.uri);
    }
  }
}
