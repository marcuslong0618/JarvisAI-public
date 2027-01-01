import { Linking } from 'react-native';
import {
  AuthError,
  jarvisHubClient,
  type CloudQuota,
} from '@/services/auth/authClient';
import { useAuthStore } from '@/stores/authStore';

/**
 * 3.2 Phase 3B：移动端 Deep Link OAuth 2.0 登录与绑定（GitHub + 妖火网）。
 *
 * 与 jarvishub-cloud Phase 3A 严格对齐：
 * - 登录发起：GET <API_BASE>/v1/auth/oauth/:provider/start?target=app
 * - 绑定发起：POST <API_BASE>/v1/auth/oauth/:provider/link/start（body: { target: 'app' }）
 * - 固定回调：jarvisai://auth/oauth-callback
 * - 票据换取：POST <API_BASE>/v1/auth/oauth/exchange（ticket + device_fingerprint + platform）
 */

export type MobileOAuthProvider = 'github' | 'yaohuo';

export const MOBILE_OAUTH_CALLBACK_URL = 'jarvisai://auth/oauth-callback';
const MAX_TRACKED_TICKETS = 50;

export const MOBILE_OAUTH_PROVIDER_LABELS: Record<MobileOAuthProvider, string> = {
  github: 'GitHub',
  yaohuo: '妖火网',
};

export type ParsedOAuthCallback =
  | { kind: 'ticket'; ticket: string }
  | { kind: 'linked'; provider: string }
  | { kind: 'error'; code: string; message: string };

export type MobileOAuthResultEvent =
  | { kind: 'login_success'; email: string }
  | { kind: 'link_success'; provider: string; message: string }
  | { kind: 'error'; code: string; message: string };

export type HandleMobileOAuthResult =
  | { handled: false }
  | { handled: true; duplicate: true; kind: 'ticket' }
  | { handled: true; duplicate: false; kind: 'login_success'; quota: CloudQuota }
  | { handled: true; duplicate: false; kind: 'link_success'; provider: string }
  | { handled: true; duplicate: false; kind: 'error'; code: string; message: string };

export interface HandleMobileOAuthDeps {
  exchangeTicket?: (ticket: string) => Promise<CloudQuota>;
  refreshQuota?: () => Promise<CloudQuota | null>;
  hydrateAuthStore?: () => Promise<void>;
}

const consumedTickets = new Set<string>();
const inFlightTickets = new Map<string, Promise<HandleMobileOAuthResult>>();
const resultListeners = new Set<(event: MobileOAuthResultEvent) => void>();

function markTicketConsumed(ticket: string): void {
  if (consumedTickets.size >= MAX_TRACKED_TICKETS) {
    const oldest = consumedTickets.values().next().value;
    if (typeof oldest === 'string') {
      consumedTickets.delete(oldest);
    }
  }
  consumedTickets.add(ticket);
}

function emitResult(event: MobileOAuthResultEvent): void {
  for (const listener of resultListeners) {
    listener(event);
  }
}

export function subscribeOAuthCallbackResult(
  listener: (event: MobileOAuthResultEvent) => void,
): () => void {
  resultListeners.add(listener);
  return () => {
    resultListeners.delete(listener);
  };
}

export function resetMobileOAuthStateForTests(): void {
  consumedTickets.clear();
  inFlightTickets.clear();
  resultListeners.clear();
}

export function buildMobileOAuthStartUrl(
  baseUrl: string,
  provider: MobileOAuthProvider,
): string {
  if (provider !== 'github' && provider !== 'yaohuo') {
    throw new Error(`不支持的第三方登录方式：${String(provider)}`);
  }
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  return `${cleanBase}/v1/auth/oauth/${provider}/start?target=app`;
}

export function mapOAuthErrorMessage(code: string): string {
  switch (code.trim().toLowerCase()) {
    case 'access_denied':
      return '你已取消第三方账号授权。';
    case 'invalid_state':
      return '授权状态校验失败，请重新发起登录。';
    case 'state_expired':
      return '授权请求已过期（超过 5 分钟），请重试。';
    case 'invalid_redirect_target':
      return '回调地址校验失败，已拦截异常重定向。';
    case 'upstream_error':
      return '第三方授权服务响应异常，请稍后重试。';
    case 'already_linked':
      return '该第三方账号已被其他 JarvisHub 账号绑定。';
    case 'user_banned':
      return '该账号已被封禁，无法登录或绑定。';
    case 'user_not_found':
      return '未找到对应的 JarvisHub 账号。';
    case 'invalid_oauth_ticket':
      return '授权票据无效或已过期，请重新登录。';
    case 'oauth_provider_not_configured':
      return '该第三方登录方式暂未在服务端配置。';
    case 'invalid_request':
      return '授权回调参数不完整，请重试。';
    default:
      return code.trim().length > 0
        ? `第三方授权失败（${code.trim()}），请稍后重试。`
        : '第三方授权失败，请稍后重试。';
  }
}

export function parseOAuthCallbackUrl(rawUrl: string): ParsedOAuthCallback | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  // 严格校验 scheme/host/path，防止其他深链或外部 URL 误触发换票。
  if (
    parsed.protocol.toLowerCase() !== 'jarvisai:' ||
    parsed.host.toLowerCase() !== 'auth' ||
    parsed.pathname !== '/oauth-callback'
  ) {
    return null;
  }

  const oauthError = parsed.searchParams.get('oauth_error')?.trim() ?? '';
  if (oauthError.length > 0) {
    return {
      kind: 'error',
      code: oauthError,
      message: mapOAuthErrorMessage(oauthError),
    };
  }

  const oauthTicket = parsed.searchParams.get('oauth_ticket')?.trim() ?? '';
  if (oauthTicket.length > 0) {
    return {
      kind: 'ticket',
      ticket: oauthTicket,
    };
  }

  const oauthLinked = parsed.searchParams.get('oauth_linked')?.trim().toLowerCase() ?? '';
  if (oauthLinked.length > 0) {
    return {
      kind: 'linked',
      provider: oauthLinked,
    };
  }

  return null;
}

export function buildCallbackUrlFromParams(params: {
  oauth_ticket?: string | string[];
  oauth_linked?: string | string[];
  oauth_error?: string | string[];
}): string {
  const url = new URL(MOBILE_OAUTH_CALLBACK_URL);
  const pickFirst = (val: string | string[] | undefined): string => {
    if (Array.isArray(val)) return val[0]?.trim() ?? '';
    return typeof val === 'string' ? val.trim() : '';
  };
  const err = pickFirst(params.oauth_error);
  const ticket = pickFirst(params.oauth_ticket);
  const linked = pickFirst(params.oauth_linked);
  if (err) url.searchParams.set('oauth_error', err);
  if (ticket) url.searchParams.set('oauth_ticket', ticket);
  if (linked) url.searchParams.set('oauth_linked', linked);
  return url.toString();
}

/**
 * 处理移动端 OAuth Deep Link 回调，自带并发与已消费 ticket 防重入。
 */
export async function handleMobileOAuthCallbackUrl(
  rawUrl: string,
  deps?: HandleMobileOAuthDeps,
): Promise<HandleMobileOAuthResult> {
  const parsed = parseOAuthCallbackUrl(rawUrl);
  if (parsed === null) {
    return { handled: false };
  }

  if (parsed.kind === 'error') {
    emitResult({
      kind: 'error',
      code: parsed.code,
      message: parsed.message,
    });
    return {
      handled: true,
      duplicate: false,
      kind: 'error',
      code: parsed.code,
      message: parsed.message,
    };
  }

  if (parsed.kind === 'linked') {
    const refreshQuota = deps?.refreshQuota ?? (() => jarvisHubClient.getQuota().catch(() => null));
    await refreshQuota();
    const providerLabel =
      parsed.provider === 'github'
        ? MOBILE_OAUTH_PROVIDER_LABELS.github
        : parsed.provider === 'yaohuo'
          ? MOBILE_OAUTH_PROVIDER_LABELS.yaohuo
          : parsed.provider;
    emitResult({
      kind: 'link_success',
      provider: parsed.provider,
      message: `已成功绑定 ${providerLabel} 账号。`,
    });
    return {
      handled: true,
      duplicate: false,
      kind: 'link_success',
      provider: parsed.provider,
    };
  }

  const { ticket } = parsed;
  if (consumedTickets.has(ticket)) {
    return { handled: true, duplicate: true, kind: 'ticket' };
  }
  const existing = inFlightTickets.get(ticket);
  if (existing !== undefined) {
    return existing;
  }

  const task = (async (): Promise<HandleMobileOAuthResult> => {
    try {
      const exchangeFn =
        deps?.exchangeTicket ??
        ((t: string) => jarvisHubClient.exchangeOAuthTicket({ ticket: t }));
      const quota = await exchangeFn(ticket);
      markTicketConsumed(ticket);

      const hydrateFn =
        deps?.hydrateAuthStore ?? (() => useAuthStore.getState().hydrate());
      await hydrateFn().catch(() => undefined);

      emitResult({
        kind: 'login_success',
        email: quota.email,
      });
      return {
        handled: true,
        duplicate: false,
        kind: 'login_success',
        quota,
      };
    } catch (error) {
      markTicketConsumed(ticket);
      const code = error instanceof AuthError ? error.code : 'invalid_oauth_ticket';
      const message =
        error instanceof AuthError && error.message.trim().length > 0
          ? error.message
          : mapOAuthErrorMessage(code);
      emitResult({ kind: 'error', code, message });
      return {
        handled: true,
        duplicate: false,
        kind: 'error',
        code,
        message,
      };
    } finally {
      inFlightTickets.delete(ticket);
    }
  })();

  inFlightTickets.set(ticket, task);
  return task;
}

export async function launchMobileOAuthLogin(
  provider: MobileOAuthProvider,
): Promise<void> {
  const baseUrl = jarvisHubClient.getSnapshot().baseUrl;
  const startUrl = buildMobileOAuthStartUrl(baseUrl, provider);
  await Linking.openURL(startUrl);
}

export async function launchMobileOAuthLink(
  provider: MobileOAuthProvider,
): Promise<void> {
  const { authorize_url } = await jarvisHubClient.startOAuthLink(provider);
  if (!authorize_url || !/^https?:\/\//i.test(authorize_url)) {
    throw new AuthError('UNKNOWN', '服务端未返回有效的授权地址。');
  }
  await Linking.openURL(authorize_url);
}
