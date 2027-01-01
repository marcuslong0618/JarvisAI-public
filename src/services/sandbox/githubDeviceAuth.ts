/**
 * GitHub OAuth Device Flow 客户端（纯 JS/TS，零后端依赖，零 client_secret）。
 *
 * 仅用于随身编程沙盒本地 git push/pull 授权，与 App 登录 OAuth 相互独立。
 * 授权得到的 access_token 仅写入本机 Keystore / SecureStore 凭证槽位。
 */

export const GITHUB_DEVICE_CLIENT_ID = 'Ov23liXJlBqYTbzlY5pX';
export const GITHUB_DEVICE_SCOPE = 'repo read:user';
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
export const GITHUB_DEVICE_TOKEN_URL = 'https://github.com/login/oauth/access_token';
export const GITHUB_API_USER_URL = 'https://api.github.com/user';

const DEFAULT_POLL_INTERVAL_SECONDS = 5;
const SLOW_DOWN_INCREMENT_SECONDS = 5;
const DEFAULT_EXPIRES_IN_SECONDS = 900;

export interface GitHubDeviceCodeResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresInSeconds: number;
  intervalSeconds: number;
}

export interface GitHubDeviceUser {
  login: string;
  name: string | null;
}

export interface GitHubDevicePollTick {
  status: 'pending' | 'slow_down';
  intervalSeconds: number;
  remainingSeconds: number;
}

export type GitHubDevicePollResult =
  | {
      status: 'authorized';
      accessToken: string;
      tokenType: string;
      scope: string;
    }
  | {
      status: 'denied';
      errorMessage: string;
    }
  | {
      status: 'expired';
      errorMessage: string;
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'error';
      errorMessage: string;
    };

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RequestDeviceCodeOptions {
  clientId?: string;
  scope?: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}

export interface PollDeviceTokenParams {
  deviceCode: string;
  intervalSeconds: number;
  expiresInSeconds: number;
  clientId?: string;
  signal: AbortSignal;
  fetchImpl?: FetchLike;
  sleepImpl?: (ms: number, signal: AbortSignal) => Promise<void>;
  nowImpl?: () => number;
  onTick?: (tick: GitHubDevicePollTick) => void;
}

export interface FetchGitHubUserOptions {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function normalizePositiveInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : fallback;
}

function toFormBody(entries: Record<string, string>): string {
  return Object.entries(entries)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export async function requestGitHubDeviceCode(
  opts: RequestDeviceCodeOptions = {},
): Promise<GitHubDeviceCodeResponse> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const clientId = opts.clientId ?? GITHUB_DEVICE_CLIENT_ID;
  const scope = opts.scope ?? GITHUB_DEVICE_SCOPE;

  const response = await fetchImpl(GITHUB_DEVICE_CODE_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: toFormBody({
      client_id: clientId,
      scope,
    }),
    signal: opts.signal,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const detail =
      typeof data.error_description === 'string' && data.error_description.trim().length > 0
        ? data.error_description.trim()
        : `HTTP ${response.status}`;
    throw new Error(`获取 GitHub 授权码失败：${detail}`);
  }

  const deviceCode = typeof data.device_code === 'string' ? data.device_code.trim() : '';
  const userCode = typeof data.user_code === 'string' ? data.user_code.trim() : '';
  const verificationUri =
    typeof data.verification_uri === 'string' && data.verification_uri.trim().length > 0
      ? data.verification_uri.trim()
      : '';

  if (!deviceCode || !userCode || !verificationUri) {
    throw new Error('GitHub Device Flow 响应缺少必要字段（device_code / user_code / verification_uri）。');
  }

  return {
    deviceCode,
    userCode,
    verificationUri,
    expiresInSeconds: normalizePositiveInt(data.expires_in, DEFAULT_EXPIRES_IN_SECONDS),
    intervalSeconds: normalizePositiveInt(data.interval, DEFAULT_POLL_INTERVAL_SECONDS),
  };
}

export async function pollGitHubDeviceToken(
  params: PollDeviceTokenParams,
): Promise<GitHubDevicePollResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const sleepImpl = params.sleepImpl ?? defaultSleep;
  const nowImpl = params.nowImpl ?? Date.now;
  const clientId = params.clientId ?? GITHUB_DEVICE_CLIENT_ID;

  let intervalSeconds = normalizePositiveInt(params.intervalSeconds, DEFAULT_POLL_INTERVAL_SECONDS);
  const expiresInSeconds = normalizePositiveInt(params.expiresInSeconds, DEFAULT_EXPIRES_IN_SECONDS);
  const deadlineMs = nowImpl() + expiresInSeconds * 1000;

  while (!params.signal.aborted) {
    const remainingBeforeWait = Math.max(0, Math.ceil((deadlineMs - nowImpl()) / 1000));
    if (remainingBeforeWait <= 0) {
      return {
        status: 'expired',
        errorMessage: '授权码已过期，请重新发起网页授权。',
      };
    }

    await sleepImpl(intervalSeconds * 1000, params.signal);
    if (params.signal.aborted) {
      return { status: 'cancelled' };
    }

    if (nowImpl() >= deadlineMs) {
      return {
        status: 'expired',
        errorMessage: '授权码已过期，请重新发起网页授权。',
      };
    }

    let response: Response;
    try {
      response = await fetchImpl(GITHUB_DEVICE_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: toFormBody({
          client_id: clientId,
          device_code: params.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }),
        signal: params.signal,
      });
    } catch (err) {
      if (params.signal.aborted || isAbortError(err)) {
        return { status: 'cancelled' };
      }
      const msg = err instanceof Error ? err.message : '网络请求失败';
      return {
        status: 'error',
        errorMessage: `轮询 GitHub 授权状态失败：${msg}`,
      };
    }

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const accessToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
    if (response.ok && accessToken.length > 0) {
      return {
        status: 'authorized',
        accessToken,
        tokenType: typeof data.token_type === 'string' ? data.token_type : 'bearer',
        scope: typeof data.scope === 'string' ? data.scope : '',
      };
    }

    const errorCode = typeof data.error === 'string' ? data.error.trim() : '';
    const remainingSeconds = Math.max(0, Math.ceil((deadlineMs - nowImpl()) / 1000));

    if (errorCode === 'authorization_pending') {
      params.onTick?.({
        status: 'pending',
        intervalSeconds,
        remainingSeconds,
      });
      continue;
    }

    if (errorCode === 'slow_down') {
      const serverInterval = Number(data.interval);
      intervalSeconds =
        Number.isFinite(serverInterval) && serverInterval > intervalSeconds
          ? Math.ceil(serverInterval)
          : intervalSeconds + SLOW_DOWN_INCREMENT_SECONDS;
      params.onTick?.({
        status: 'slow_down',
        intervalSeconds,
        remainingSeconds,
      });
      continue;
    }

    if (errorCode === 'expired_token') {
      return {
        status: 'expired',
        errorMessage: '授权码已过期，请重新发起网页授权。',
      };
    }

    if (errorCode === 'access_denied') {
      return {
        status: 'denied',
        errorMessage: '你已在 GitHub 页面取消或拒绝了本次授权。',
      };
    }

    if (!response.ok || errorCode.length > 0) {
      const desc =
        typeof data.error_description === 'string' && data.error_description.trim().length > 0
          ? data.error_description.trim()
          : errorCode || `HTTP ${response.status}`;
      return {
        status: 'error',
        errorMessage: `GitHub 授权失败：${desc}`,
      };
    }
  }

  return { status: 'cancelled' };
}

export async function fetchGitHubAuthenticatedUser(
  accessToken: string,
  opts: FetchGitHubUserOptions = {},
): Promise<GitHubDeviceUser | null> {
  const trimmed = accessToken.trim();
  if (!trimmed) {
    return null;
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(GITHUB_API_USER_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: opts.signal,
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || typeof data.login !== 'string' || data.login.trim().length === 0) {
      return null;
    }
    return {
      login: data.login.trim(),
      name: typeof data.name === 'string' && data.name.trim().length > 0 ? data.name.trim() : null,
    };
  } catch {
    return null;
  }
}
