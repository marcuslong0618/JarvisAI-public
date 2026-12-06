import * as FileSystem from 'expo-file-system/legacy';
import { getSecureKeyStore } from '@/services/security/apiKeyStore';
import { useProviderStore } from '@/stores/providerStore';
import { redact } from '@/utils/redact';

/**
 * JVA-01：OpenAI 兼容语音转文字（STT）客户端。
 *
 * 安全边界：
 * - Bearer 密钥只写入请求头，绝不进入 URL、日志或错误文本；
 * - 全程透传 AbortSignal，支持立即打断取消。
 */

export interface SttTarget {
  providerId: string;
  providerName: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface TranscribeAudioParams {
  audioUri: string;
  baseUrl: string;
  apiKey: string;
  model?: string;
  language?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export class SttRequestError extends Error {
  constructor(
    message: string,
    readonly code: 'not_configured' | 'unauthorized' | 'aborted' | 'network' | 'server' | 'empty',
  ) {
    super(message);
    this.name = 'SttRequestError';
  }
}

export function buildTranscriptionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) {
    return `${trimmed}/audio/transcriptions`;
  }
  return `${trimmed}/v1/audio/transcriptions`;
}

export async function resolveSttTarget(
  preferredProviderId: string | null,
  preferredModel: string,
): Promise<SttTarget | null> {
  const { providers } = useProviderStore.getState();
  const keyStore = await getSecureKeyStore();

  const candidates = preferredProviderId
    ? providers.filter((p) => p.id === preferredProviderId && p.enabled)
    : providers.filter((p) => p.enabled);

  for (const provider of candidates) {
    const key = await keyStore.readApiKey(provider.id).catch(() => null);
    if (key && key.trim().length > 0 && provider.baseUrl.trim().length > 0) {
      return {
        providerId: provider.id,
        providerName: provider.name,
        baseUrl: provider.baseUrl.trim(),
        apiKey: key.trim(),
        model: preferredModel.trim() || 'whisper-1',
      };
    }
  }
  return null;
}

export async function transcribeAudio(params: TranscribeAudioParams): Promise<string> {
  if (params.signal?.aborted) {
    throw new SttRequestError('语音识别已取消。', 'aborted');
  }
  if (!params.baseUrl.trim() || !params.apiKey.trim()) {
    throw new SttRequestError('未配置可用的语音转文字（STT）服务商或 API Key。', 'not_configured');
  }

  const url = buildTranscriptionsUrl(params.baseUrl);
  const model = params.model?.trim() || 'whisper-1';
  const headers: Record<string, string> = {};
  Object.defineProperty(headers, 'Authorization', {
    value: `Bearer ${params.apiKey}`,
    enumerable: true,
    writable: true,
    configurable: true,
  });

  // 真实设备（Expo Go / RN 0.88）优先使用原生 FileSystem.createUploadTask，
  // 避免 fetch(FormData) 抛出 Unsupported FormDataPart implementation。
  if (!params.fetchImpl && typeof FileSystem.createUploadTask === 'function') {
    const task = FileSystem.createUploadTask(url, params.audioUri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: 'audio/m4a',
      headers,
      parameters: {
        model,
        ...(params.language ? { language: params.language } : {}),
      },
    });
    const onAbort = () => {
      void task.cancelAsync().catch(() => undefined);
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });

    let uploadRes: FileSystem.FileSystemUploadResult | undefined | null;
    try {
      uploadRes = await task.uploadAsync();
    } catch (error) {
      if (params.signal?.aborted) {
        throw new SttRequestError('语音识别已取消。', 'aborted');
      }
      const msg = error instanceof Error ? redact(error.message) : '网络异常';
      throw new SttRequestError(`语音识别网络请求失败：${msg}`, 'network');
    } finally {
      params.signal?.removeEventListener('abort', onAbort);
    }

    if (params.signal?.aborted || !uploadRes) {
      throw new SttRequestError('语音识别已取消。', 'aborted');
    }
    if (uploadRes.status === 401 || uploadRes.status === 403) {
      throw new SttRequestError('语音转文字服务鉴权失败，请检查所选服务商的 API Key。', 'unauthorized');
    }
    if (uploadRes.status < 200 || uploadRes.status >= 300) {
      throw new SttRequestError(
        `语音转文字服务返回异常（HTTP ${uploadRes.status}），请确认所选服务商支持 /audio/transcriptions。`,
        'server',
      );
    }
    let parsed: { text?: unknown } | null = null;
    try {
      parsed = JSON.parse(uploadRes.body) as { text?: unknown };
    } catch {
      throw new SttRequestError('语音识别返回了无法解析的响应。', 'server');
    }
    const recognized = typeof parsed?.text === 'string' ? parsed.text.trim() : '';
    if (recognized.length === 0) {
      throw new SttRequestError('未识别到有效语音内容。', 'empty');
    }
    return recognized;
  }

  const form = new FormData();
  const fileName = params.audioUri.split('/').pop() || 'voice.m4a';
  form.append('file', {
    uri: params.audioUri,
    name: fileName,
    type: 'audio/m4a',
  } as unknown as Blob);
  form.append('model', model);
  if (params.language) {
    form.append('language', params.language);
  }

  const doFetch = params.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(url, {
      method: 'POST',
      headers,
      body: form,
      signal: params.signal,
    });
  } catch (error) {
    if (params.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new SttRequestError('语音识别已取消。', 'aborted');
    }
    const msg = error instanceof Error ? redact(error.message) : '网络异常';
    throw new SttRequestError(`语音识别网络请求失败：${msg}`, 'network');
  }

  if (response.status === 401 || response.status === 403) {
    throw new SttRequestError('语音转文字服务鉴权失败，请检查所选服务商的 API Key。', 'unauthorized');
  }
  if (!response.ok) {
    throw new SttRequestError(
      `语音转文字服务返回异常（HTTP ${response.status}），请确认所选服务商支持 /audio/transcriptions。`,
      'server',
    );
  }

  let data: { text?: unknown } | null = null;
  try {
    data = (await response.json()) as { text?: unknown };
  } catch {
    throw new SttRequestError('语音识别返回了无法解析的响应。', 'server');
  }

  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  if (text.length === 0) {
    throw new SttRequestError('未识别到有效语音内容。', 'empty');
  }
  return text;
}
