import { logger } from '@/utils/logger';
import type { SandboxGitCredentialSummary } from '@/services/sandbox/sandboxTypes';

/**
 * API Key 专用存储边界。
 *
 * 规则（T1.5 指令第五节）：
 * - 运行时使用 expo-secure-store（iOS Keychain），SQLite 只保存 Provider 元数据；
 * - Key 不写入 Zustand 持久化状态、普通 Logger、异常堆栈或测试快照；
 * - 删除 Provider 时同步删除对应密钥。
 *
 * 本模块是唯一允许 import expo-secure-store 的位置。
 */

export const KEY_STORAGE_PREFIX = 'jarvisai.apikey.';

/** 与 expo-secure-store 签名一致的抽象，便于测试注入。 */
export interface SecureKeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

function storageKey(providerId: string): string {
  return `${KEY_STORAGE_PREFIX}${providerId}`;
}

export class SecureKeyStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async saveApiKey(providerId: string, key: string): Promise<void> {
    const trimmed = key.trim();
    if (trimmed.length === 0) {
      throw new Error('API Key 不能为空。');
    }
    await this.backend.setItemAsync(storageKey(providerId), trimmed);
  }

  async readApiKey(providerId: string): Promise<string | null> {
    const value = await this.backend.getItemAsync(storageKey(providerId));
    return value === null || value.length === 0 ? null : value;
  }

  async hasApiKey(providerId: string): Promise<boolean> {
    return (await this.readApiKey(providerId)) !== null;
  }

  /**
   * 安全替换：先写入新值再返回，失败时保留旧值。不删除后写入，
   * 避免“写新失败 + 旧值已删”的窗口。
   */
  async replaceApiKey(providerId: string, key: string): Promise<void> {
    await this.saveApiKey(providerId, key);
  }

  async deleteApiKey(providerId: string): Promise<void> {
    await this.backend.deleteItemAsync(storageKey(providerId));
  }
}

/**
 * JME API Token 专用存储（JME-6）。
 *
 * 与 Provider API Key 隔离：独立的 SecureStore key，独立读写接口。
 * 不写入 SQLite、Zustand、日志或错误信息；本模块仍是唯一 import
 * expo-secure-store 的位置。
 */
export const JME_TOKEN_STORAGE_KEY = 'jarvisai.jme.token';

export class JmeTokenStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async saveJmeToken(token: string): Promise<void> {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      throw new Error('JME Token 不能为空。');
    }
    await this.backend.setItemAsync(JME_TOKEN_STORAGE_KEY, trimmed);
  }

  async readJmeToken(): Promise<string | null> {
    const value = await this.backend.getItemAsync(JME_TOKEN_STORAGE_KEY);
    return value === null || value.length === 0 ? null : value;
  }

  async deleteJmeToken(): Promise<void> {
    await this.backend.deleteItemAsync(JME_TOKEN_STORAGE_KEY);
  }

  async hasJmeToken(): Promise<boolean> {
    return (await this.readJmeToken()) !== null;
  }
}

let jmeTokenStoreInstance: JmeTokenStore | null = null;

export async function getJmeTokenStore(): Promise<JmeTokenStore> {
  if (jmeTokenStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    jmeTokenStoreInstance = new JmeTokenStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return jmeTokenStoreInstance;
}

/** 仅测试使用：替换 JME Token 存储。 */
export function setJmeTokenStore(backend: JmeTokenStore | null): void {
  jmeTokenStoreInstance = backend;
}

/**
 * PC-BRIDGE-01：电脑工作台令牌专用存储。
 *
 * 独立 SecureStore 键，与 Provider Key / JME Token 隔离。令牌绝不写入
 * SQLite、日志、错误信息或 URL；地址由 app_settings 的 pc_bridge.config 保存。
 */
export const PC_BRIDGE_TOKEN_STORAGE_KEY = 'jarvisai.pc-bridge.token';

export class PcBridgeTokenStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async savePcBridgeToken(token: string): Promise<void> {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      throw new Error('PC Bridge 令牌不能为空。');
    }
    await this.backend.setItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY, trimmed);
  }

  async readPcBridgeToken(): Promise<string | null> {
    const value = await this.backend.getItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY);
    return value === null || value.length === 0 ? null : value;
  }

  async deletePcBridgeToken(): Promise<void> {
    await this.backend.deleteItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY);
  }

  async hasPcBridgeToken(): Promise<boolean> {
    return (await this.readPcBridgeToken()) !== null;
  }
}

let pcBridgeTokenStoreInstance: PcBridgeTokenStore | null = null;

export async function getPcBridgeTokenStore(): Promise<PcBridgeTokenStore> {
  if (pcBridgeTokenStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    pcBridgeTokenStoreInstance = new PcBridgeTokenStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return pcBridgeTokenStoreInstance;
}

/** 仅测试使用：替换电脑工作台令牌存储。 */
export function setPcBridgeTokenStore(backend: PcBridgeTokenStore | null): void {
  pcBridgeTokenStoreInstance = backend;
}

/**
 * V2-UNIFIED 模块 C：局域网配对建立的**桌面端连接**（含设备令牌）。
 *
 * 整条连接是一个原子记录，原因很实际：
 *
 * - 设备令牌单独存、地址单独存（`pc_bridge.config`）时，两次写之间崩溃会留下
 *   「有令牌但没地址」或反过来的半截状态，界面只能显示一个无法解释的错误；
 * - 这条记录要能被整体删除 —— 用户点「断开连接」删的就是它，不能碰到 Provider
 *   Key、JME 令牌、旧的 PC Bridge 令牌（那三条属于别的连接方式）。
 *
 * 令牌明文只在 `respond()` 的响应体里出现过一次，随即落进 Keychain；
 * 它不进 SQLite、不进日志、不进导航参数、不进任何返回值。
 *
 * **watch 通道不在这里**：它是「开关开着」这件事的临时凭证，随手机重新报到而
 * 换新；持久化它只会留下一条过期的通道，让重开开关时先失败一次。
 */
export const DESKTOP_LINK_STORAGE_KEY = 'jarvisai.desktop.link';
/**
 * 手机标识。它不是密钥，但必须**跨配对稳定**：电脑端用 `phone_id` 识别
 * 「同一台手机重新配对」，从而作废旧设备而不是把设备列表塞满。所以它必须
 * 活得比连接记录长 —— 解绑时不能删。
 */
export const PHONE_ID_STORAGE_KEY = 'jarvisai.phone.id';

export interface DesktopLink {
  /** 电脑端根地址，如 `http://192.168.1.20:7890`。 */
  baseUrl: string;
  /** 手机标识：重新配对时电脑端据此作废旧凭证。 */
  phoneId: string;
  /** 电脑端签发的设备 ID（公开信息，用于界面显示与解绑）。 */
  deviceId: string;
  /** 设备令牌。唯一以明文存在于设备上的凭证。 */
  deviceToken: string;
  /** 电脑端的设备名（`MacBook Pro` 之类），仅用于界面显示。 */
  deviceName: string;
  /** 配对完成时间（ISO8601）。 */
  pairedAt: string;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 反序列化时逐字段校验：坏数据一律当作「没有连接」，绝不半信半疑地用。 */
export function parseDesktopLink(raw: string | null): DesktopLink | null {
  if (raw === null || raw.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  const link: DesktopLink = {
    baseUrl: asText(row.baseUrl),
    phoneId: asText(row.phoneId),
    deviceId: asText(row.deviceId),
    deviceToken: asText(row.deviceToken),
    deviceName: asText(row.deviceName),
    pairedAt: asText(row.pairedAt),
  };
  // ``deviceToken`` 缺了就等于没配对；地址缺了就无路可达。其余字段可以有默认值。
  if (link.deviceToken.length === 0 || link.baseUrl.length === 0) return null;
  return link;
}

export class DesktopLinkStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async saveLink(link: DesktopLink): Promise<void> {
    const payload: DesktopLink = {
      baseUrl: link.baseUrl.trim().replace(/\/+$/, ''),
      phoneId: link.phoneId.trim(),
      deviceId: link.deviceId.trim(),
      deviceToken: link.deviceToken.trim(),
      deviceName: link.deviceName.trim(),
      pairedAt: link.pairedAt || new Date().toISOString(),
    };
    if (payload.deviceToken.length === 0) {
      throw new Error('设备令牌不能为空。');
    }
    if (payload.baseUrl.length === 0) {
      throw new Error('电脑端地址不能为空。');
    }
    await this.backend.setItemAsync(DESKTOP_LINK_STORAGE_KEY, JSON.stringify(payload));
  }

  async readLink(): Promise<DesktopLink | null> {
    return parseDesktopLink(await this.backend.getItemAsync(DESKTOP_LINK_STORAGE_KEY));
  }

  async readDeviceToken(): Promise<string | null> {
    const link = await this.readLink();
    return link === null ? null : link.deviceToken;
  }

  async hasLink(): Promise<boolean> {
    return (await this.readLink()) !== null;
  }

  async clearLink(): Promise<void> {
    await this.backend.deleteItemAsync(DESKTOP_LINK_STORAGE_KEY);
  }

  /**
   * 读手机标识；没有就生成并落盘。
   *
   * 生成器由调用方注入（生产环境给 `expo-crypto` 的 `randomUUID`），这样本模块
   * 不依赖原生模块、测试也不用担心随机性。
   */
  async ensurePhoneId(generate: () => string): Promise<string> {
    const existing = await this.backend.getItemAsync(PHONE_ID_STORAGE_KEY);
    const trimmed = (existing ?? '').trim();
    if (trimmed.length > 0) return trimmed;
    const created = generate().trim();
    if (created.length === 0) {
      throw new Error('无法生成手机标识。');
    }
    await this.backend.setItemAsync(PHONE_ID_STORAGE_KEY, created);
    return created;
  }

  /**
   * 只更新令牌（设备令牌轮换时用）。地址/身份保持不变；没有既有记录时返回
   * `false` 而不是凭一个裸令牌硬造一条指向未知地址的连接。
   */
  async rotateToken(deviceToken: string, deviceId?: string): Promise<boolean> {
    const current = await this.readLink();
    if (current === null) return false;
    await this.saveLink({
      ...current,
      deviceToken,
      deviceId: deviceId !== undefined && deviceId.length > 0 ? deviceId : current.deviceId,
    });
    return true;
  }
}

let desktopLinkStoreInstance: DesktopLinkStore | null = null;

export async function getDesktopLinkStore(): Promise<DesktopLinkStore> {
  if (desktopLinkStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    desktopLinkStoreInstance = new DesktopLinkStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return desktopLinkStoreInstance;
}

/** 仅测试使用：替换桌面端连接存储。 */
export function setDesktopLinkStore(backend: DesktopLinkStore | null): void {
  desktopLinkStoreInstance = backend;
}

let secureStoreInstance: SecureKeyStore | null = null;

/**
 * 运行时单例。expo-secure-store 延迟 import，保证 Node 测试环境
 * 不加载原生模块。
 */
export async function getSecureKeyStore(): Promise<SecureKeyStore> {
  if (secureStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    secureStoreInstance = new SecureKeyStore(secureStore as unknown as SecureKeyValueStore);
  }
  return secureStoreInstance;
}

/** 仅测试使用：替换 SecureStore 后端。 */
export function setSecureKeyStore(backend: SecureKeyStore | null): void {
  secureStoreInstance = backend;
}

/**
 * UI 展示用脱敏：保留前 4 位与末 4 位，中间以 • 代替。
 * 任何日志路径不得使用本函数的“完整密钥”输入，只允许使用返回值。
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length <= 8) {
    return '•'.repeat(trimmed.length);
  }
  return `${trimmed.slice(0, 4)}${'•'.repeat(Math.min(12, trimmed.length - 8))}${trimmed.slice(-4)}`;
}

/** 供错误上报使用：确认字符串中不携带可识别的密钥形态。 */
export function assertNoSecret(material: string, key: string | null): void {
  if (key !== null && key.length > 0 && material.includes(key)) {
    // 防御性兜底：正常路径不该走到这里。只记录脱敏事件，不输出原文。
    logger.error('Secret material detected in error output; suppressed.', null);
    throw new Error('内部错误：输出包含敏感信息，已拦截。');
  }
}

/**
 * 随身编程沙盒 Git 推送凭据存储（PAT / SSH）。
 *
 * 独立 SecureStore 键，仅在短暂推送时读取，绝不写入 SQLite、Zustand 或日志。
 */
export const SANDBOX_GIT_MODE_STORAGE_ID = 'jarvisai.sandbox.git.mode';
export const SANDBOX_GIT_PAT_STORAGE_ID = 'jarvisai.sandbox.git.pat';
export const SANDBOX_GIT_SSH_STORAGE_ID = 'jarvisai.sandbox.git.ssh';
export const SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID = 'jarvisai.sandbox.git.auth_source';
export const SANDBOX_GIT_GITHUB_USER_STORAGE_ID = 'jarvisai.sandbox.git.github_user';

function computeShortFingerprint(input: string): string {
  // Non-reversible dual 32-bit FNV-1a digest (pure JS, no native crypto dependency).
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `fp:${hex1}${hex2} (${input.length}B)`;
}

export class SandboxGitCredentialStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async savePat(pat: string): Promise<void> {
    const trimmed = pat.trim();
    if (trimmed.length === 0) {
      throw new Error('Git PAT 不能为空。');
    }
    await this.backend.setItemAsync(SANDBOX_GIT_PAT_STORAGE_ID, trimmed);
    await this.backend.setItemAsync(SANDBOX_GIT_MODE_STORAGE_ID, 'pat');
    await this.backend.setItemAsync(SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID, 'pat');
    await this.backend.deleteItemAsync(SANDBOX_GIT_GITHUB_USER_STORAGE_ID);
  }

  async saveOAuthToken(accessToken: string, githubUsername?: string | null): Promise<void> {
    const trimmed = accessToken.trim();
    if (trimmed.length === 0) {
      throw new Error('GitHub 授权令牌不能为空。');
    }
    // Reuse the existing PAT slot so local git push/pull reads it without backend involvement.
    await this.backend.setItemAsync(SANDBOX_GIT_PAT_STORAGE_ID, trimmed);
    await this.backend.setItemAsync(SANDBOX_GIT_MODE_STORAGE_ID, 'pat');
    await this.backend.setItemAsync(SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID, 'oauth_device');
    const cleanUser = githubUsername?.trim() ?? '';
    if (cleanUser.length > 0) {
      await this.backend.setItemAsync(SANDBOX_GIT_GITHUB_USER_STORAGE_ID, cleanUser);
    } else {
      await this.backend.deleteItemAsync(SANDBOX_GIT_GITHUB_USER_STORAGE_ID);
    }
  }

  async saveSshKey(pem: string): Promise<void> {
    const trimmed = pem.trim();
    if (trimmed.length === 0) {
      throw new Error('SSH 私钥不能为空。');
    }
    await this.backend.setItemAsync(SANDBOX_GIT_SSH_STORAGE_ID, trimmed);
    await this.backend.setItemAsync(SANDBOX_GIT_MODE_STORAGE_ID, 'ssh');
    await this.backend.setItemAsync(SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID, 'ssh');
  }

  async getSummary(): Promise<SandboxGitCredentialSummary> {
    const [storedMode, rawPat, rawSsh, storedAuthSource, storedGithubUser] = await Promise.all([
      this.backend.getItemAsync(SANDBOX_GIT_MODE_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_PAT_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_SSH_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_GITHUB_USER_STORAGE_ID),
    ]);
    const patTrimmed = rawPat?.trim() ?? '';
    const sshTrimmed = rawSsh?.trim() ?? '';
    const hasPat = patTrimmed.length > 0;
    const hasSshKey = sshTrimmed.length > 0;

    let mode: 'none' | 'pat' | 'ssh' = 'none';
    if (storedMode === 'pat' && hasPat) {
      mode = 'pat';
    } else if (storedMode === 'ssh' && hasSshKey) {
      mode = 'ssh';
    } else if (hasPat) {
      mode = 'pat';
    } else if (hasSshKey) {
      mode = 'ssh';
    }

    let authSource: 'oauth_device' | 'pat' | 'ssh' | 'none' = 'none';
    if (mode === 'pat') {
      authSource = storedAuthSource === 'oauth_device' ? 'oauth_device' : 'pat';
    } else if (mode === 'ssh') {
      authSource = 'ssh';
    }

    const githubUsername =
      authSource === 'oauth_device' && storedGithubUser && storedGithubUser.trim().length > 0
        ? storedGithubUser.trim()
        : null;

    return {
      mode,
      hasPat,
      maskedPat: hasPat ? maskKey(patTrimmed) : null,
      hasSshKey,
      sshKeyFingerprint: hasSshKey ? computeShortFingerprint(sshTrimmed) : null,
      authSource,
      githubUsername,
    };
  }

  async readForEphemeralPush(): Promise<{
    mode: 'none' | 'pat' | 'ssh';
    pat: string | null;
    sshKey: string | null;
  }> {
    const [storedMode, rawPat, rawSsh] = await Promise.all([
      this.backend.getItemAsync(SANDBOX_GIT_MODE_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_PAT_STORAGE_ID),
      this.backend.getItemAsync(SANDBOX_GIT_SSH_STORAGE_ID),
    ]);
    const pat = rawPat !== null && rawPat.trim().length > 0 ? rawPat.trim() : null;
    const sshKey = rawSsh !== null && rawSsh.trim().length > 0 ? rawSsh.trim() : null;

    let mode: 'none' | 'pat' | 'ssh' = 'none';
    if (storedMode === 'pat' && pat !== null) {
      mode = 'pat';
    } else if (storedMode === 'ssh' && sshKey !== null) {
      mode = 'ssh';
    } else if (pat !== null) {
      mode = 'pat';
    } else if (sshKey !== null) {
      mode = 'ssh';
    }

    return { mode, pat, sshKey };
  }

  async clearAll(): Promise<void> {
    await Promise.all([
      this.backend.deleteItemAsync(SANDBOX_GIT_MODE_STORAGE_ID),
      this.backend.deleteItemAsync(SANDBOX_GIT_PAT_STORAGE_ID),
      this.backend.deleteItemAsync(SANDBOX_GIT_SSH_STORAGE_ID),
      this.backend.deleteItemAsync(SANDBOX_GIT_AUTH_SOURCE_STORAGE_ID),
      this.backend.deleteItemAsync(SANDBOX_GIT_GITHUB_USER_STORAGE_ID),
    ]);
  }
}

let sandboxGitStoreInstance: SandboxGitCredentialStore | null = null;

export async function getSandboxGitCredentialStore(): Promise<SandboxGitCredentialStore> {
  if (sandboxGitStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    sandboxGitStoreInstance = new SandboxGitCredentialStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return sandboxGitStoreInstance;
}

/** 仅测试使用：替换沙盒 Git 凭据存储。 */
export function setSandboxGitCredentialStore(
  backend: SandboxGitCredentialStore | null,
): void {
  sandboxGitStoreInstance = backend;
}
