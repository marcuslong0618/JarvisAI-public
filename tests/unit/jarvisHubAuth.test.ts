import { describe, expect, it, jest } from '@jest/globals';
import {
  JarvisHubClient,
  resolveMembershipTierLabel,
  toCloudModelId,
} from '@/services/auth/authClient';
import type { SecureKeyValueStore } from '@/services/security/apiKeyStore';

function createMemoryStore(): SecureKeyValueStore {
  const map = new Map<string, string>();
  return {
    getItemAsync: async (key) => map.get(key) ?? null,
    setItemAsync: async (key, value) => {
      map.set(key, value);
    },
    deleteItemAsync: async (key) => {
      map.delete(key);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('JarvisHubClient', () => {
  it('logs in, persists tokens, fetches 5-tier quota and /v1/models', async () => {
    const store = createMemoryStore();
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/auth/login')) {
        return jsonResponse({
          access_token: 'access-v1',
          refresh_token: 'refresh-v1',
        });
      }
      if (url.endsWith('/v1/me/quota')) {
        expect((init?.headers as Record<string, string>).Authorization).toBe(
          'Bearer access-v1',
        );
        return jsonResponse({
          user_id: 'u1',
          email: 'founder@example.com',
          nickname: 'Founder',
          status: 'active',
          membership_tier: 'shareholder',
          membership_tier_label: '核心股东',
          can_access_admin: true,
          admin_role: 'partner',
          balance_credits: 288.5,
          total_used_credits: 11.5,
          signup_bonus_claimed: true,
          created_at: '2026-12-01T00:00:00Z',
        });
      }
      if (url.endsWith('/v1/models')) {
        return jsonResponse({
          models: [
            {
              id: 'gpt-6.2-astra',
              display_name: 'GPT-6.2 Astra',
              tier: 'flagship',
              credits_per_1k_input: 1,
              credits_per_1k_output: 3,
              description: 'Cloud flagship',
            },
          ],
        });
      }
      return jsonResponse({ error: { message: 'unexpected' } }, 404);
    });

    const client = new JarvisHubClient({
      store,
      fetchImpl: fetchMock as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com/',
    });

    const quota = await client.loginCloud({
      email: 'founder@example.com',
      password: 'password123',
    });

    expect(quota.membership_tier).toBe('shareholder');
    expect(resolveMembershipTierLabel(quota.membership_tier)).toBe('核心股东');
    expect(await client.getAccessToken()).toBe('access-v1');
    expect(await client.getRefreshToken()).toBe('refresh-v1');
    const snap = client.getSnapshot();
    expect(snap.loggedIn).toBe(true);
    expect(snap.models).toHaveLength(1);
    expect(snap.selectedModelId).toBe('gpt-6.2-astra');
    expect(toCloudModelId(snap.selectedModelId!)).toBe('cloud:gpt-6.2-astra');
  });

  it('silently refreshes token on 401 and retries the request once', async () => {
    const store = createMemoryStore();
    await store.setItemAsync('jarvis.auth.accessToken', 'expired-token');
    await store.setItemAsync('jarvis.auth.refreshToken', 'refresh-old');

    let quotaCalls = 0;
    let refreshCalls = 0;
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/me/quota')) {
        quotaCalls += 1;
        const auth = (init?.headers as Record<string, string>).Authorization;
        if (auth === 'Bearer expired-token') {
          return jsonResponse({ error: { message: 'token expired' } }, 401);
        }
        expect(auth).toBe('Bearer fresh-token');
        return jsonResponse({
          user_id: 'u2',
          email: 'beta@example.com',
          nickname: 'Beta',
          status: 'active',
          membership_tier: 'beta',
          balance_credits: 99,
          total_used_credits: 1,
          signup_bonus_claimed: true,
          created_at: '2026-12-01T00:00:00Z',
        });
      }
      if (url.endsWith('/v1/auth/refresh')) {
        refreshCalls += 1;
        return jsonResponse({
          access_token: 'fresh-token',
          refresh_token: 'refresh-new',
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new JarvisHubClient({
      store,
      fetchImpl: fetchMock as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });

    const quota = await client.getQuota();
    expect(quota.email).toBe('beta@example.com');
    expect(quotaCalls).toBe(2);
    expect(refreshCalls).toBe(1);
    expect(await client.getAccessToken()).toBe('fresh-token');
    expect(await client.getRefreshToken()).toBe('refresh-new');
  });

  it('returns structured 402 insufficient_credits guidance on chat completion', async () => {
    const store = createMemoryStore();
    await store.setItemAsync('jarvis.auth.accessToken', 'valid-token');

    const fetchMock = jest.fn(async (url: string) => {
      if (url.endsWith('/v1/chat/completions')) {
        return jsonResponse(
          {
            error: {
              code: 'insufficient_credits',
              message: '余额不足，请兑换 CDK 或切回本地 Key',
            },
          },
          402,
        );
      }
      return jsonResponse({}, 404);
    });

    const client = new JarvisHubClient({
      store,
      fetchImpl: fetchMock as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });

    await expect(
      client.streamCloudChatCompletion(
        {
          model: 'cloud:gpt-6.2-astra',
          messages: [{ role: 'user', content: 'hello' }],
        },
        {},
        { onDelta: () => undefined },
      ),
    ).rejects.toMatchObject({
      name: 'CloudInsufficientCreditsError',
      code: 'INSUFFICIENT_CREDITS',
      httpStatus: 402,
      guidance: {
        code: 'insufficient_credits',
        title: '云端积分不足',
        actions: ['去兑换充值', '切回本地自带 Key'],
      },
    });
  });

  it('streams SSE chat completions and silently refreshes quota afterwards', async () => {
    const store = createMemoryStore();
    await store.setItemAsync('jarvis.auth.accessToken', 'valid-token');

    let quotaRefreshed = false;
    const sseBody = [
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"，世界"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');

    const fetchMock = jest.fn(async (url: string) => {
      if (url.endsWith('/v1/chat/completions')) {
        return new Response(sseBody, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      if (url.endsWith('/v1/me/quota')) {
        quotaRefreshed = true;
        return jsonResponse({
          user_id: 'u1',
          email: 'user@example.com',
          nickname: 'User',
          status: 'active',
          membership_tier: 'member',
          balance_credits: 95,
          total_used_credits: 5,
          signup_bonus_claimed: true,
          created_at: '2026-12-01T00:00:00Z',
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new JarvisHubClient({
      store,
      fetchImpl: fetchMock as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });
    // Mark logged in via hydrate/register state
    await store.setItemAsync('jarvis.auth.refreshToken', 'r1');
    (client as unknown as { snapshot: { loggedIn: boolean } }).snapshot.loggedIn = true;

    const deltas: string[] = [];
    const res = await client.streamCloudChatCompletion(
      {
        model: 'gpt-6.2-astra',
        messages: [{ role: 'user', content: 'hi' }],
      },
      {},
      { onDelta: (chunk) => deltas.push(chunk) },
    );

    expect(res.content).toBe('你好，世界');
    expect(deltas).toEqual(['你好', '，世界']);
    await new Promise((r) => setTimeout(r, 10));
    expect(quotaRefreshed).toBe(true);
  });

  it('supports ledger, redeem, sync pull/push, and account deletion', async () => {
    const store = createMemoryStore();
    await store.setItemAsync('jarvis.auth.accessToken', 'valid-token');
    await store.setItemAsync('jarvis.auth.refreshToken', 'valid-refresh');

    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/v1/me/ledger')) {
        return jsonResponse({
          items: [
            {
              id: 'l1',
              delta_credits: -1.5,
              balance_after: 98.5,
              kind: 'chat',
              kind_label: '模型对话',
              ref_id: 'r1',
              model_id: 'gpt-6.2-astra',
              note: '',
              created_at: '2026-12-10T00:00:00Z',
            },
          ],
          total: 1,
          limit: 30,
          offset: 0,
        });
      }
      if (url.endsWith('/v1/me/redeem')) {
        return jsonResponse({
          redeemed_credits: 50,
          balance_credits: 148.5,
          code: 'CDK-TEST-50',
        });
      }
      if (url.endsWith('/v1/sync/push')) {
        const pushBody = JSON.parse(String(init?.body ?? '{}')) as {
          namespace?: string;
          records?: Array<{ record_key?: string; payload?: Record<string, unknown>; deleted?: boolean }>;
        };
        expect(pushBody.namespace).toBe('preferences');
        expect(pushBody.records).toEqual([
          {
            record_key: 'mobile_preferences',
            payload: { themePreference: 'dark' },
            deleted: false,
          },
        ]);
        return jsonResponse({
          namespace: 'preferences',
          applied: 1,
          latest_seq: 2,
        });
      }
      if (url.includes('/v1/sync/pull')) {
        expect(url).toContain('namespace=preferences');
        return jsonResponse({
          namespace: 'preferences',
          latest_seq: 2,
          records: [
            {
              record_key: 'mobile_preferences',
              payload: { themePreference: 'dark' },
              seq: 2,
              deleted: false,
              updated_at: '2026-12-10T01:00:00Z',
            },
          ],
        });
      }
      if (url.endsWith('/v1/auth/account') && init?.method === 'DELETE') {
        return jsonResponse({ deleted: true, email: 'user@example.com' });
      }
      return jsonResponse({}, 404);
    });

    const client = new JarvisHubClient({
      store,
      fetchImpl: fetchMock as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });

    const ledger = await client.getLedger(30, 0);
    expect(ledger.items).toHaveLength(1);
    const redeem = await client.redeemCode('CDK-TEST-50');
    expect(redeem.balance_credits).toBe(148.5);
    await client.syncPush([{ record_key: 'mobile_preferences', payload: { themePreference: 'dark' } }]);
    const pulled = await client.syncPull(0);
    expect(pulled.records).toHaveLength(1);

    const deleted = await client.deleteAccount({ password: 'secret' });
    expect(deleted.deleted).toBe(true);
    expect(await client.getAccessToken()).toBeNull();
    expect(client.getSnapshot().loggedIn).toBe(false);
  });

  it('throws AuthError on SSE error event and falls back to reasoning_content when content is empty', async () => {
    const store = createMemoryStore();
    await store.setItemAsync('jarvis.auth.accessToken', 'valid-token');

    const errFetch = jest.fn(async () => {
      return new Response(
        'data: {"error":{"code":"upstream_error","message":"Model Not Exist"}}\n\ndata: [DONE]\n\n',
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );
    });
    const errClient = new JarvisHubClient({
      store,
      fetchImpl: errFetch as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });
    await expect(
      errClient.streamCloudChatCompletion(
        { model: 'cloud:deepseek-flash', messages: [{ role: 'user', content: 'hi' }] },
        {},
        { onDelta: () => {} },
      ),
    ).rejects.toThrow('Model Not Exist');

    const reasoningFetch = jest.fn(async () => {
      return new Response(
        'data: {"choices":[{"delta":{"reasoning_content":"思考过程..."}}]}\n\ndata: [DONE]\n\n',
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );
    });
    const reasoningClient = new JarvisHubClient({
      store,
      fetchImpl: reasoningFetch as unknown as typeof fetch,
      initialBaseUrl: 'https://hub.example.com',
    });
    const deltas: string[] = [];
    const res = await reasoningClient.streamCloudChatCompletion(
      { model: 'cloud:deepseek-flash', messages: [{ role: 'user', content: 'hi' }] },
      {},
      { onDelta: (c) => deltas.push(c) },
    );
    expect(res.content).toBe('思考过程...');
    expect(deltas.join('')).toBe('思考过程...');
  });
});
