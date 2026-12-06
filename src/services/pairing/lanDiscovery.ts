/**
 * V2-UNIFIED 模块 C（手机端）：局域网发现 + 6 位核对码配对。
 *
 * 全程只用 `fetch`，不引入任何需要 `expo prebuild` 的原生 socket/mDNS 模块 ——
 * 这正是任务书的硬要求：手机端必须 100% 能在 Expo Go 里跑。
 *
 * 流程（与 `desktop/daemon/app/api/discovery.py` 一一对应）：
 *
 *   1. `subnetScan()`   对当前网段的 `/24` 逐个探测 `/api/v1/discovery/beacon`；
 *   2. `announce()`     向找到的电脑报到，换回一条**私有** `watch_token` 通道；
 *   3. `pollEvents()`   长轮询该通道，等待电脑端推下来的核对码；
 *   4. `respond()`      人比对完两块屏幕上的数字后，按同意/拒绝；
 *   5. 成功后把**设备令牌**写入 SecureStore，地址写入 app_settings。
 *
 * 安全边界（每条都对应一个测试）：
 *
 * - `watch_token` / 设备令牌只进 `expo-secure-store`，绝不进 SQLite、日志、
 *   导航参数；
 * - 所有错误信息走固定中文文案，不拼接服务端原文（服务端可能回显输入）；
 * - 探测阶段只认 `service === 'jarvisai-desktop'` 且 `beacon_version >= 2`
 *   的响应，避免把随便一个 7890 端口的 HTTP 服务当成电脑端。
 */

import * as Network from 'expo-network';

/** 与 `desktop/daemon/app/config.py` 的 `DEFAULT_PORT` 保持一致。 */
export const DEFAULT_DESKTOP_PORT = 7890;
export const BEACON_PATH = '/api/v1/discovery/beacon';
export const ANNOUNCE_PATH = '/api/v1/discovery/announce';
export const EVENTS_PATH = '/api/v1/discovery/events';
export const LEAVE_PATH = '/api/v1/discovery/leave';
export const RESPOND_PATH = '/api/v1/pairing/respond';
export const BEACON_VERSION = 2;

/** 单次探测超时。450 ms 是「同网段有主机但没在监听」与「这台没开机」的分界。 */
export const PROBE_TIMEOUT_MS = 450;
/** 每批并发数：28 台一批时在 iOS 上不会撞到 fetch 连接数上限。 */
export const PROBE_BATCH = 28;
export const PROBE_TOTAL_MS = 6_000;
export const ANNOUNCE_TIMEOUT_MS = 6_000;
export const RESPOND_TIMEOUT_MS = 8_000;
/** 服务端把长轮询上限钉在 25 s；这里留一点余量给网络抖动。 */
export const POLL_TIMEOUT_S = 20;

export type DiscoveryErrorCode =
  | 'no_network'
  | 'no_desktop'
  | 'unreachable'
  | 'timeout'
  | 'bad_response'
  | 'watch_invalid'
  | 'phone_offline'
  | 'pairing_not_found'
  | 'pairing_answered'
  | 'pairing_expired'
  | 'pairing_code_invalid'
  | 'pairing_too_many_attempts'
  | 'pairing_phone_mismatch'
  | 'cancelled';

const MESSAGES: Record<DiscoveryErrorCode, string> = {
  no_network: '手机没有连上 Wi-Fi，无法搜索电脑。',
  no_desktop: '同一网络里没有找到电脑端。请确认电脑端已启动并允许局域网连接。',
  unreachable: '连不上电脑，请确认手机与电脑在同一网络。',
  timeout: '连接电脑超时，请检查网络后重试。',
  bad_response: '电脑返回了无法识别的数据。',
  watch_invalid: '等待通道已失效，请重新打开开关。',
  phone_offline: '手机已被电脑端判定离线，请重新打开开关。',
  pairing_not_found: '这个配对请求已经不存在了，请在电脑端重新发起。',
  pairing_answered: '这个配对请求已经处理过了。',
  pairing_expired: '核对码已过期，请在电脑端重新发起配对。',
  pairing_code_invalid: '核对码不正确。',
  pairing_too_many_attempts: '核对码错误次数过多，请在电脑端重新发起配对。',
  pairing_phone_mismatch: '这个配对请求不属于本机。',
  cancelled: '已取消。',
};

export class DiscoveryError extends Error {
  constructor(
    readonly code: DiscoveryErrorCode,
    message?: string,
    readonly status: number | null = null,
  ) {
    super(message ?? MESSAGES[code]);
    this.name = 'DiscoveryError';
  }
}

function fail(code: DiscoveryErrorCode, status: number | null = null): never {
  throw new DiscoveryError(code, MESSAGES[code], status);
}

// ----------------------------------------------------------------------- beacon

export interface Beacon {
  baseUrl: string;
  deviceName: string;
  platform: string;
  platformLabel: string;
  nodeId: string;
  port: number;
  version: string;
  lanEnabled: boolean;
  /** 该电脑端是否已经能接活（用来在 UI 上区分「找到了但没开」与「找到了可用」）。 */
  challengeTtl: number;
  features: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

/**
 * 把 beacon 响应翻成 `Beacon`；不是我们的服务就返回 `null`（不是错误）。
 *
 * 单独抽出来是因为这段判定是探测的核心：网段里可能有几十台机器的 7890 端口
 * 都在应答，只有真正符合契约的那个才应该被认成电脑端。
 */
export function parseBeacon(payload: unknown, baseUrl: string): Beacon | null {
  const row = asRecord(payload);
  if (row === null) return null;
  if (row.service !== 'jarvisai-desktop') return null;
  const beaconVersion = asInt(row.beacon_version);
  if (beaconVersion === null || beaconVersion < BEACON_VERSION) return null;
  const pairing = asRecord(row.pairing);
  return {
    baseUrl,
    deviceName: asText(row.device_name) ?? '电脑端',
    platform: asText(row.platform) ?? '',
    platformLabel: asText(row.platform_label) ?? asText(row.platform) ?? '',
    nodeId: asText(row.node_id) ?? '',
    port: asInt(row.listen_port) ?? DEFAULT_DESKTOP_PORT,
    version: asText(row.version) ?? '',
    lanEnabled: row.lan_enabled === true,
    challengeTtl: pairing !== null ? asInt(pairing.challenge_ttl) ?? 0 : 0,
    features: Array.isArray(row.features)
      ? row.features.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

async function probeHost(
  ip: string,
  port: number,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Beacon | null> {
  const baseUrl = `http://${ip}:${port}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl}${BEACON_PATH}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return parseBeacon(await response.json(), baseUrl);
  } catch {
    // Every failure mode here means the same thing: not a desktop daemon.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 当前 Wi-Fi 的 `/24` 前缀（`192.168.1.x` → `192.168.1`）。 */
export function subnetPrefix(ip: string): string | null {
  const parts = String(ip ?? '').trim().split('.');
  if (parts.length !== 4) return null;
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
  }
  return parts.slice(0, 3).join('.');
}

export interface ScanOptions {
  fetchImpl?: typeof fetch;
  port?: number;
  /** 覆盖默认网段；测试用。生产环境永远从 `expo-network` 读。 */
  prefix?: string;
  timeoutMs?: number;
  batchSize?: number;
  /** 探测进度回调（已探测台数 / 总台数），用于 UI 上的进度条。 */
  onProgress?: (done: number, total: number) => void;
  /** 一旦找到就提前结束（默认 true：手机端不需要把整个网段扫完）。 */
  firstOnly?: boolean;
}

export interface ScanResult {
  desktop: Beacon | null;
  /** 找到的所有电脑端（同一 Wi-Fi 上可能有多台）。 */
  desktops: Beacon[];
  tunedTo: string | null;
  prefix: string | null;
}

/**
 * 扫描当前 `/24` 网段，找出所有电脑端。
 *
 * 为什么不是 mDNS：`react-native-zeroconf` 需要原生模块，Expo Go 用不了；
 * 而 254 个 HTTP 探测在 28 并发下通常 1–3 秒就能扫完，代价可以接受。
 */
export async function scanLan(options: ScanOptions = {}): Promise<ScanResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const port = options.port ?? DEFAULT_DESKTOP_PORT;
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const batchSize = Math.max(1, options.batchSize ?? PROBE_BATCH);
  const firstOnly = options.firstOnly ?? true;

  let prefix = options.prefix ?? null;
  let ownIp: string | null = null;
  if (prefix === null) {
    let info: Network.NetworkState | null = null;
    try {
      info = await Network.getNetworkStateAsync();
    } catch {
      info = null;
    }
    if (info?.isConnected === false || info?.type === Network.NetworkStateType.CELLULAR) {
      fail('no_network');
    }
    try {
      ownIp = await Network.getIpAddressAsync();
    } catch {
      ownIp = null;
    }
    prefix = subnetPrefix(ownIp ?? '');
    if (prefix === null || prefix === '0.0.0' || prefix === '127.0.0') {
      fail('no_network');
    }
  }

  const hosts: string[] = [];
  for (let index = 1; index <= 254; index += 1) {
    hosts.push(`${prefix}.${index}`);
  }

  const found: Beacon[] = [];
  const deadline = Date.now() + PROBE_TOTAL_MS;
  for (let start = 0; start < hosts.length; start += batchSize) {
    if (firstOnly && found.length > 0) break;
    if (Date.now() > deadline) break;
    const batch = hosts.slice(start, start + batchSize);
    const results = await Promise.all(
      batch.map((ip) => probeHost(ip, port, timeoutMs, fetchImpl)),
    );
    for (const beacon of results) {
      if (beacon !== null) found.push(beacon);
    }
    options.onProgress?.(Math.min(start + batchSize, hosts.length), hosts.length);
  }

  // Prefer a desktop that is actually listening on the LAN; a loopback-only daemon
  // answers the probe (we reached it) but would not be reachable for long.
  const ordered = [...found].sort((left, right) => {
    if (left.lanEnabled !== right.lanEnabled) return left.lanEnabled ? -1 : 1;
    return left.deviceName.localeCompare(right.deviceName);
  });

  if (ordered.length === 0) fail('no_desktop');
  return { desktop: ordered[0] ?? null, desktops: ordered, tunedTo: ownIp, prefix };
}

/** 手动输入地址时的探测（跳过整个网段扫描）。 */
export async function probeAddress(
  baseUrl: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<Beacon> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const normalized = String(baseUrl ?? '').trim().replace(/\/+$/, '');
  const match = /^(https?):\/\/(\[[0-9a-f:.]+\]|[A-Za-z0-9._-]+)(?::(\d{1,5}))?$/i.exec(normalized);
  if (match === null) fail('no_desktop');
  const beacon = await probeHost(
    `${match[2]}`,
    match[3] !== undefined ? Number(match[3]) : DEFAULT_DESKTOP_PORT,
    options.timeoutMs ?? PROBE_TIMEOUT_MS,
    fetchImpl,
  );
  if (beacon === null) fail('no_desktop');
  return beacon;
}

// --------------------------------------------------------------------- announce

export interface AnnounceInput {
  phoneId: string;
  deviceName: string;
  os: string;
  appVersion?: string;
}

export interface AnnounceResult {
  phoneId: string;
  /** 只进 SecureStore；调用方负责持久化，绝不打日志。 */
  watchToken: string;
  deviceName: string;
  platform: string;
  platformLabel: string;
  presenceTtl: number;
  pollTimeout: number;
  manualIpHint: boolean;
  serverTime: string;
}

export async function announce(
  baseUrl: string,
  input: AnnounceInput,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<AnnounceResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? ANNOUNCE_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${ANNOUNCE_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        phone_id: input.phoneId,
        device_name: input.deviceName,
        os: input.os,
        app_version: input.appVersion ?? '',
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') fail('timeout');
    fail('unreachable');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) fail('bad_response', response.status);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    fail('bad_response');
  }
  const row = asRecord(payload);
  const watchToken = asText(row?.watch_token);
  const phoneId = asText(row?.phone_id);
  if (row === null || watchToken === null || phoneId === null) fail('bad_response');

  return {
    phoneId,
    watchToken,
    deviceName: asText(row.device_name) ?? '',
    platform: asText(row.platform) ?? '',
    platformLabel: asText(row.platform_label) ?? '',
    presenceTtl: asInt(row.presence_ttl) ?? 45,
    pollTimeout: asInt(row.poll_timeout) ?? POLL_TIMEOUT_S,
    manualIpHint: row.manual_ip_hint === true,
    serverTime: asText(row.server_time) ?? '',
  };
}

// ------------------------------------------------------------------ poll events

export interface PairingChallengeEvent {
  pairId: string;
  /** 已格式化的 `482-910`。 */
  code: string;
  expiresIn: number;
}

export interface PollResult {
  events: { seq: number; type: string; at: string; data: Record<string, unknown> }[];
  cursor: number;
  /** True when the phone missed events (its cursor fell behind the buffer). */
  gap: boolean;
  challenge: PairingChallengeEvent | null;
  cancelled: string | null;
}

/** 从事件里挑出配对挑战；其它事件原样保留。 */
export function extractChallenge(
  events: PollResult['events'],
): PairingChallengeEvent | null {
  for (const event of events) {
    if (event.type !== 'pairing_request') continue;
    const pairId = asText(event.data.pair_id);
    const code = asText(event.data.code);
    if (pairId === null || code === null) continue;
    return { pairId, code, expiresIn: asInt(event.data.expires_in) ?? 120 };
  }
  return null;
}

export function extractCancelled(events: PollResult['events']): string | null {
  for (const event of events) {
    if (event.type === 'pairing_cancelled') return asText(event.data.pair_id);
  }
  return null;
}

/**
 * 长轮询一次。返回时要么带来了事件，要么超时（`events: []`）。
 *
 * 用轮询而不是 SSE：Expo Go 的 `fetch` 在后台无法稳定持有 SSE 流，而 20 秒
 * 一次的长轮询能安然度过 Wi-Fi 休眠/唤醒，不会造成重连风暴。
 */
export async function pollEvents(
  baseUrl: string,
  phoneId: string,
  watchToken: string,
  since: number,
  options: { fetchImpl?: typeof fetch; timeoutSeconds?: number; signal?: AbortSignal } = {},
): Promise<PollResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutSeconds = options.timeoutSeconds ?? POLL_TIMEOUT_S;
  const params = new URLSearchParams({
    phone_id: phoneId,
    watch_token: watchToken,
    since: String(since),
    timeout: String(timeoutSeconds),
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), (timeoutSeconds + 8) * 1000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort);

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${EVENTS_PATH}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      if (options.signal?.aborted === true) fail('cancelled');
      fail('timeout');
    }
    fail('unreachable');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }

  if (response.status === 401) fail('watch_invalid', 401);
  if (response.status === 404) fail('phone_offline', 404);
  if (!response.ok) fail('bad_response', response.status);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    fail('bad_response');
  }
  const row = asRecord(payload);
  if (row === null) fail('bad_response');
  const events = Array.isArray(row.events)
    ? row.events
        .map((item) => asRecord(item))
        .filter((item): item is Record<string, unknown> => item !== null)
        .map((item) => ({
          seq: asInt(item.seq) ?? 0,
          type: asText(item.type) ?? 'unknown',
          at: asText(item.at) ?? '',
          data: asRecord(item.data) ?? {},
        }))
    : [];
  return {
    events,
    cursor: asInt(row.cursor) ?? since,
    gap: row.gap === true,
    challenge: extractChallenge(events),
    cancelled: extractCancelled(events),
  };
}

// --------------------------------------------------------------------- respond

export interface RespondInput {
  phoneId: string;
  watchToken: string;
  pairId: string;
  /** 用户在手机上看到的码；带不带横线都接受。 */
  code: string;
  decision: 'approve' | 'reject';
  os?: string;
}

export interface DeviceCredential {
  deviceId: string;
  phoneId: string;
  name: string;
  os: string;
  token: string;
  approved: boolean;
}

function statusToError(status: number): DiscoveryErrorCode {
  switch (status) {
    case 401:
      return 'pairing_code_invalid';
    case 403:
      return 'pairing_phone_mismatch';
    case 404:
      return 'pairing_not_found';
    case 410:
      return 'pairing_answered';
    case 429:
      return 'pairing_too_many_attempts';
    default:
      return 'bad_response';
  }
}

/**
 * 回答配对挑战。
 *
 * 成功时返回的 `token` 是**设备令牌**：只能读写记忆/项目/成本，进不了设置页。
 * 调用方必须立刻写进 `expo-secure-store`，不要透传进任何返回值或日志。
 */
export async function respond(
  baseUrl: string,
  input: RespondInput,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<DeviceCredential> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? RESPOND_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${RESPOND_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        phone_id: input.phoneId,
        watch_token: input.watchToken,
        pair_id: input.pairId,
        code: input.code,
        decision: input.decision,
        os: input.os ?? '',
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') fail('timeout');
    fail('unreachable');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // 410 is ambiguous on the server side ("answered" vs "expired"); read the code
    // so the UI can say the right thing instead of always blaming a replay.
    if (response.status === 410) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const code = asText(asRecord(asRecord(payload)?.error)?.code);
      fail(code === 'pairing_expired' ? 'pairing_expired' : 'pairing_answered', 410);
    }
    fail(statusToError(response.status), response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    fail('bad_response');
  }
  const row = asRecord(payload);
  if (row === null) fail('bad_response');

  if (row.approved !== true) {
    // A rejection is a successful round-trip with a negative answer.
    return {
      deviceId: '',
      phoneId: input.phoneId,
      name: '',
      os: '',
      token: '',
      approved: false,
    };
  }

  const token = asText(row.token);
  const device = asRecord(row.device);
  const deviceId = asText(device?.device_id);
  if (token === null || deviceId === null) fail('bad_response');
  return {
    deviceId,
    phoneId: asText(device?.phone_id) ?? input.phoneId,
    name: asText(device?.name) ?? '',
    os: asText(device?.os) ?? '',
    token,
    approved: true,
  };
}

/** 关掉开关时调用；失败无所谓（presence 45 秒后自然过期）。 */
export async function leave(
  baseUrl: string,
  phoneId: string,
  watchToken: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 3_000);
  try {
    await fetchImpl(`${baseUrl}${LEAVE_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ phone_id: phoneId, watch_token: watchToken }),
      signal: controller.signal,
    });
  } catch {
    /* presence expires on its own */
  } finally {
    clearTimeout(timer);
  }
}
