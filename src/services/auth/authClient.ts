import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import {
  createSseParser,
} from '@/services/providers/sseParser';
import {
  normalizeToolCalls,
  type AdapterMessage,
  type AdapterToolCall,
  type ChatCompletionResult,
  type UsageStats,
} from '@/services/providers/openAICompatibleAdapter';
import type { OpenAIToolDefinition } from '@/types/tools';
import type { SecureKeyValueStore } from '@/services/security/apiKeyStore';
import { ensureValidDeviceFingerprint } from '@/services/auth/deviceFingerprint';
import { useProviderStore } from '@/stores/providerStore';
import { redact } from '@/utils/redact';
import {
  DEFAULT_RETRY_DELAYS_MS,
  fetchWithRetry,
  mapNetworkErrorMessage,
} from '@/services/auth/networkErrors';

/**
 * JarvisHub 云端账户与网关客户端（100% Expo Go 兼容）。
 *
 * - Token 与会话凭据仅通过 `expo-secure-store` 持久化，绝不写入日志或 SQLite；
 * - 支持用户自定义云端服务器地址（默认读取 `EXPO_PUBLIC_JARVISHUB_URL` 或官方地址）；
 * - 支持 401 自动无感续签（single-flight `/v1/auth/refresh`）；
 * - 支持 `/v1/chat/completions` 流式对话，并在 402 `insufficient_credits` 时返回结构化引导。
 */

export const CLOUD_PROVIDER_ID = 'jarvishub-cloud';
export const CLOUD_MODEL_PREFIX = 'cloud:';

export const DEFAULT_JARVISHUB_URL =
  ((typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_JARVISHUB_URL) || '').trim() ||
  'https://api.trumpcard.cn';

const ACCESS_TOKEN_KEY = 'jarvis.auth.accessToken';
const REFRESH_TOKEN_KEY = 'jarvis.auth.refreshToken';
const CLOUD_BASE_URL_KEY = 'jarvis.cloud.baseUrl';
const CLOUD_SELECTED_MODEL_KEY = 'jarvis.cloud.selectedModel';

export function toCloudModelId(apiModelId: string): string {
  return apiModelId.startsWith(CLOUD_MODEL_PREFIX)
    ? apiModelId
    : `${CLOUD_MODEL_PREFIX}${apiModelId}`;
}

export function fromCloudModelId(modelId: string): string {
  return modelId.startsWith(CLOUD_MODEL_PREFIX)
    ? modelId.slice(CLOUD_MODEL_PREFIX.length)
    : modelId;
}

export function isCloudModelId(modelId: string | null | undefined): boolean {
  return typeof modelId === 'string' && modelId.startsWith(CLOUD_MODEL_PREFIX);
}

// ------------------------------------------------------------------ 5-tier membership

export type MembershipTier =
  | 'member'
  | 'beta'
  | 'afdian'
  | 'shareholder'
  | 'partner'
  | (string & {});

export const MEMBERSHIP_TIER_LABELS: Record<string, string> = {
  member: '普通会员',
  beta: '内测专属',
  afdian: '爱发电付费用户',
  shareholder: '核心股东',
  partner: '合作商',
};

export function resolveMembershipTierLabel(
  tier?: string | null,
  explicitLabel?: string | null,
): string {
  const trimmedLabel = explicitLabel?.trim();
  if (trimmedLabel) {
    return trimmedLabel;
  }
  if (tier && MEMBERSHIP_TIER_LABELS[tier]) {
    return MEMBERSHIP_TIER_LABELS[tier];
  }
  return '普通会员';
}

export function isHighlightedMembershipTier(tier?: string | null): boolean {
  return typeof tier === 'string' && tier.trim().length > 0 && tier !== 'member';
}

// ------------------------------------------------------------------ legacy compatible types

export type AuthUser = {
  id: string;
  name: string;
  email: string | null;
  role: 'owner' | 'admin' | 'member';
  canAccessAdmin?: boolean;
  adminRole?: string | null;
  createdAt: string;
};

export type RegisterInput = {
  name: string;
  email: string;
  password: string;
  otpCode?: string;
};

export type LoginInput = {
  email: string;
  password?: string;
  otpCode?: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string | null;
  user: AuthUser;
};

export type UserListPage = {
  items: AuthUser[];
  nextCursor: string | null;
};

export type AuthErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'INSUFFICIENT_CREDITS'
  | 'NETWORK'
  | 'UNKNOWN';

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message: string,
    public readonly httpStatus: number | null = null,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface InsufficientCreditsGuidance {
  code: 'insufficient_credits';
  title: string;
  message: string;
  actions: readonly ['去兑换充值', '切回本地自带 Key'];
}

export class CloudInsufficientCreditsError extends AuthError {
  readonly guidance: InsufficientCreditsGuidance;

  constructor(message?: string) {
    const friendly =
      message && message.trim().length > 0
        ? message.trim()
        : '云端积分不足，请前往「账户与额度」兑换充值，或切回本地自带 Key 继续使用。';
    super('INSUFFICIENT_CREDITS', friendly, 402);
    this.name = 'CloudInsufficientCreditsError';
    this.guidance = {
      code: 'insufficient_credits',
      title: '云端积分不足',
      message: friendly,
      actions: ['去兑换充值', '切回本地自带 Key'],
    };
  }
}

// ------------------------------------------------------------------ JarvisHub API contracts

export type OtpPurpose = 'register' | 'login' | 'reset' | 'delete';

export interface CloudSendOtpResponse {
  sent: boolean;
  email: string;
  purpose: string;
  cooldown_seconds: number;
  expires_in_seconds: number;
  dev_code?: string;
}

export interface CloudQuota {
  user_id: string;
  email: string;
  nickname: string;
  status: string;
  membership_tier?: MembershipTier;
  membership_tier_label?: string;
  can_access_admin?: boolean;
  admin_role?: string;
  balance_credits: number;
  total_used_credits: number;
  signup_bonus_claimed: boolean;
  created_at: string;
}

export interface CloudLedgerItem {
  id: string;
  delta_credits: number;
  balance_after: number;
  kind: string;
  kind_label: string;
  ref_id: string;
  model_id: string;
  note: string;
  created_at: string;
}

export interface CloudLedgerResponse {
  items: CloudLedgerItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CloudRedeemResponse {
  redeemed_credits: number;
  balance_credits: number;
  code: string;
}

export interface CloudModel {
  id: string;
  display_name: string;
  tier: string;
  credits_per_1k_input: number;
  credits_per_1k_output: number;
  description: string;
}

export type CloudSyncNamespace = 'preferences' | 'models_meta' | 'jme_delta' | 'nodes';

export interface CloudSyncRecordInput {
  record_key: string;
  payload: Record<string, unknown>;
  deleted?: boolean;
}

export interface CloudSyncRecord {
  record_key: string;
  payload: Record<string, unknown>;
  seq: number;
  deleted: boolean;
  updated_at: string;
}

export interface CloudSyncResponse {
  namespace?: CloudSyncNamespace | string;
  synced?: boolean;
  applied?: number;
  last_sync_at?: string;
  latest_seq: number;
  records?: CloudSyncRecord[];
}

export interface CloudSessionSnapshot {
  hydrated: boolean;
  /** 正在从本地安全存储还原登录态（期间 UI 不得闪烁「未登录」）。 */
  authHydrating?: boolean;
  loggedIn: boolean;
  baseUrl: string;
  quota: CloudQuota | null;
  models: readonly CloudModel[];
  selectedModelId: string | null;
  lastSyncAt: string | null;
}

export type FeedbackCategory = 'bug' | 'suggestion' | 'account' | 'other';

export interface FeedbackClientMeta {
  app_version?: string;
  ota_version?: string;
  platform?: string;
  os_version?: string;
  device_model?: string;
}

export interface SubmitFeedbackInput {
  category: FeedbackCategory;
  content: string;
  contact?: string;
  client_meta?: FeedbackClientMeta;
}

export interface SubmitFeedbackResponse {
  id: string;
  category: FeedbackCategory;
  status: string;
  created_at: string;
}

export interface CloudChatStreamRequest {
  model: string;
  messages: readonly AdapterMessage[];
  temperature?: number | null;
  maxTokens?: number | null;
  reasoningEffort?: 'low' | 'medium' | 'high';
  tools?: readonly OpenAIToolDefinition[];
  toolChoice?: 'auto' | 'none';
}

export interface CloudChatStreamOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CloudChatStreamHandlers {
  onDelta: (chunk: string) => void;
}

// ------------------------------------------------------------------ Helpers

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return DEFAULT_JARVISHUB_URL;
  }
  return trimmed;
}

async function getDefaultSecureStore(): Promise<SecureKeyValueStore> {
  const mod = await import('expo-secure-store');
  return mod as unknown as SecureKeyValueStore;
}

function mapAdminRoleToLegacyRole(adminRole?: string): AuthUser['role'] {
  if (adminRole === 'super_admin') return 'owner';
  if (adminRole === 'ops_admin' || adminRole === 'partner') return 'admin';
  return 'member';
}

export function canUserAccessAdmin(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (user.canAccessAdmin === true) return true;
  if (user.adminRole === 'super_admin' || user.adminRole === 'ops_admin') return true;
  return user.role === 'owner' || user.role === 'admin';
}

export function formatAdminRoleLabel(adminRole?: string | null, legacyRole?: AuthUser['role']): string {
  if (adminRole === 'super_admin' || legacyRole === 'owner') return '超级管理员 (super_admin)';
  if (adminRole === 'ops_admin' || legacyRole === 'admin') return '运维管理员 (ops_admin)';
  return '普通成员';
}

function quotaToAuthUser(quota: CloudQuota): AuthUser {
  const canAccess =
    quota.can_access_admin === true ||
    quota.admin_role === 'super_admin' ||
    quota.admin_role === 'ops_admin';
  return {
    id: quota.user_id,
    name: quota.nickname || quota.email.split('@')[0] || 'Jarvis 用户',
    email: quota.email,
    role: mapAdminRoleToLegacyRole(quota.admin_role),
    canAccessAdmin: canAccess,
    adminRole: quota.admin_role ?? null,
    createdAt: quota.created_at,
  };
}

function normalizeUsage(raw: unknown): UsageStats | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const usage = raw as Record<string, unknown>;
  const promptDetails = usage.prompt_tokens_details as Record<string, unknown> | undefined;
  const completionDetails = usage.completion_tokens_details as
    | Record<string, unknown>
    | undefined;
  const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
  };
  return {
    inputTokens: num(usage.prompt_tokens),
    outputTokens: num(usage.completion_tokens),
    cachedInputTokens: num(promptDetails?.cached_tokens),
    reasoningTokens: num(completionDetails?.reasoning_tokens),
  };
}

function parseApiErrorPayload(
  status: number,
  bodyText: string,
): { code: string; message: string } {
  let code = `http_${status}`;
  let message = `请求失败（HTTP ${status}）`;
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const detail = parsed.detail as Record<string, unknown> | string | undefined;
    const errObj = parsed.error as Record<string, unknown> | undefined;
    if (typeof errObj === 'object' && errObj !== null) {
      if (typeof errObj.code === 'string' && errObj.code.length > 0) {
        code = errObj.code;
      }
      if (typeof errObj.message === 'string' && errObj.message.length > 0) {
        message = errObj.message;
      }
    } else if (typeof detail === 'object' && detail !== null) {
      if (typeof detail.code === 'string' && detail.code.length > 0) {
        code = detail.code;
      }
      if (typeof detail.message === 'string' && detail.message.length > 0) {
        message = detail.message;
      }
    } else if (typeof detail === 'string' && detail.length > 0) {
      message = detail;
    } else if (typeof parsed.message === 'string' && parsed.message.length > 0) {
      message = parsed.message;
    }
    if (typeof parsed.code === 'string' && parsed.code.length > 0) {
      code = parsed.code;
    }
  } catch {
    if (bodyText.trim().length > 0) {
      message = bodyText.trim().slice(0, 200);
    }
  }
  return { code, message: redact(message) };
}

export type EmailCodePurpose = 'login' | 'reset_password';

export interface CloudEmailCodeSendResponse {
  sent: boolean;
  purpose: EmailCodePurpose;
  cooldown_seconds: number;
  expires_in_seconds: number;
  message: string;
  dev_code?: string;
}

export interface CloudPasswordResetResponse {
  reset: boolean;
  sessions_revoked: boolean;
  message: string;
}

export interface CloudPasswordChangeResponse {
  changed: boolean;
  sessions_revoked: boolean;
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: CloudQuota;
}

const BACKEND_ERROR_MESSAGES: Record<string, string> = {
  otp_cooldown: '发送过于频繁，请稍后再试。',
  otp_rate_limited: '发送次数过多，请稍后再试。',
  otp_expired: '验证码已过期，请重新获取。',
  otp_mismatch: '验证码错误，请检查后重试。',
  otp_max_attempts: '验证码试错次数过多，请重新获取。',
  otp_not_found: '请先获取邮箱验证码。',
  otp_already_used: '验证码已失效，请重新获取。',
  invalid_otp: '请输入 6 位数字邮箱验证码。',
  password_unchanged: '新密码不能与当前密码相同。',
  weak_password: '密码长度至少需要 8 位。',
  invalid_password: '当前密码不正确。',
  invalid_credentials: '账号未注册或凭据错误。',
  user_banned: '该账号已被停用，请联系管理员。',
  login_rate_limited: '登录尝试过于频繁，请稍后再试。',
  daily_otp_cap_reached: '今日验证码发送已达上限，请明日再试。',
};

function mapHttpToAuthError(status: number, code: string, message: string): AuthError {
  if (status === 402 || code === 'insufficient_credits') {
    return new CloudInsufficientCreditsError(message);
  }
  const cleanCode = (code || '').trim().toLowerCase();
  const mappedMsg =
    (message && !/^请求失败（HTTP \d+）$/.test(message) ? message : null) ??
    BACKEND_ERROR_MESSAGES[cleanCode] ??
    message;

  if (status === 401) {
    return new AuthError(
      'UNAUTHORIZED',
      mappedMsg || BACKEND_ERROR_MESSAGES[cleanCode] || '登录已失效，请重新登录。',
      status,
    );
  }
  if (status === 403) {
    return new AuthError(
      'FORBIDDEN',
      mappedMsg || BACKEND_ERROR_MESSAGES[cleanCode] || '没有权限执行该操作。',
      status,
    );
  }
  if (status === 409) {
    return new AuthError(
      'CONFLICT',
      mappedMsg || BACKEND_ERROR_MESSAGES[cleanCode] || '账号已存在或状态冲突。',
      status,
    );
  }
  return new AuthError(
    'UNKNOWN',
    BACKEND_ERROR_MESSAGES[cleanCode] && /^请求失败（HTTP \d+）$/.test(message)
      ? BACKEND_ERROR_MESSAGES[cleanCode]!
      : mappedMsg || BACKEND_ERROR_MESSAGES[cleanCode] || `请求失败（HTTP ${status}）`,
    status,
  );
}

// ------------------------------------------------------------------ Client Implementation

export interface JarvisHubClientOptions {
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  store?: SecureKeyValueStore;
  initialBaseUrl?: string;
  retryDelaysMs?: readonly number[];
}

function isDefinitiveRefreshInvalidation(error: unknown): boolean {
  if (!(error instanceof AuthError)) {
    return false;
  }
  return (
    error.httpStatus === 401 ||
    error.httpStatus === 403 ||
    error.code === 'UNAUTHORIZED' ||
    error.code === 'FORBIDDEN'
  );
}

export class JarvisHubClient {
  private readonly fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly retryDelaysMs: readonly number[];
  private storeOverride?: SecureKeyValueStore;
  private hydrateInFlight: Promise<CloudSessionSnapshot> | null = null;
  private refreshInFlight: Promise<string | null> | null = null;
  private lastRefreshTransientError: AuthError | null = null;
  private listeners = new Set<() => void>();

  private snapshot: CloudSessionSnapshot;

  constructor(options: JarvisHubClientOptions = {}) {
    this.fetchImpl = options.fetchImpl;
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.storeOverride = options.store;
    this.snapshot = {
      hydrated: false,
      authHydrating: true,
      loggedIn: false,
      baseUrl: normalizeBaseUrl(options.initialBaseUrl ?? DEFAULT_JARVISHUB_URL),
      quota: null,
      models: [],
      selectedModelId: null,
      lastSyncAt: null,
    };
  }

  private async getStore(): Promise<SecureKeyValueStore> {
    if (this.storeOverride !== undefined) {
      return this.storeOverride;
    }
    this.storeOverride = await getDefaultSecureStore();
    return this.storeOverride;
  }

  private resolveFetch(url: string, init?: RequestInit): Promise<Response> {
    const baseFetch =
      this.fetchImpl !== undefined
        ? this.fetchImpl
        : (u: string, i?: RequestInit) => globalThis.fetch(u, i);
    return fetchWithRetry(baseFetch, url, init, {
      retryDelaysMs: this.retryDelaysMs,
    });
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private setSnapshot(patch: Partial<CloudSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CloudSessionSnapshot => {
    return this.snapshot;
  };

  getBaseUrl(): string {
    return this.snapshot.baseUrl;
  }

  async setBaseUrl(rawUrl: string): Promise<string> {
    const normalized = normalizeBaseUrl(rawUrl);
    const store = await this.getStore();
    await store.setItemAsync(CLOUD_BASE_URL_KEY, normalized);
    this.setSnapshot({ baseUrl: normalized });
    return normalized;
  }

  async setSelectedModelId(modelId: string | null): Promise<void> {
    const store = await this.getStore();
    if (modelId && modelId.trim().length > 0) {
      await store.setItemAsync(CLOUD_SELECTED_MODEL_KEY, modelId.trim());
      this.setSnapshot({ selectedModelId: modelId.trim() });
    } else {
      await store.deleteItemAsync(CLOUD_SELECTED_MODEL_KEY).catch(() => undefined);
      this.setSnapshot({ selectedModelId: null });
    }
  }

  private async saveTokens(accessToken: string, refreshToken?: string | null): Promise<void> {
    const store = await this.getStore();
    await store.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken && refreshToken.trim().length > 0) {
      await store.setItemAsync(REFRESH_TOKEN_KEY, refreshToken.trim());
    }
  }

  private async clearTokens(): Promise<void> {
    const store = await this.getStore();
    await store.deleteItemAsync(ACCESS_TOKEN_KEY).catch(() => undefined);
    await store.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => undefined);
  }

  async getAccessToken(): Promise<string | null> {
    const store = await this.getStore();
    return store.getItemAsync(ACCESS_TOKEN_KEY).catch(() => null);
  }

  async getRefreshToken(): Promise<string | null> {
    const store = await this.getStore();
    return store.getItemAsync(REFRESH_TOKEN_KEY).catch(() => null);
  }

  async hydrate(): Promise<CloudSessionSnapshot> {
    if (this.hydrateInFlight !== null) {
      return this.hydrateInFlight;
    }
    this.hydrateInFlight = (async () => {
      if (!this.snapshot.hydrated) {
        this.setSnapshot({ authHydrating: true });
      }
      const store = await this.getStore();
      const [savedUrl, savedModel, accessToken, refreshToken] = await Promise.all([
        store.getItemAsync(CLOUD_BASE_URL_KEY).catch(() => null),
        store.getItemAsync(CLOUD_SELECTED_MODEL_KEY).catch(() => null),
        store.getItemAsync(ACCESS_TOKEN_KEY).catch(() => null),
        store.getItemAsync(REFRESH_TOKEN_KEY).catch(() => null),
      ]);

      const normalizedSavedUrl = savedUrl ? normalizeBaseUrl(savedUrl) : null;
      const baseUrl =
        normalizedSavedUrl &&
        normalizedSavedUrl !== 'https://hub.trumpcard.cn' &&
        normalizedSavedUrl !== 'http://hub.trumpcard.cn'
          ? normalizedSavedUrl
          : this.snapshot.baseUrl;
      const selectedModelId = savedModel?.trim() || null;

      if (!accessToken && !refreshToken) {
        useProviderStore.getState().clearCloudModels();
        this.setSnapshot({
          hydrated: true,
          authHydrating: false,
          loggedIn: false,
          baseUrl,
          quota: null,
          models: [],
          selectedModelId,
        });
        return this.snapshot;
      }

      this.setSnapshot({
        hydrated: true,
        authHydrating: false,
        loggedIn: true,
        baseUrl,
        selectedModelId,
      });

      try {
        if (!accessToken && refreshToken) {
          await this.refreshAccessToken();
        }
        if (this.snapshot.loggedIn) {
          await Promise.all([this.getQuota(), this.listCloudModels()]);
        }
      } catch {
        // 网络抖动或超时绝不清空本地登录态；仅服务端明确返回 401/403 时由 refreshAccessToken 退出登录
      }
      return this.snapshot;
    })().finally(() => {
      this.hydrateInFlight = null;
    });
    return this.hydrateInFlight;
  }

  private buildUrl(path: string): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${this.snapshot.baseUrl}${cleanPath}`;
  }

  private async publicJson<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await this.resolveFetch(this.buildUrl(path), {
        ...init,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
    } catch (error) {
      throw new AuthError('NETWORK', mapNetworkErrorMessage(error));
    }

    const text = await response.text();
    if (!response.ok) {
      const parsed = parseApiErrorPayload(response.status, text);
      throw mapHttpToAuthError(response.status, parsed.code, parsed.message);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  /**
   * 单飞无感续签：并发 401 只发起一次 `/v1/auth/refresh`。
   * 仅当服务端明确返回 401/403 确认 Refresh Token 失效时才清空本地登录态；
   * 网络抖动、超时或 5xx 绝不清空本地 Token。
   */
  async refreshAccessToken(): Promise<string | null> {
    if (this.refreshInFlight !== null) {
      return this.refreshInFlight;
    }
    this.lastRefreshTransientError = null;
    this.refreshInFlight = (async () => {
      const refreshToken = await this.getRefreshToken();
      if (!refreshToken) {
        await this.clearTokens();
        useProviderStore.getState().clearCloudModels();
        this.setSnapshot({ loggedIn: false, authHydrating: false, quota: null, models: [] });
        return null;
      }
      try {
        const res = await this.publicJson<{
          access_token: string;
          refresh_token?: string;
        }>('/v1/auth/refresh', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.access_token) {
          throw new AuthError('UNAUTHORIZED', '续签未返回有效令牌', 401);
        }
        await this.saveTokens(res.access_token, res.refresh_token ?? refreshToken);
        this.setSnapshot({ loggedIn: true, authHydrating: false });
        return res.access_token;
      } catch (error) {
        if (isDefinitiveRefreshInvalidation(error)) {
          await this.clearTokens();
          useProviderStore.getState().clearCloudModels();
          this.setSnapshot({ loggedIn: false, authHydrating: false, quota: null, models: [] });
          return null;
        }
        this.lastRefreshTransientError =
          error instanceof AuthError
            ? error
            : new AuthError('NETWORK', mapNetworkErrorMessage(error));
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  private async authedFetch(
    path: string,
    init?: RequestInit,
    allowRetry = true,
  ): Promise<Response> {
    let token = await this.getAccessToken();
    if (!token) {
      const refreshToken = await this.getRefreshToken();
      if (refreshToken && allowRetry) {
        token = await this.refreshAccessToken();
        if (!token && this.lastRefreshTransientError) {
          throw this.lastRefreshTransientError;
        }
      }
    }
    if (!token) {
      throw new AuthError('UNAUTHORIZED', '请先登录 JarvisHub 账号。', 401);
    }

    const doFetch = async (bearer: string): Promise<Response> => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...((init?.headers as Record<string, string> | undefined) ?? {}),
      };
      Object.defineProperty(headers, 'Authorization', {
        value: `Bearer ${bearer}`,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      try {
        return await this.resolveFetch(this.buildUrl(path), {
          ...init,
          headers,
        });
      } catch (error) {
        throw new AuthError('NETWORK', mapNetworkErrorMessage(error));
      }
    };

    let response = await doFetch(token);
    if (response.status === 401 && allowRetry) {
      const nextToken = await this.refreshAccessToken();
      if (nextToken) {
        response = await doFetch(nextToken);
      } else if (this.lastRefreshTransientError) {
        throw this.lastRefreshTransientError;
      }
    }
    return response;
  }

  /**
   * 提交用户反馈（POST /v1/feedback）：已登录自动携带 Bearer Token，未登录同样支持提交。
   */
  async submitFeedback(input: SubmitFeedbackInput): Promise<SubmitFeedbackResponse> {
    const token = await this.getAccessToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (token) {
      Object.defineProperty(headers, 'Authorization', {
        value: `Bearer ${token}`,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return this.publicJson<SubmitFeedbackResponse>('/v1/feedback', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        category: input.category,
        content: input.content.trim(),
        ...(input.contact && input.contact.trim()
          ? { contact: input.contact.trim() }
          : {}),
        ...(input.client_meta ? { client_meta: input.client_meta } : {}),
      }),
    });
  }

  private async authedJson<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await this.authedFetch(path, init, true);
    const text = await response.text();
    if (!response.ok) {
      const parsed = parseApiErrorPayload(response.status, text);
      throw mapHttpToAuthError(response.status, parsed.code, parsed.message);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  // ------------------------------------------------------------------ Auth Endpoints

  async sendOtp(
    email: string,
    purpose: OtpPurpose = 'register',
  ): Promise<CloudSendOtpResponse> {
    return this.publicJson<CloudSendOtpResponse>('/v1/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), purpose }),
    });
  }

  /** 发送 6 位邮箱验证码（用途：login / reset_password）。 */
  async sendEmailCode(
    email: string,
    purpose: EmailCodePurpose,
    turnstileToken?: string,
  ): Promise<CloudEmailCodeSendResponse> {
    return this.publicJson<CloudEmailCodeSendResponse>('/v1/auth/email-code/send', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim(),
        purpose,
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    });
  }

  /** 邮箱验证码登录：与密码登录走完全一致的会话持久化与云端模型同步链路。 */
  async loginWithEmailCode(input: {
    email: string;
    code: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<CloudQuota> {
    const deviceFingerprint = await ensureValidDeviceFingerprint(input.deviceFingerprint);
    const res = await this.publicJson<{
      access_token: string;
      refresh_token?: string;
      user?: CloudQuota;
    }>('/v1/auth/login-code', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email.trim(),
        code: input.code.trim(),
        deviceFingerprint,
        device_fingerprint: deviceFingerprint,
        platform: input.platform ?? 'mobile',
      }),
    });
    await this.saveTokens(res.access_token, res.refresh_token ?? null);
    this.setSnapshot({ hydrated: true, loggedIn: true });
    const [quota] = await Promise.all([
      this.getQuota().catch(() => res.user ?? null),
      this.listCloudModels().catch(() => []),
    ]);
    if (!quota) {
      throw new AuthError('UNKNOWN', '登录成功但无法读取账户额度信息。');
    }
    return quota;
  }

  /** 发起第三方 OAuth 账号绑定（移动端 Deep Link，target 固定为 'app'）。 */
  async startOAuthLink(
    provider: 'github' | 'yaohuo',
  ): Promise<{ authorize_url: string }> {
    return this.authedJson<{ authorize_url: string }>(
      `/v1/auth/oauth/${provider}/link/start`,
      {
        method: 'POST',
        body: JSON.stringify({ target: 'app' }),
      },
    );
  }

  /** 消费一次性 OAuth ticket（60s 原子票据），复用现有登录态持久化与资料刷新链路。 */
  async exchangeOAuthTicket(input: {
    ticket: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<CloudQuota> {
    const cleanTicket = input.ticket.trim();
    if (!cleanTicket) {
      throw new AuthError('UNKNOWN', '缺少有效的 OAuth 授权票据。');
    }
    const deviceFingerprint = await ensureValidDeviceFingerprint(input.deviceFingerprint);
    const resolvedPlatform =
      input.platform ??
      (Platform.OS === 'ios'
        ? 'ios'
        : Platform.OS === 'android'
          ? 'android'
          : 'mobile');
    const res = await this.publicJson<{
      access_token: string;
      refresh_token?: string;
      user?: CloudQuota;
    }>('/v1/auth/oauth/exchange', {
      method: 'POST',
      body: JSON.stringify({
        ticket: cleanTicket,
        device_fingerprint: deviceFingerprint,
        platform: resolvedPlatform,
      }),
    });
    if (!res.access_token) {
      throw new AuthError('UNKNOWN', 'OAuth 授权成功但未返回有效令牌。');
    }
    await this.saveTokens(res.access_token, res.refresh_token ?? null);
    this.setSnapshot({ hydrated: true, loggedIn: true });
    const [quota] = await Promise.all([
      this.getQuota().catch(() => res.user ?? null),
      this.listCloudModels().catch(() => []),
    ]);
    if (!quota) {
      throw new AuthError('UNKNOWN', '登录成功但无法读取账户额度信息。');
    }
    return quota;
  }

  /** 忘记密码重置（校验 reset_password 验证码并吊销所有旧会话）。 */
  async resetPasswordWithEmailCode(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<CloudPasswordResetResponse> {
    return this.publicJson<CloudPasswordResetResponse>('/v1/auth/password/reset', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email.trim(),
        code: input.code.trim(),
        newPassword: input.newPassword,
      }),
    });
  }

  /** 已登录修改密码：吊销其他旧设备会话，并用返回的最新 token 替换当前本地持久化会话。 */
  async changePassword(input: {
    currentPassword: string;
    newPassword: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<CloudPasswordChangeResponse> {
    const res = await this.authedJson<CloudPasswordChangeResponse>(
      '/v1/auth/password/change',
      {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: input.currentPassword,
          newPassword: input.newPassword,
          ...(input.deviceFingerprint
            ? { deviceFingerprint: input.deviceFingerprint }
            : {}),
          platform: input.platform ?? 'mobile',
        }),
      },
    );
    if (res.access_token) {
      await this.saveTokens(res.access_token, res.refresh_token ?? null);
    }
    if (res.user) {
      this.setSnapshot({ hydrated: true, loggedIn: true, quota: res.user });
    }
    return res;
  }

  async registerCloud(input: {
    email: string;
    otp_code: string;
    password: string;
    nickname?: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<CloudQuota> {
    const deviceFingerprint = await ensureValidDeviceFingerprint(input.deviceFingerprint);
    const res = await this.publicJson<{
      access_token: string;
      refresh_token?: string;
      user?: CloudQuota;
    }>('/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email.trim(),
        otp_code: input.otp_code.trim(),
        password: input.password,
        device_fingerprint: deviceFingerprint,
        platform: input.platform ?? Platform.OS,
        ...(input.nickname?.trim() ? { nickname: input.nickname.trim() } : {}),
      }),
    });
    await this.saveTokens(res.access_token, res.refresh_token ?? null);
    this.setSnapshot({ hydrated: true, loggedIn: true });
    const [quota] = await Promise.all([
      this.getQuota().catch(() => res.user ?? null),
      this.listCloudModels().catch(() => []),
    ]);
    if (!quota) {
      throw new AuthError('UNKNOWN', '注册成功但无法读取账户额度信息。');
    }
    return quota;
  }

  async loginCloud(input: {
    email: string;
    password?: string;
    otp_code?: string;
  }): Promise<CloudQuota> {
    const payload: Record<string, string> = {
      email: input.email.trim(),
    };
    if (input.password && input.password.length > 0) {
      payload.password = input.password;
    }
    if (input.otp_code && input.otp_code.trim().length > 0) {
      payload.otp_code = input.otp_code.trim();
    }
    const res = await this.publicJson<{
      access_token: string;
      refresh_token?: string;
      user?: CloudQuota;
    }>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await this.saveTokens(res.access_token, res.refresh_token ?? null);
    this.setSnapshot({ hydrated: true, loggedIn: true });
    const [quota] = await Promise.all([
      this.getQuota().catch(() => res.user ?? null),
      this.listCloudModels().catch(() => []),
    ]);
    if (!quota) {
      throw new AuthError('UNKNOWN', '登录成功但无法读取账户额度信息。');
    }
    return quota;
  }

  async logoutCloud(): Promise<void> {
    const refreshToken = await this.getRefreshToken();
    try {
      await this.publicJson('/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: refreshToken ?? '' }),
      });
    } catch {
      // 即使远端注销失败，本地也必须彻底清理令牌
    }
    await this.clearTokens();
    useProviderStore.getState().clearCloudModels();
    this.setSnapshot({
      loggedIn: false,
      quota: null,
      models: [],
    });
  }

  async deleteAccount(input: {
    password?: string;
    otp_code?: string;
  }): Promise<{ deleted: boolean; email?: string }> {
    const res = await this.authedJson<{ deleted: boolean; email?: string }>(
      '/v1/auth/account',
      {
        method: 'DELETE',
        body: JSON.stringify({
          ...(input.password ? { password: input.password } : {}),
          ...(input.otp_code ? { otp_code: input.otp_code.trim() } : {}),
        }),
      },
    );
    await this.clearTokens();
    useProviderStore.getState().clearCloudModels();
    this.setSnapshot({
      loggedIn: false,
      quota: null,
      models: [],
      selectedModelId: null,
    });
    return res;
  }

  // ------------------------------------------------------------------ Me / Quota / Ledger / Redeem / Models / Sync

  async getQuota(): Promise<CloudQuota> {
    const quota = await this.authedJson<CloudQuota>('/v1/me/quota');
    this.setSnapshot({
      hydrated: true,
      loggedIn: true,
      quota,
    });
    return quota;
  }

  async refreshQuotaSilent(): Promise<CloudQuota | null> {
    if (!this.snapshot.loggedIn) {
      return null;
    }
    try {
      return await this.getQuota();
    } catch {
      return null;
    }
  }

  async getLedger(limit = 30, offset = 0): Promise<CloudLedgerResponse> {
    return this.authedJson<CloudLedgerResponse>(
      `/v1/me/ledger?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`,
    );
  }

  async redeemCode(code: string): Promise<CloudRedeemResponse> {
    const res = await this.authedJson<CloudRedeemResponse>('/v1/me/redeem', {
      method: 'POST',
      body: JSON.stringify({ code: code.trim() }),
    });
    if (this.snapshot.quota) {
      this.setSnapshot({
        quota: {
          ...this.snapshot.quota,
          balance_credits: res.balance_credits,
        },
      });
    }
    return res;
  }

  async listCloudModels(): Promise<CloudModel[]> {
    const raw = await this.authedJson<{
      models?: CloudModel[];
      data?: CloudModel[];
    }>('/v1/models');
    const list = Array.isArray(raw.models)
      ? raw.models
      : Array.isArray(raw.data)
        ? raw.data
        : [];
    const currentSelected = this.snapshot.selectedModelId;
    const nextSelected =
      currentSelected && list.some((m) => m.id === currentSelected)
        ? currentSelected
        : (list[0]?.id ?? null);
    this.setSnapshot({
      models: list,
      selectedModelId: nextSelected,
    });
    useProviderStore.getState().syncCloudModels(list, { loggedIn: true });
    return list;
  }

  async syncPull(
    sinceSeq = 0,
    namespace: CloudSyncNamespace = 'preferences',
  ): Promise<CloudSyncResponse> {
    const res = await this.authedJson<CloudSyncResponse>(
      `/v1/sync/pull?namespace=${encodeURIComponent(namespace)}&since_seq=${encodeURIComponent(String(sinceSeq))}`,
    );
    const records = Array.isArray(res.records) ? res.records : [];
    const syncAt = res.last_sync_at || new Date().toISOString();
    this.setSnapshot({ lastSyncAt: syncAt });
    return {
      ...res,
      records,
    };
  }

  async syncPush(
    records: readonly CloudSyncRecordInput[],
    namespace: CloudSyncNamespace = 'preferences',
  ): Promise<CloudSyncResponse> {
    const normalizedRecords = records.map((item) => ({
      record_key: item.record_key,
      payload: item.payload ?? {},
      deleted: Boolean(item.deleted),
    }));
    const res = await this.authedJson<CloudSyncResponse>('/v1/sync/push', {
      method: 'POST',
      body: JSON.stringify({
        namespace,
        records: normalizedRecords,
      }),
    });
    const syncAt = res.last_sync_at || new Date().toISOString();
    this.setSnapshot({ lastSyncAt: syncAt });
    return res;
  }

  // ------------------------------------------------------------------ Streaming Chat Completions

  async streamCloudChatCompletion(
    request: CloudChatStreamRequest,
    options: CloudChatStreamOptions,
    handlers: CloudChatStreamHandlers,
  ): Promise<ChatCompletionResult> {
    const startedAt = Date.now();
    const externalSignal = options.signal ?? null;
    const controller = new AbortController();
    const timeoutMs = Math.max(options.timeoutMs ?? 180_000, 1000);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const armTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(
        () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
        timeoutMs,
      );
    };
    armTimer();
    const forwardAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', forwardAbort);

    try {
      const response = await this.authedFetch(
        '/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            model: fromCloudModelId(request.model),
            messages: request.messages,
            temperature: request.temperature ?? undefined,
            max_tokens: request.maxTokens ?? undefined,
            reasoning_effort: request.reasoningEffort,
            ...(request.tools && request.tools.length > 0
              ? {
                  tools: request.tools,
                  tool_choice: request.toolChoice ?? 'auto',
                }
              : {}),
            stream: true,
          }),
          signal: controller.signal,
        },
        true,
      );

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const parsed = parseApiErrorPayload(response.status, errText);
        if (response.status === 402 || parsed.code === 'insufficient_credits') {
          throw new CloudInsufficientCreditsError(parsed.message);
        }
        throw mapHttpToAuthError(response.status, parsed.code, parsed.message);
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('application/json')) {
        const jsonText = await response.text().catch(() => '');
        let jsonData: Record<string, unknown> | null = null;
        try {
          jsonData = JSON.parse(jsonText) as Record<string, unknown>;
        } catch {
          jsonData = null;
        }
        if (jsonData?.error && typeof jsonData.error === 'object') {
          const parsed = parseApiErrorPayload(502, jsonText);
          throw mapHttpToAuthError(502, parsed.code, parsed.message);
        }
        const choices = Array.isArray(jsonData?.choices)
          ? (jsonData.choices as Array<Record<string, unknown>>)
          : [];
        const msg = choices[0]?.message as Record<string, unknown> | undefined;
        const toolCalls = normalizeToolCalls(msg?.tool_calls);
        const textContent =
          typeof msg?.content === 'string' && msg.content.length > 0
            ? msg.content
            : typeof msg?.reasoning_content === 'string'
              ? msg.reasoning_content
              : '';
        if (textContent.length === 0 && toolCalls.length === 0) {
          throw mapHttpToAuthError(
            502,
            'empty_response',
            '云端模型未返回有效内容，请检查模型配置或稍后重试。',
          );
        }
        if (textContent.length > 0) {
          handlers.onDelta(textContent);
        }
        void this.refreshQuotaSilent();
        const rawUsage = jsonData?.usage as UsageStats | undefined;
        return {
          content: textContent,
          finishReason:
            typeof choices[0]?.finish_reason === 'string'
              ? choices[0].finish_reason
              : toolCalls.length > 0
                ? 'tool_calls'
                : 'stop',
          usage: rawUsage ? normalizeUsage(rawUsage) ?? rawUsage : null,
          providerRequestId: response.headers.get('x-request-id'),
          latencyMs: Date.now() - startedAt,
          toolCalls,
        };
      }

      const parser = createSseParser();
      let accumulated = '';
      let reasoningAccumulated = '';
      let finishReason: string | null = null;
      let usage: UsageStats | null = null;
      let sawDone = false;
      const toolCallParts = new Map<
        number,
        { id: string | null; name: string; arguments: string }
      >();

      const consume = (events: ReturnType<typeof parser.push>): void => {
        if (events.length > 0) {
          armTimer();
        }
        for (const event of events) {
          if (event.kind === 'delta') {
            accumulated += event.content;
            handlers.onDelta(event.content);
          } else if (event.kind === 'reasoning_delta') {
            reasoningAccumulated += event.content;
          } else if (event.kind === 'tool_call_delta') {
            const current = toolCallParts.get(event.index) ?? {
              id: null,
              name: '',
              arguments: '',
            };
            if (event.id !== undefined) {
              current.id = event.id;
            }
            if (event.name !== undefined) {
              current.name = event.name;
            }
            if (event.argumentsDelta !== undefined) {
              current.arguments += event.argumentsDelta;
            }
            toolCallParts.set(event.index, current);
          } else if (event.kind === 'error') {
            if (event.code === 'insufficient_credits') {
              throw new CloudInsufficientCreditsError(event.message);
            }
            throw mapHttpToAuthError(502, event.code, event.message);
          } else if (event.kind === 'finish') {
            finishReason = event.reason;
          } else if (event.kind === 'usage') {
            usage = event.usage;
          } else if (event.kind === 'done') {
            sawDone = true;
          }
        }
      };

      const body = response.body;
      if (body !== null && typeof body.getReader === 'function') {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        while (!sawDone) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value !== undefined) {
            consume(parser.push(decoder.decode(value, { stream: true })));
          }
        }
        consume(parser.push(decoder.decode()));
        consume(parser.end());
      } else {
        const text = await response.text();
        consume(parser.push(text));
        consume(parser.end());
      }

      const toolCalls: AdapterToolCall[] = [...toolCallParts.entries()]
        .sort(([left], [right]) => left - right)
        .flatMap(([index, part]) => {
          const name = part.name.trim();
          if (name.length === 0) {
            return [];
          }
          return [
            {
              id: part.id ?? `toolcall_cloud_${index}`,
              type: 'function' as const,
              function: { name, arguments: part.arguments },
            },
          ];
        });

      if (accumulated.length === 0 && reasoningAccumulated.length > 0 && toolCalls.length === 0) {
        accumulated = reasoningAccumulated;
        handlers.onDelta(reasoningAccumulated);
      }

      if (accumulated.length === 0 && toolCalls.length === 0) {
        throw mapHttpToAuthError(
          502,
          'empty_response',
          '云端模型未返回有效内容，请检查模型配置或稍后重试。',
        );
      }

      // 每次云端对话结束后静默刷新剩余积分
      void this.refreshQuotaSilent();

      return {
        content: accumulated,
        finishReason,
        usage: usage ? normalizeUsage(usage) ?? usage : null,
        providerRequestId: response.headers.get('x-request-id'),
        latencyMs: Date.now() - startedAt,
        toolCalls,
      };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  }
}

export const jarvisHubClient = new JarvisHubClient();

export function useCloudSession(): CloudSessionSnapshot {
  return useSyncExternalStore(
    jarvisHubClient.subscribe,
    jarvisHubClient.getSnapshot,
    jarvisHubClient.getSnapshot,
  );
}

// ------------------------------------------------------------------ Legacy AuthClient adapter

export type AuthClient = {
  register(input: RegisterInput): Promise<AuthSession>;
  login(input: LoginInput): Promise<AuthSession>;
  sendEmailCode(
    email: string,
    purpose: EmailCodePurpose,
    turnstileToken?: string,
  ): Promise<CloudEmailCodeSendResponse>;
  loginWithEmailCode(input: {
    email: string;
    code: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<AuthSession>;
  resetPasswordWithEmailCode(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<CloudPasswordResetResponse>;
  changePassword(input: {
    currentPassword: string;
    newPassword: string;
    deviceFingerprint?: string;
    platform?: string;
  }): Promise<AuthSession>;
  logout(refreshToken: string | null): Promise<void>;
  me(accessToken: string): Promise<AuthUser>;
  listUsers(accessToken: string, cursor?: string): Promise<UserListPage>;
  updateUserRole(
    accessToken: string,
    userId: string,
    role: AuthUser['role'],
  ): Promise<AuthUser>;
  deleteUser(accessToken: string, userId: string): Promise<void>;
};

export const authClient: AuthClient = {
  register: async (input) => {
    const quota = await jarvisHubClient.registerCloud({
      email: input.email,
      password: input.password,
      nickname: input.name,
      otp_code: input.otpCode ?? '',
    });
    const accessToken = (await jarvisHubClient.getAccessToken()) ?? '';
    const refreshToken = await jarvisHubClient.getRefreshToken();
    return {
      accessToken,
      refreshToken,
      user: quotaToAuthUser(quota),
    };
  },
  login: async (input) => {
    const quota = await jarvisHubClient.loginCloud({
      email: input.email,
      password: input.password,
      otp_code: input.otpCode,
    });
    const accessToken = (await jarvisHubClient.getAccessToken()) ?? '';
    const refreshToken = await jarvisHubClient.getRefreshToken();
    return {
      accessToken,
      refreshToken,
      user: quotaToAuthUser(quota),
    };
  },
  sendEmailCode: async (email, purpose, turnstileToken) => {
    return jarvisHubClient.sendEmailCode(email, purpose, turnstileToken);
  },
  loginWithEmailCode: async (input) => {
    const quota = await jarvisHubClient.loginWithEmailCode(input);
    const accessToken = (await jarvisHubClient.getAccessToken()) ?? '';
    const refreshToken = await jarvisHubClient.getRefreshToken();
    return {
      accessToken,
      refreshToken,
      user: quotaToAuthUser(quota),
    };
  },
  resetPasswordWithEmailCode: async (input) => {
    return jarvisHubClient.resetPasswordWithEmailCode(input);
  },
  changePassword: async (input) => {
    const res = await jarvisHubClient.changePassword(input);
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token ?? null,
      user: quotaToAuthUser(res.user),
    };
  },
  logout: async () => {
    await jarvisHubClient.logoutCloud();
  },
  me: async () => {
    const quota = await jarvisHubClient.getQuota();
    return quotaToAuthUser(quota);
  },
  listUsers: async () => {
    throw new AuthError('NOT_CONFIGURED', '请前往 JarvisHub 管理台管理用户列表。');
  },
  updateUserRole: async () => {
    throw new AuthError('NOT_CONFIGURED', '请前往 JarvisHub 管理台调整用户角色。');
  },
  deleteUser: async () => {
    throw new AuthError('NOT_CONFIGURED', '请前往「账户与额度」执行账号注销。');
  },
};

export function isAuthBackendConfigured(): boolean {
  return jarvisHubClient.getBaseUrl().length > 0;
}
