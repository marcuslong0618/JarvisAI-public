import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  DEVICE_FINGERPRINT_FALLBACK_KEY,
  ensureValidDeviceFingerprint,
  getOrCreateDeviceFingerprint,
  MIN_DEVICE_FINGERPRINT_LENGTH,
  resetDeviceFingerprintMemoryCacheForTest,
  type DeviceFingerprintStorage,
} from '@/services/auth/deviceFingerprint';
import { JarvisHubClient } from '@/services/auth/authClient';
import type { SecureKeyValueStore } from '@/services/security/apiKeyStore';

function createMemoryStorage(): DeviceFingerprintStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('deviceFingerprint fallback & registerCloud guard', () => {
  beforeEach(() => {
    resetDeviceFingerprintMemoryCacheForTest();
  });

  it('1. 正常原生指纹：长度 >= 16 时直接采用原生标识，不写兜底表', async () => {
    const storage = createMemoryStorage();
    const fp = await getOrCreateDeviceFingerprint({
      readNativeId: () => 'android-native-id-1234567890',
      storage,
    });
    expect(fp).toBe('android-native-id-1234567890');
    expect(fp.length).toBeGreaterThanOrEqual(MIN_DEVICE_FINGERPRINT_LENGTH);
    expect(storage.map.has(DEVICE_FINGERPRINT_FALLBACK_KEY)).toBe(false);
  });

  it('2. 原生返回空或短串：自动生成 >= 32 位高熵兜底指纹并持久化到 app_settings', async () => {
    const storage = createMemoryStorage();
    const fpEmpty = await getOrCreateDeviceFingerprint({
      readNativeId: () => '   ',
      storage,
    });
    expect(fpEmpty.startsWith('fb-')).toBe(true);
    expect(fpEmpty.length).toBeGreaterThanOrEqual(32);
    expect(storage.map.get(DEVICE_FINGERPRINT_FALLBACK_KEY)).toBe(fpEmpty);

    const storageShort = createMemoryStorage();
    const fpShort = await getOrCreateDeviceFingerprint({
      readNativeId: () => 'short_123',
      storage: storageShort,
    });
    expect(fpShort.startsWith('fb-')).toBe(true);
    expect(fpShort.length).toBeGreaterThanOrEqual(32);
  });

  it('3. 原生读取抛异常：静默降级生成有效兜底指纹，不崩溃', async () => {
    const storage = createMemoryStorage();
    const fp = await getOrCreateDeviceFingerprint({
      readNativeId: () => {
        throw new Error('Native module unavailable');
      },
      storage,
    });
    expect(fp.startsWith('fb-')).toBe(true);
    expect(fp.length).toBeGreaterThanOrEqual(32);
    expect(storage.map.get(DEVICE_FINGERPRINT_FALLBACK_KEY)).toBe(fp);
  });

  it('4. 二次调用复用同一持久化兜底指纹，且前置防御校验保证长度 >= 16', async () => {
    const storage = createMemoryStorage();
    const first = await getOrCreateDeviceFingerprint({
      readNativeId: () => null,
      storage,
    });
    const second = await getOrCreateDeviceFingerprint({
      readNativeId: () => '',
      storage,
    });
    expect(second).toBe(first);

    const guarded = await ensureValidDeviceFingerprint('too-short', {
      readNativeId: () => undefined,
      storage,
    });
    expect(guarded).toBe(first);
    expect(guarded.length).toBeGreaterThanOrEqual(MIN_DEVICE_FINGERPRINT_LENGTH);
  });

  it('registerCloud 请求体始终携带长度 >= 16 的 device_fingerprint', async () => {
    const kv = new Map<string, string>();
    const store: SecureKeyValueStore = {
      getItemAsync: async (k) => kv.get(k) ?? null,
      setItemAsync: async (k, v) => {
        kv.set(k, v);
      },
      deleteItemAsync: async (k) => {
        kv.delete(k);
      },
    };
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/auth/register')) {
        capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(
          JSON.stringify({ access_token: 'acc-1', refresh_token: 'ref-1' }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/v1/me/quota')) {
        return new Response(
          JSON.stringify({
            user_id: 'u1',
            email: 'a@example.com',
            nickname: 'a',
            status: 'active',
            membership_tier: 'beta',
            balance_credits: 100,
            total_used_credits: 0,
            credit_usd_rate: 0.025,
            signup_bonus_claimed: true,
            created_at: '2026-12-31T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const client = new JarvisHubClient({
      fetchImpl: mockFetch,
      store,
    });

    await client.registerCloud({
      email: 'a@example.com',
      otp_code: '123456',
      password: 'Password123!',
      deviceFingerprint: 'short', // deliberately invalid short input
    });

    expect(capturedBodies).toHaveLength(1);
    const sentFp = capturedBodies[0]?.device_fingerprint;
    expect(typeof sentFp).toBe('string');
    expect((sentFp as string).length).toBeGreaterThanOrEqual(16);
  });
});
