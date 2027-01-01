import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { JarvisHubClient, type CloudQuota } from '@/services/auth/authClient';
import {
  buildCallbackUrlFromParams,
  buildMobileOAuthStartUrl,
  handleMobileOAuthCallbackUrl,
  mapOAuthErrorMessage,
  parseOAuthCallbackUrl,
  resetMobileOAuthStateForTests,
  subscribeOAuthCallbackResult,
  type MobileOAuthResultEvent,
} from '@/services/auth/mobileOAuth';

const SAMPLE_QUOTA: CloudQuota = {
  user_id: 'usr_oauth_1',
  email: 'oauth@example.com',
  nickname: 'OAuthUser',
  status: 'active',
  membership_tier: 'beta',
  membership_tier_label: '内测用户',
  balance_credits: 50,
  total_used_credits: 0,
  signup_bonus_claimed: true,
  created_at: '2026-12-31T00:00:00.000Z',
};

describe('mobileOAuthDeepLink', () => {
  beforeEach(() => {
    resetMobileOAuthStateForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds start URLs for github and yaohuo with target=app', () => {
    expect(buildMobileOAuthStartUrl('https://api.trumpcard.cn/', 'github')).toBe(
      'https://api.trumpcard.cn/v1/auth/oauth/github/start?target=app',
    );
    expect(buildMobileOAuthStartUrl('https://api.trumpcard.cn', 'yaohuo')).toBe(
      'https://api.trumpcard.cn/v1/auth/oauth/yaohuo/start?target=app',
    );
    expect(() =>
      buildMobileOAuthStartUrl('https://api.trumpcard.cn', 'qq' as 'github'),
    ).toThrow();
  });

  it('parses valid oauth_ticket / oauth_linked / oauth_error callbacks and rejects invalid schemes', () => {
    expect(
      parseOAuthCallbackUrl('jarvisai://auth/oauth-callback?oauth_ticket=tkt_abc123'),
    ).toEqual({ kind: 'ticket', ticket: 'tkt_abc123' });

    expect(
      parseOAuthCallbackUrl('jarvisai://auth/oauth-callback?oauth_linked=yaohuo'),
    ).toEqual({ kind: 'linked', provider: 'yaohuo' });

    const errParsed = parseOAuthCallbackUrl(
      'jarvisai://auth/oauth-callback?oauth_error=access_denied',
    );
    expect(errParsed).toEqual({
      kind: 'error',
      code: 'access_denied',
      message: '你已取消第三方账号授权。',
    });

    expect(
      parseOAuthCallbackUrl('https://evil.example/auth/oauth-callback?oauth_ticket=tkt'),
    ).toBeNull();
    expect(
      parseOAuthCallbackUrl('jarvisai://other/oauth-callback?oauth_ticket=tkt'),
    ).toBeNull();
    expect(
      parseOAuthCallbackUrl('jarvisai://auth/wrong-path?oauth_ticket=tkt'),
    ).toBeNull();
    expect(parseOAuthCallbackUrl('not a url')).toBeNull();

    expect(
      buildCallbackUrlFromParams({ oauth_ticket: 'tkt_from_router' }),
    ).toBe('jarvisai://auth/oauth-callback?oauth_ticket=tkt_from_router');
  });

  it('exchanges oauth ticket with device_fingerprint and platform and persists session', async () => {
    const kv = new Map<string, string>();
    const captured: Array<{ url: string; method: string; body?: string }> = [];

    const client = new JarvisHubClient({
      initialBaseUrl: 'https://api.trumpcard.cn',
      store: {
        async getItemAsync(k) {
          return kv.get(k) ?? null;
        },
        async setItemAsync(k, v) {
          kv.set(k, v);
        },
        async deleteItemAsync(k) {
          kv.delete(k);
        },
      },
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        const body = typeof init?.body === 'string' ? init.body : undefined;
        captured.push({ url, method, ...(body === undefined ? {} : { body }) });

        if (url.endsWith('/v1/auth/oauth/exchange')) {
          return new Response(
            JSON.stringify({
              access_token: 'acc_oauth_123',
              refresh_token: 'ref_oauth_456',
              user: SAMPLE_QUOTA,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/v1/quota')) {
          return new Response(JSON.stringify(SAMPLE_QUOTA), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/v1/models')) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      }) as typeof fetch,
    });

    const quota = await client.exchangeOAuthTicket({
      ticket: 'tkt_live_999',
      deviceFingerprint: 'fp-device-1234567890',
      platform: 'android',
    });

    expect(quota.email).toBe('oauth@example.com');
    const exchangeReq = captured.find((c) => c.url.endsWith('/v1/auth/oauth/exchange'));
    expect(exchangeReq).toBeDefined();
    expect(exchangeReq?.method).toBe('POST');
    expect(JSON.parse(exchangeReq!.body!)).toEqual({
      ticket: 'tkt_live_999',
      device_fingerprint: 'fp-device-1234567890',
      platform: 'android',
    });
    expect(await client.getAccessToken()).toBe('acc_oauth_123');
    expect(await client.getRefreshToken()).toBe('ref_oauth_456');
  });

  it('guards against duplicate/re-entrant tickets and maps error codes to Chinese messages', async () => {
    const events: MobileOAuthResultEvent[] = [];
    const unsubscribe = subscribeOAuthCallbackResult((ev) => events.push(ev));

    let resolveExchange: ((q: CloudQuota) => void) | null = null;
    const exchangeSpy = jest.fn(
      (_ticket: string) =>
        new Promise<CloudQuota>((resolve) => {
          resolveExchange = resolve;
        }),
    );
    const hydrateSpy = jest.fn(async () => undefined);

    const url = 'jarvisai://auth/oauth-callback?oauth_ticket=tkt_once';
    const p1 = handleMobileOAuthCallbackUrl(url, {
      exchangeTicket: exchangeSpy,
      hydrateAuthStore: hydrateSpy,
    });
    const p2 = handleMobileOAuthCallbackUrl(url, {
      exchangeTicket: exchangeSpy,
      hydrateAuthStore: hydrateSpy,
    });

    resolveExchange!(SAMPLE_QUOTA);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.handled).toBe(true);
    expect(r2.handled).toBe(true);
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(hydrateSpy).toHaveBeenCalledTimes(1);

    // 完成后再次回调同一 ticket 应被拦截，不重复换票
    const r3 = await handleMobileOAuthCallbackUrl(url, {
      exchangeTicket: exchangeSpy,
      hydrateAuthStore: hydrateSpy,
    });
    expect(r3).toEqual({ handled: true, duplicate: true, kind: 'ticket' });
    expect(exchangeSpy).toHaveBeenCalledTimes(1);

    // 绑定与错误回调
    const linkedRes = await handleMobileOAuthCallbackUrl(
      'jarvisai://auth/oauth-callback?oauth_linked=github',
      { refreshQuota: async () => SAMPLE_QUOTA },
    );
    expect(linkedRes).toEqual({
      handled: true,
      duplicate: false,
      kind: 'link_success',
      provider: 'github',
    });

    expect(mapOAuthErrorMessage('already_linked')).toContain('已被其他');
    expect(mapOAuthErrorMessage('state_expired')).toContain('已过期');
    expect(mapOAuthErrorMessage('upstream_error')).toContain('异常');
    expect(mapOAuthErrorMessage('invalid_oauth_ticket')).toContain('票据');
    expect(events.map((e) => e.kind)).toEqual(['login_success', 'link_success']);

    unsubscribe();
  });
});
