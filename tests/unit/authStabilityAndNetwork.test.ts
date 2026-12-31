import {
  AuthError,
  JarvisHubClient,
} from '@/services/auth/authClient';
import {
  fetchWithRetry,
  isRetryableNetworkError,
  mapNetworkErrorMessage,
} from '@/services/auth/networkErrors';
import type { SecureKeyValueStore } from '@/services/security/apiKeyStore';

function createMemoryStore(initial: Record<string, string> = {}): SecureKeyValueStore & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItemAsync: async (k: string) => map.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => {
      map.set(k, v);
    },
    deleteItemAsync: async (k: string) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Auth stability: single-flight refresh, no-logout on network error, TLS retry & error mapping', () => {
  it('maps raw Android/Java/RN network exceptions to friendly Chinese messages', () => {
    const sslMsg = mapNetworkErrorMessage(
      new Error('javax.net.ssl.SSLHandshakeException: Connection reset by peer'),
    );
    expect(sslMsg).toContain('TLS 握手被运营商中断');
    expect(sslMsg).not.toContain('SSLHandshakeException');
    expect(sslMsg).not.toContain('javax.net');

    const netMsg = mapNetworkErrorMessage(new TypeError('Network request failed'));
    expect(netMsg).toContain('网络连接异常');
    expect(netMsg).not.toContain('Network request failed');

    const timeoutMsg = mapNetworkErrorMessage(new Error('SocketTimeoutException: timed out'));
    expect(timeoutMsg).toContain('超时');
    expect(timeoutMsg).not.toContain('SocketTimeoutException');

    expect(isRetryableNetworkError(new Error('SSLHandshakeException: Connection reset by peer'))).toBe(true);
    expect(isRetryableNetworkError(new DOMException('Aborted', 'AbortError'))).toBe(false);
  });

  it('retries pre-response TLS handshake resets with backoff and succeeds on retry', async () => {
    let attempts = 0;
    const delays: number[] = [];
    const res = await fetchWithRetry(
      async () => {
        attempts += 1;
        if (attempts <= 2) {
          throw new Error('SSLHandshakeException: Connection reset by peer');
        }
        return jsonResponse({ ok: true }, 200);
      },
      'https://api.trumpcard.cn/v1/me/quota',
      { method: 'GET' },
      {
        retryDelaysMs: [300, 800],
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );

    expect(attempts).toBe(3);
    expect(delays).toEqual([300, 800]);
    expect(res.status).toBe(200);
  });

  it('uses single-flight lock so concurrent 401 requests only call /v1/auth/refresh once', async () => {
    const store = createMemoryStore({
      'jarvis.auth.accessToken': 'expired-access-token',
      'jarvis.auth.refreshToken': 'valid-refresh-token',
    });

    let refreshCount = 0;
    const client = new JarvisHubClient({
      store,
      retryDelaysMs: [],
      fetchImpl: async (url, init) => {
        if (url.endsWith('/v1/auth/refresh')) {
          refreshCount += 1;
          await new Promise((r) => setTimeout(r, 20));
          return jsonResponse({
            access_token: 'fresh-access-token',
            refresh_token: 'fresh-refresh-token',
          });
        }
        const auth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        if (auth === 'Bearer expired-access-token') {
          return jsonResponse({ error: { code: 'token_expired', message: 'expired' } }, 401);
        }
        if (url.endsWith('/v1/me/quota')) {
          return jsonResponse({
            user_id: 'u1',
            email: 'a@example.com',
            nickname: 'A',
            status: 'active',
            balance_credits: 100,
            total_used_credits: 0,
            signup_bonus_claimed: true,
            created_at: '2026-12-30T00:00:00Z',
          });
        }
        return jsonResponse({ data: [] });
      },
    });

    const [q1, q2] = await Promise.all([client.getQuota(), client.getQuota()]);
    expect(refreshCount).toBe(1);
    expect(q1.user_id).toBe('u1');
    expect(q2.user_id).toBe('u1');
    expect(store.dump()['jarvis.auth.accessToken']).toBe('fresh-access-token');
    expect(store.dump()['jarvis.auth.refreshToken']).toBe('fresh-refresh-token');
  });

  it('does NOT clear local tokens on network error or 5xx during refresh, but DOES clear on explicit 401/403', async () => {
    const store = createMemoryStore({
      'jarvis.auth.accessToken': 'access-1',
      'jarvis.auth.refreshToken': 'refresh-1',
    });

    let refreshMode: 'ssl_error' | 'server_502' | 'invalid_401' = 'ssl_error';
    const client = new JarvisHubClient({
      store,
      retryDelaysMs: [],
      fetchImpl: async (url) => {
        if (url.endsWith('/v1/auth/refresh')) {
          if (refreshMode === 'ssl_error') {
            throw new Error('SSLHandshakeException: Connection reset by peer');
          }
          if (refreshMode === 'server_502') {
            return jsonResponse({ error: { code: 'bad_gateway', message: '502' } }, 502);
          }
          return jsonResponse({ error: { code: 'session_revoked', message: 'refresh revoked' } }, 401);
        }
        return jsonResponse({ error: { code: 'token_expired', message: 'expired' } }, 401);
      },
    });

    expect(client.getSnapshot().authHydrating).toBe(true);
    await client.hydrate();
    expect(client.getSnapshot().authHydrating).toBe(false);
    // Network SSL reset during hydrate/refresh must preserve local session & tokens
    expect(client.getSnapshot().loggedIn).toBe(true);
    expect(store.dump()['jarvis.auth.accessToken']).toBe('access-1');
    expect(store.dump()['jarvis.auth.refreshToken']).toBe('refresh-1');

    // 502 during refresh must also preserve local session & tokens
    refreshMode = 'server_502';
    const res502 = await client.refreshAccessToken();
    expect(res502).toBeNull();
    expect(client.getSnapshot().loggedIn).toBe(true);
    expect(store.dump()['jarvis.auth.refreshToken']).toBe('refresh-1');

    // Explicit 401 from server on refresh MUST clear tokens and sign out
    refreshMode = 'invalid_401';
    const res401 = await client.refreshAccessToken();
    expect(res401).toBeNull();
    expect(client.getSnapshot().loggedIn).toBe(false);
    expect(store.dump()['jarvis.auth.accessToken']).toBeUndefined();
    expect(store.dump()['jarvis.auth.refreshToken']).toBeUndefined();
  });

  it('submits feedback with Bearer token when logged in, and anonymously when logged out', async () => {
    const captured: Array<{ url: string; auth?: string; body: Record<string, unknown> }> = [];
    const store = createMemoryStore({ 'jarvis.auth.accessToken': 'my-jwt' });
    const client = new JarvisHubClient({
      store,
      retryDelaysMs: [],
      fetchImpl: async (url, init) => {
        captured.push({
          url,
          auth: (init?.headers as Record<string, string>)?.Authorization,
          body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        });
        return jsonResponse(
          { id: 'fb_001', category: 'bug', status: 'open', created_at: '2026-12-31T00:00:00Z' },
          201,
        );
      },
    });

    const r1 = await client.submitFeedback({
      category: 'bug',
      content: '4G 切换网络后出现提示异常',
      client_meta: { app_version: '3.1.0', platform: 'android' },
    });
    expect(r1.id).toBe('fb_001');
    expect(captured[0]?.url).toBe('https://api.trumpcard.cn/v1/feedback');
    expect(captured[0]?.auth).toBe('Bearer my-jwt');

    await store.deleteItemAsync('jarvis.auth.accessToken');
    await client.submitFeedback({
      category: 'account',
      content: '无法登录，请协助排查',
      contact: 'user@example.com',
    });
    expect(captured[1]?.auth).toBeUndefined();
    expect(captured[1]?.body.contact).toBe('user@example.com');
  });

  it('translates raw SSLHandshakeException in publicJson to friendly AuthError', async () => {
    const client = new JarvisHubClient({
      store: createMemoryStore(),
      retryDelaysMs: [],
      fetchImpl: async () => {
        throw new Error('SSLHandshakeException: Connection reset by peer');
      },
    });

    await expect(client.sendOtp('test@example.com', 'login')).rejects.toThrow(AuthError);
    try {
      await client.sendOtp('test@example.com', 'login');
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('NETWORK');
      expect((err as AuthError).message).toContain('TLS 握手被运营商中断');
      expect((err as AuthError).message).not.toContain('SSLHandshakeException');
    }
  });
});
