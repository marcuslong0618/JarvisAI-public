import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { getDatabase } from '@/services/database/connection';

export const DEVICE_FINGERPRINT_FALLBACK_KEY = 'jarvis.device_fingerprint.fallback.v1';
export const MIN_DEVICE_FINGERPRINT_LENGTH = 16;

export interface DeviceFingerprintStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface DeviceFingerprintDeps {
  readNativeId?: () => string | null | undefined | Promise<string | null | undefined>;
  storage?: DeviceFingerprintStorage;
  randomBytes?: (length: number) => Uint8Array;
}

const inMemoryFallback = new Map<string, string>();
let inflightResolution: Promise<string> | null = null;

/**
 * 清洗设备指纹：去除空白与不安全字符，保留 `[a-zA-Z0-9._:-]`，
 * 截断至 128 字符；若长度不足 16 位返回空串。
 */
export function sanitizeDeviceFingerprint(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 128);
  return cleaned.length >= MIN_DEVICE_FINGERPRINT_LENGTH ? cleaned : '';
}

/**
 * 默认持久化适配器：复用应用内置 SQLite `app_settings` 表，
 * 数据库未就绪或测试环境下自动降级到内存缓存。
 */
export const defaultDeviceFingerprintStorage: DeviceFingerprintStorage = {
  async getItem(key: string): Promise<string | null> {
    const cached = inMemoryFallback.get(key);
    try {
      const db = await getDatabase();
      const row = await db.getFirstAsync<{ setting_value: string }>(
        'SELECT setting_value FROM app_settings WHERE setting_key = ?',
        [key],
      );
      if (typeof row?.setting_value === 'string' && row.setting_value.length > 0) {
        inMemoryFallback.set(key, row.setting_value);
        return row.setting_value;
      }
      return cached ?? null;
    } catch {
      return cached ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    inMemoryFallback.set(key, value);
    try {
      const db = await getDatabase();
      await db.runAsync(
        `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
         VALUES (?, ?, 'string', ?)
         ON CONFLICT(setting_key) DO UPDATE
           SET setting_value = excluded.setting_value,
               value_type = excluded.value_type,
               updated_at = excluded.updated_at`,
        [key, value, Date.now()],
      );
    } catch {
      // 静默降级：保留在内存中，绝不阻断注册流程
    }
  },
};

function defaultRandomBytes(length: number): Uint8Array {
  try {
    if (typeof Crypto.getRandomBytes === 'function') {
      return Crypto.getRandomBytes(length);
    }
  } catch {
    // 降级到 Web Crypto / Math.random
  }
  const buf = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  for (let i = 0; i < length; i += 1) {
    buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

export function generateFallbackDeviceFingerprint(
  randomBytes: (length: number) => Uint8Array = defaultRandomBytes,
): string {
  const bytes = randomBytes(16);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return `fb-${hex}`;
}

function defaultReadNativeId(): string | null {
  try {
    const rawConstants = Constants as unknown as {
      installationId?: string;
      sessionId?: string;
    };
    const candidates = [
      rawConstants?.installationId,
      rawConstants?.sessionId ? `${Platform.OS}-${rawConstants.sessionId}` : '',
    ];
    for (const candidate of candidates) {
      const cleaned = sanitizeDeviceFingerprint(candidate);
      if (cleaned.length >= MIN_DEVICE_FINGERPRINT_LENGTH) {
        return cleaned;
      }
    }
  } catch {
    // 原生模块读取异常时交由 SQLite 兜底
  }
  return null;
}

async function resolveDeviceFingerprintInternal(
  deps?: DeviceFingerprintDeps,
): Promise<string> {
  const readNative = deps?.readNativeId ?? defaultReadNativeId;
  const storage = deps?.storage ?? defaultDeviceFingerprintStorage;
  const randomBytes = deps?.randomBytes ?? defaultRandomBytes;

  // 1. 优先尝试读取现有原生设备标识
  try {
    const nativeRaw = await readNative();
    const nativeClean = sanitizeDeviceFingerprint(nativeRaw);
    if (nativeClean.length >= MIN_DEVICE_FINGERPRINT_LENGTH) {
      return nativeClean;
    }
  } catch {
    // 忽略原生读取异常，进入持久化兜底
  }

  // 2. 从内置 SQLite app_settings 读取已保存的兜底指纹
  try {
    const storedRaw = await storage.getItem(DEVICE_FINGERPRINT_FALLBACK_KEY);
    const storedClean = sanitizeDeviceFingerprint(storedRaw);
    if (storedClean.length >= MIN_DEVICE_FINGERPRINT_LENGTH) {
      return storedClean;
    }
  } catch {
    // 读取失败则继续生成新兜底指纹
  }

  // 3. 生成高熵随机兜底指纹并持久化到 app_settings
  const generated = generateFallbackDeviceFingerprint(randomBytes);
  await storage.setItem(DEVICE_FINGERPRINT_FALLBACK_KEY, generated).catch(() => {});
  return generated;
}

/**
 * 获取或生成稳定设备指纹（长度 100% >= 16）。
 * 使用默认依赖时对并发调用去重，避免首次冷启动竞态生成多份兜底指纹。
 */
export async function getOrCreateDeviceFingerprint(
  deps?: DeviceFingerprintDeps,
): Promise<string> {
  if (deps) {
    return resolveDeviceFingerprintInternal(deps);
  }
  if (!inflightResolution) {
    inflightResolution = resolveDeviceFingerprintInternal().finally(() => {
      inflightResolution = null;
    });
  }
  return inflightResolution;
}

/**
 * 注册/登录请求前的最后一道防御校验：
 * 若传入候选值合法则直接复用，否则自动解析/生成 >= 16 位的有效指纹。
 */
export async function ensureValidDeviceFingerprint(
  candidate?: unknown,
  deps?: DeviceFingerprintDeps,
): Promise<string> {
  const cleaned = sanitizeDeviceFingerprint(candidate);
  if (cleaned.length >= MIN_DEVICE_FINGERPRINT_LENGTH) {
    return cleaned;
  }
  const resolved = await getOrCreateDeviceFingerprint(deps);
  const verified = sanitizeDeviceFingerprint(resolved);
  if (verified.length >= MIN_DEVICE_FINGERPRINT_LENGTH) {
    return verified;
  }
  return generateFallbackDeviceFingerprint(deps?.randomBytes);
}

export function resetDeviceFingerprintMemoryCacheForTest(): void {
  inMemoryFallback.clear();
  inflightResolution = null;
}
