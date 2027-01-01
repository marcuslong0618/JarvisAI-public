import {
  GITHUB_API_USER_URL,
  GITHUB_DEVICE_CLIENT_ID,
  GITHUB_DEVICE_CODE_URL,
  GITHUB_DEVICE_SCOPE,
  GITHUB_DEVICE_TOKEN_URL,
  fetchGitHubAuthenticatedUser,
  pollGitHubDeviceToken,
  requestGitHubDeviceCode,
  type FetchLike,
  type GitHubDevicePollTick,
} from '@/services/sandbox/githubDeviceAuth';
import {
  SandboxGitCredentialStore,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

class MemorySecureStore implements SecureKeyValueStore {
  readonly map = new Map<string, string>();
  async getItemAsync(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.map.delete(key);
  }
}

describe('GitHub OAuth Device Flow (sandbox local git auth)', () => {
  it('requests device code with public client_id, repo read:user scope, and Accept: application/json', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      calls.push({ input, init });
      return jsonResponse({
        device_code: 'test-device-code-001',
        user_code: 'WDJB-MJHT',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 5,
      });
    };

    const res = await requestGitHubDeviceCode({ fetchImpl: mockFetch });
    expect(res).toEqual({
      deviceCode: 'test-device-code-001',
      userCode: 'WDJB-MJHT',
      verificationUri: 'https://github.com/login/device',
      expiresInSeconds: 900,
      intervalSeconds: 5,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.input).toBe(GITHUB_DEVICE_CODE_URL);
    expect(calls[0]!.init?.method).toBe('POST');
    expect((calls[0]!.init?.headers as Record<string, string>).Accept).toBe('application/json');
    const body = String(calls[0]!.init?.body);
    expect(body).toContain(`client_id=${encodeURIComponent(GITHUB_DEVICE_CLIENT_ID)}`);
    expect(body).toContain(`scope=${encodeURIComponent(GITHUB_DEVICE_SCOPE)}`);
    expect(body).not.toContain('client_secret');
  });

  it('transitions authorization_pending -> slow_down (increases interval) -> authorized', async () => {
    const sleepCalls: number[] = [];
    const ticks: GitHubDevicePollTick[] = [];
    const responses = [
      jsonResponse({ error: 'authorization_pending' }),
      jsonResponse({ error: 'slow_down', interval: 12 }),
      jsonResponse({
        access_token: 'test-gho-placeholder-token-1234',
        token_type: 'bearer',
        scope: 'repo,read:user',
      }),
    ];
    let idx = 0;
    const mockFetch: FetchLike = async (input) => {
      expect(input).toBe(GITHUB_DEVICE_TOKEN_URL);
      return responses[idx++]!;
    };

    let fakeNow = 1_000_000;
    const result = await pollGitHubDeviceToken({
      deviceCode: 'test-device-code-002',
      intervalSeconds: 5,
      expiresInSeconds: 900,
      signal: new AbortController().signal,
      fetchImpl: mockFetch,
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
        fakeNow += ms;
      },
      nowImpl: () => fakeNow,
      onTick: (tick) => ticks.push(tick),
    });

    expect(result).toEqual({
      status: 'authorized',
      accessToken: 'test-gho-placeholder-token-1234',
      tokenType: 'bearer',
      scope: 'repo,read:user',
    });
    expect(sleepCalls).toEqual([5000, 5000, 12000]);
    expect(ticks.map((t) => t.status)).toEqual(['pending', 'slow_down']);
    expect(ticks[1]!.intervalSeconds).toBe(12);
  });

  it('increments interval by 5s when slow_down omits explicit interval', async () => {
    const sleepCalls: number[] = [];
    const responses = [
      jsonResponse({ error: 'slow_down' }),
      jsonResponse({ access_token: 'test-gho-placeholder-5678', token_type: 'bearer' }),
    ];
    let idx = 0;
    const result = await pollGitHubDeviceToken({
      deviceCode: 'test-device-code-003',
      intervalSeconds: 5,
      expiresInSeconds: 300,
      signal: new AbortController().signal,
      fetchImpl: async () => responses[idx++]!,
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      },
      nowImpl: () => 0,
    });

    expect(result.status).toBe('authorized');
    expect(sleepCalls).toEqual([5000, 10000]);
  });

  it('handles access_denied and expired_token states cleanly', async () => {
    const denied = await pollGitHubDeviceToken({
      deviceCode: 'test-device-denied',
      intervalSeconds: 5,
      expiresInSeconds: 300,
      signal: new AbortController().signal,
      fetchImpl: async () => jsonResponse({ error: 'access_denied' }),
      sleepImpl: async () => {},
      nowImpl: () => 0,
    });
    expect(denied.status).toBe('denied');

    const expired = await pollGitHubDeviceToken({
      deviceCode: 'test-device-expired',
      intervalSeconds: 5,
      expiresInSeconds: 300,
      signal: new AbortController().signal,
      fetchImpl: async () => jsonResponse({ error: 'expired_token' }),
      sleepImpl: async () => {},
      nowImpl: () => 0,
    });
    expect(expired.status).toBe('expired');
  });

  it('returns expired when local deadline elapses before authorization', async () => {
    let fakeNow = 0;
    const expired = await pollGitHubDeviceToken({
      deviceCode: 'test-device-timeout',
      intervalSeconds: 10,
      expiresInSeconds: 15,
      signal: new AbortController().signal,
      fetchImpl: async () => jsonResponse({ error: 'authorization_pending' }),
      sleepImpl: async (ms) => {
        fakeNow += ms;
      },
      nowImpl: () => fakeNow,
    });
    expect(expired.status).toBe('expired');
  });

  it('cancels immediately when AbortController aborts during sleep', async () => {
    const controller = new AbortController();
    let fetchCalled = 0;
    const cancelled = await pollGitHubDeviceToken({
      deviceCode: 'test-device-cancel',
      intervalSeconds: 5,
      expiresInSeconds: 300,
      signal: controller.signal,
      fetchImpl: async () => {
        fetchCalled += 1;
        return jsonResponse({ error: 'authorization_pending' });
      },
      sleepImpl: async (_ms, signal) => {
        controller.abort();
        expect(signal.aborted).toBe(true);
      },
      nowImpl: () => 0,
    });

    expect(cancelled).toEqual({ status: 'cancelled' });
    expect(fetchCalled).toBe(0);
  });

  it('fetches authenticated GitHub user login and returns null on failure', async () => {
    const okUser = await fetchGitHubAuthenticatedUser('test-gho-user-token', {
      fetchImpl: async (input, init) => {
        expect(input).toBe(GITHUB_API_USER_URL);
        expect((init?.headers as Record<string, string>).Authorization).toBe(
          'Bearer test-gho-user-token',
        );
        return jsonResponse({ login: 'octocat', name: 'The Octocat' });
      },
    });
    expect(okUser).toEqual({ login: 'octocat', name: 'The Octocat' });

    const failUser = await fetchGitHubAuthenticatedUser('test-gho-user-token', {
      fetchImpl: async () => jsonResponse({ message: 'Bad credentials' }, 401),
    });
    expect(failUser).toBeNull();
  });

  it('persists OAuth token in existing PAT SecureStore slot with username and clears cleanly', async () => {
    const backend = new MemorySecureStore();
    const store = new SandboxGitCredentialStore(backend);
    const mockToken = 'test-gho-local-only-token-9876';

    await store.saveOAuthToken(mockToken, 'octocat');

    const summary = await store.getSummary();
    expect(summary.mode).toBe('pat');
    expect(summary.authSource).toBe('oauth_device');
    expect(summary.githubUsername).toBe('octocat');
    expect(summary.hasPat).toBe(true);
    expect(JSON.stringify(summary)).not.toContain(mockToken);

    const ephemeral = await store.readForEphemeralPush();
    expect(ephemeral.mode).toBe('pat');
    expect(ephemeral.pat).toBe(mockToken);

    await store.clearAll();
    const cleared = await store.getSummary();
    expect(cleared.mode).toBe('none');
    expect(cleared.authSource).toBe('none');
    expect(cleared.githubUsername).toBeNull();
    expect(cleared.hasPat).toBe(false);
  });
});
