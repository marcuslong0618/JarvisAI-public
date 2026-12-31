import {
  DEFAULT_JARVISHUB_URL,
  jarvisHubClient,
} from '@/services/auth/authClient';
import { fetchWithRetry } from '@/services/auth/networkErrors';
import { getDatabase } from '@/services/database/connection';

/**
 * 云端系统公告服务（100% 纯 JS 实现，runtimeVersion 3.1.0）。
 *
 * - 复用现有云端地址配置（默认 https://api.trumpcard.cn）与 `fetchWithRetry`；
 * - 短超时 + 失败静默降级，绝不影响离线启动或正常聊天；
 * - 已读 ID 列表通过应用内置 SQLite `app_settings` 表持久化（含内存兜底），
 *   不新增任何原生依赖（`package.json` 未内置 `expo-notifications` 与
 *   `@react-native-async-storage/async-storage`，禁止安装）。
 */

export type AnnouncementLevel = 'info' | 'promo' | 'maintenance';
export type AnnouncementTarget = 'all' | 'console' | 'app';

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  level: AnnouncementLevel;
  target: AnnouncementTarget;
  pinned: boolean;
  active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnouncementKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type FetchLike = (
  url: string,
  init?: RequestInit,
) => Promise<Response>;

export interface FetchActiveAnnouncementsOptions {
  baseUrl?: string;
  fetchFn?: FetchLike;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

export interface AnnouncementNotificationPayload {
  id: string;
  title: string;
  body: string;
}

export type LocalNotificationDispatcher = (
  payload: AnnouncementNotificationPayload,
) => Promise<void> | void;

export const ANNOUNCEMENT_READ_IDS_STORAGE_KEY =
  'jarvis.announcements.read_ids.v1';
export const DEFAULT_ANNOUNCEMENT_TIMEOUT_MS = 4500;
export const DEFAULT_ANNOUNCEMENT_THROTTLE_MS = 5 * 60 * 1000;
export const MAX_STORED_READ_IDS = 200;

const VALID_LEVELS = new Set<AnnouncementLevel>([
  'info',
  'promo',
  'maintenance',
]);
const VALID_TARGETS = new Set<AnnouncementTarget>(['all', 'console', 'app']);

const inMemoryKv = new Map<string, string>();

/**
 * 默认持久化适配器：复用已内置的 SQLite `app_settings` 表，
 * 数据库未就绪或测试环境下自动降级到内存存储。
 */
export const defaultAnnouncementStorage: AnnouncementKeyValueStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      const db = await getDatabase();
      const row = await db.getFirstAsync<{ setting_value: string }>(
        'SELECT setting_value FROM app_settings WHERE setting_key = ?',
        [key],
      );
      if (typeof row?.setting_value === 'string') {
        inMemoryKv.set(key, row.setting_value);
        return row.setting_value;
      }
      return inMemoryKv.get(key) ?? null;
    } catch {
      return inMemoryKv.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    inMemoryKv.set(key, value);
    try {
      const db = await getDatabase();
      await db.runAsync(
        `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
         VALUES (?, ?, 'json', ?)
         ON CONFLICT(setting_key) DO UPDATE
           SET setting_value = excluded.setting_value,
               value_type = excluded.value_type,
               updated_at = excluded.updated_at`,
        [key, value, Date.now()],
      );
    } catch {
      // 静默降级：保留在内存中，不阻塞业务流程
    }
  },
};

export function resolveAnnouncementsEndpoint(baseUrl?: string): string {
  const raw = (baseUrl ?? jarvisHubClient.getBaseUrl() ?? DEFAULT_JARVISHUB_URL)
    .trim()
    .replace(/\/+$/, '');
  const normalizedBase = raw.length > 0 ? raw : DEFAULT_JARVISHUB_URL;
  return `${normalizedBase}/v1/announcements/active?target=app`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeAnnouncementItem(
  raw: unknown,
): AnnouncementItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  if (!id || !title || !content) {
    return null;
  }

  const rawLevel =
    typeof raw.level === 'string' ? raw.level.trim().toLowerCase() : 'info';
  const level: AnnouncementLevel = VALID_LEVELS.has(
    rawLevel as AnnouncementLevel,
  )
    ? (rawLevel as AnnouncementLevel)
    : 'info';

  const rawTarget =
    typeof raw.target === 'string' ? raw.target.trim().toLowerCase() : 'all';
  const target: AnnouncementTarget = VALID_TARGETS.has(
    rawTarget as AnnouncementTarget,
  )
    ? (rawTarget as AnnouncementTarget)
    : 'all';

  const createdAt =
    typeof raw.created_at === 'string' && raw.created_at.trim().length > 0
      ? raw.created_at.trim()
      : '';
  const updatedAt =
    typeof raw.updated_at === 'string' && raw.updated_at.trim().length > 0
      ? raw.updated_at.trim()
      : createdAt;

  return {
    id,
    title,
    content,
    level,
    target,
    pinned: Boolean(raw.pinned),
    active: raw.active === undefined ? true : Boolean(raw.active),
    starts_at:
      typeof raw.starts_at === 'string' && raw.starts_at.trim().length > 0
        ? raw.starts_at.trim()
        : null,
    ends_at:
      typeof raw.ends_at === 'string' && raw.ends_at.trim().length > 0
        ? raw.ends_at.trim()
        : null,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

export function parseActiveAnnouncementsResponse(
  payload: unknown,
): AnnouncementItem[] | null {
  const list = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.items)
      ? payload.items
      : null;
  if (!list) {
    return null;
  }

  const seen = new Set<string>();
  const items: AnnouncementItem[] = [];
  for (const entry of list) {
    const item = normalizeAnnouncementItem(entry);
    if (!item || !item.active || seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    items.push(item);
  }
  return items;
}

/**
 * 静默拉取当前生效的系统公告。
 * - 使用短超时与轻量退避重试；
 * - 网络异常、超时、非 2xx 或响应结构异常时均静默返回 `null`，绝不抛错。
 */
export async function fetchActiveAnnouncements(
  options: FetchActiveAnnouncementsOptions = {},
): Promise<AnnouncementItem[] | null> {
  const fetchFn: FetchLike | undefined =
    options.fetchFn ??
    (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  if (!fetchFn) {
    return null;
  }

  const url = resolveAnnouncementsEndpoint(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_ANNOUNCEMENT_TIMEOUT_MS;
  const retryDelaysMs = options.retryDelaysMs ?? [250];

  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const response = await fetchWithRetry(
      fetchFn,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller?.signal,
      },
      {
        retryDelaysMs,
        sleep: options.sleep,
      },
    );

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as unknown;
    return parseActiveAnnouncementsResponse(json);
  } catch {
    return null;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export function normalizeReadIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const id = item.trim();
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push(id);
  }
  return result.slice(-MAX_STORED_READ_IDS);
}

export async function loadReadAnnouncementIds(
  storage: AnnouncementKeyValueStorage = defaultAnnouncementStorage,
): Promise<string[]> {
  try {
    const raw = await storage.getItem(ANNOUNCEMENT_READ_IDS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return normalizeReadIds(parsed);
  } catch {
    return [];
  }
}

export async function saveReadAnnouncementIds(
  ids: readonly string[],
  storage: AnnouncementKeyValueStorage = defaultAnnouncementStorage,
): Promise<string[]> {
  const normalized = normalizeReadIds([...ids]);
  try {
    await storage.setItem(
      ANNOUNCEMENT_READ_IDS_STORAGE_KEY,
      JSON.stringify(normalized),
    );
  } catch {
    // 静默降级
  }
  return normalized;
}

export async function markAnnouncementsAsRead(
  newIds: readonly string[],
  storage: AnnouncementKeyValueStorage = defaultAnnouncementStorage,
): Promise<string[]> {
  const existing = await loadReadAnnouncementIds(storage);
  const merged = normalizeReadIds([...existing, ...newIds]);
  return saveReadAnnouncementIds(merged, storage);
}

export function filterUnreadAnnouncements(
  items: readonly AnnouncementItem[],
  readIds: readonly string[],
): AnnouncementItem[] {
  if (items.length === 0) {
    return [];
  }
  const readSet = new Set(readIds);
  return items.filter((item) => !readSet.has(item.id));
}

export function shouldFetchAnnouncements(
  lastFetchedAtMs: number | null,
  nowMs: number,
  throttleMs: number = DEFAULT_ANNOUNCEMENT_THROTTLE_MS,
  force = false,
): boolean {
  if (force || lastFetchedAtMs === null) {
    return true;
  }
  return nowMs - lastFetchedAtMs >= throttleMs;
}

/**
 * 尝试触发本地系统通知栏提醒。
 *
 * 当前 `package.json`（runtimeVersion 3.1.0）未内置 `expo-notifications`，
 * 为严格遵守 100% 纯 JS 约束不引入任何原生依赖，此处仅在外部显式提供可用
 * dispatcher 时执行，并用 `try/catch` 静默兜底。
 */
export async function tryNotifyUnreadAnnouncement(
  item: AnnouncementItem,
  dispatcher?: LocalNotificationDispatcher | null,
): Promise<boolean> {
  if (!dispatcher) {
    return false;
  }
  try {
    await dispatcher({
      id: item.id,
      title: item.title,
      body: item.content,
    });
    return true;
  } catch {
    return false;
  }
}

export function getAnnouncementLevelLabel(level: AnnouncementLevel): string {
  switch (level) {
    case 'maintenance':
      return '系统维护';
    case 'promo':
      return '活动公告';
    case 'info':
    default:
      return '系统通知';
  }
}

export function formatAnnouncementTime(iso?: string | null): string {
  if (!iso) {
    return '';
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return '';
  }
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}
