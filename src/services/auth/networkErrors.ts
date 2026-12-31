import { redact } from '@/utils/redact';

export const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [300, 800];

const TLS_RESET_RE =
  /SSLHandshakeException|Connection reset by peer|handshake|TLS|SSL|CERT_|ERR_SSL|ECONNRESET|EPIPE/i;

const TIMEOUT_RE = /TimeoutError|timed?\s*out|ETIMEDOUT|timeout/i;

const GENERIC_NETWORK_RE =
  /Network request failed|Failed to fetch|Load failed|Unable to resolve host|UnknownHostException|ConnectException|SocketException|SocketTimeoutException|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|No address associated with hostname/i;

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractRawMessage(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name ? `${error.name}: ` : ''}${error.message || ''}`.trim();
  }
  return String(error ?? '').trim();
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  const msg = extractRawMessage(error);
  return /\bAbortError\b|aborted/i.test(msg) && !TIMEOUT_RE.test(msg);
}

/**
 * 判断异常是否属于未收到服务端响应前的连接/TLS 握手抖动（可安全短退避重试）。
 */
export function isRetryableNetworkError(error: unknown): boolean {
  if (isAbortError(error)) {
    return false;
  }
  const msg = extractRawMessage(error);
  return TLS_RESET_RE.test(msg) || TIMEOUT_RE.test(msg) || GENERIC_NETWORK_RE.test(msg);
}

/**
 * 将底层 Java / OkHttp / React Native / Fetch 裸报错映射为易懂的中文提示，避免暴露堆栈与类名。
 */
export function mapNetworkErrorMessage(error: unknown): string {
  if (isAbortError(error)) {
    return '请求已取消。';
  }
  const msg = extractRawMessage(error);
  if (TLS_RESET_RE.test(msg)) {
    return '网络连接波动，TLS 握手被运营商中断，请重试或切换 Wi-Fi / 4G 网络。';
  }
  if (TIMEOUT_RE.test(msg)) {
    return '网络请求超时，请检查当前网络状态后重试。';
  }
  if (GENERIC_NETWORK_RE.test(msg)) {
    return '网络连接异常，请检查 Wi-Fi 或移动网络后重试。';
  }
  const cleaned = redact(msg);
  if (
    !cleaned ||
    /Exception|Error:|java\.|javax\.|okhttp|TypeError/i.test(cleaned)
  ) {
    return '网络连接异常，请稍后重试或切换网络。';
  }
  return `无法连接服务器：${cleaned.slice(0, 120)}`;
}

export interface FetchWithRetryOptions {
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableHttpStatus(method: string, status: number): boolean {
  return IDEMPOTENT_METHODS.has(method) && (status === 502 || status === 503 || status === 504);
}

/**
 * 对未收到响应前的连接/TLS 中断以及幂等 GET/HEAD/OPTIONS 请求的 502/503/504 做轻量短退避重试。
 */
export async function fetchWithRetry(
  fetchFn: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init?: RequestInit,
  opts?: FetchWithRetryOptions,
): Promise<Response> {
  const delays = opts?.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = opts?.sleep ?? defaultSleep;
  const method = (init?.method ?? 'GET').toUpperCase();
  const maxAttempts = delays.length + 1;

  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (init?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const response = await fetchFn(url, init);
      if (
        attempt < maxAttempts - 1 &&
        isRetryableHttpStatus(method, response.status)
      ) {
        await sleep(delays[attempt] ?? 300);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (
        attempt < maxAttempts - 1 &&
        !init?.signal?.aborted &&
        isRetryableNetworkError(error)
      ) {
        await sleep(delays[attempt] ?? 300);
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}
