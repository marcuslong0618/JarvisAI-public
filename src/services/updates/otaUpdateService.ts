import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { getAppInfo, type AppRuntimeKind } from '@/services/appInfo';

export const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/marcuslong0618/JarvisAI-public/releases/latest';
export const GITHUB_RELEASES_PAGE_URL =
  'https://github.com/marcuslong0618/JarvisAI-public/releases';

export type OtaCheckStatus =
  | 'expo-go'
  | 'unsupported'
  | 'up-to-date'
  | 'ready'
  | 'release-available'
  | 'error';

export interface OtaUpdateInfo {
  appVersion: string | null;
  runtimeKind: AppRuntimeKind;
  isExpoGo: boolean;
  isSupported: boolean;
  isUpdatesConfigured: boolean;
  channel: string | null;
  runtimeVersion: string | null;
  updateId: string | null;
  statusLabel: string;
}

export interface OtaCheckResult {
  status: OtaCheckStatus;
  message: string;
  fetchedNewUpdate?: boolean;
  latestVersion?: string | null;
  releaseUrl?: string | null;
  error?: string;
}

export interface CheckOtaOptions {
  fetchImpl?: typeof fetch;
}

function isExpoGoRuntime(runtimeKind: AppRuntimeKind): boolean {
  return runtimeKind === 'expo-go';
}

/**
 * 判断 app.json 中 updates.url 是否已绑定真实 EAS Update 服务（而非占位符）。
 */
export function isUpdatesUrlConfigured(): boolean {
  const configuredUrl = Constants?.expoConfig?.updates?.url;
  if (typeof configuredUrl !== 'string') {
    return false;
  }
  const trimmed = configuredUrl.trim();
  return (
    trimmed.length > 0 &&
    !trimmed.includes('TO_FILL') &&
    trimmed.startsWith('https://')
  );
}

function isOtaCapableRuntime(runtimeKind: AppRuntimeKind): boolean {
  if (runtimeKind === 'expo-go' || runtimeKind === 'web') {
    return false;
  }
  return Boolean(Updates.isEnabled);
}

/**
 * 比较语义化版本号（如 "2.2.0" 与 "v2.3.0"）。
 * 返回：1 表示 latest > current，0 表示相等，-1 表示 latest < current。
 */
export function compareSemver(current: string, latest: string): number {
  const parse = (ver: string): number[] =>
    (ver.trim().replace(/^v/i, '').split('-')[0] ?? '')
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });

  const a = parse(current);
  const b = parse(latest);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (vb > va) return 1;
    if (vb < va) return -1;
  }
  return 0;
}

/**
 * 读取当前运行时与 OTA 热更新基础信息。
 * 在 Expo Go 下自动标记为「开发预览模式」，不会触发原生更新调用。
 */
export function getOtaUpdateInfo(): OtaUpdateInfo {
  const appInfo = getAppInfo();
  const isExpoGo = isExpoGoRuntime(appInfo.runtimeKind);
  const isSupported = isOtaCapableRuntime(appInfo.runtimeKind);
  const isUpdatesConfigured = isUpdatesUrlConfigured();

  const statusLabel = isExpoGo
    ? '开发预览模式'
    : isSupported
      ? '检查更新'
      : '未启用热更新';

  return {
    appVersion: appInfo.version ?? appInfo.packageVersion,
    runtimeKind: appInfo.runtimeKind,
    isExpoGo,
    isSupported,
    isUpdatesConfigured,
    channel: Updates.channel ?? null,
    runtimeVersion: Updates.runtimeVersion ?? null,
    updateId: Updates.updateId ?? null,
    statusLabel,
  };
}

/**
 * 请求 GitHub Releases 最新版本并与当前应用版本比对（双保险）。
 */
export async function checkGithubLatestRelease(
  currentVersion: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<OtaCheckResult> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 8000)
    : undefined;

  try {
    const response = await fetchImpl(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller?.signal,
    });
    if (!response.ok) {
      return {
        status: 'error',
        message: `GitHub 版本检查失败（HTTP ${response.status}）。`,
        error: `HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as {
      tag_name?: unknown;
      html_url?: unknown;
    };
    const rawTag =
      typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    if (rawTag.length === 0) {
      return {
        status: 'error',
        message: '未能解析到最新发布版本号。',
        error: 'missing tag_name',
      };
    }

    const latestVersion = rawTag.replace(/^v/i, '');
    const releaseUrl =
      typeof data.html_url === 'string' && data.html_url.startsWith('https://')
        ? data.html_url
        : GITHUB_RELEASES_PAGE_URL;

    if (
      currentVersion !== null &&
      compareSemver(currentVersion, latestVersion) > 0
    ) {
      return {
        status: 'release-available',
        latestVersion,
        releaseUrl,
        message: `发现新版本 v${latestVersion}（当前 v${currentVersion}），可前往 GitHub Releases 下载。`,
      };
    }

    return {
      status: 'up-to-date',
      latestVersion,
      releaseUrl,
      message: `已是最新版本（v${currentVersion ?? latestVersion}）。`,
    };
  } catch (err) {
    return {
      status: 'error',
      message: '检查版本失败，请检查网络连接后重试。',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * 启动静默检查 OTA 更新。
 * - Expo Go / Web / 未绑定 updates.url / 未启用热更新时直接安全跳过，绝不报错。
 * - 独立打包版发现可用更新时后台静默下载，等待下次启动生效。
 */
export async function checkForOtaUpdateSilently(): Promise<OtaCheckResult> {
  const info = getOtaUpdateInfo();
  if (info.isExpoGo) {
    return {
      status: 'expo-go',
      message: '开发预览模式（Expo Go），已跳过 OTA 检查',
    };
  }
  if (!info.isSupported || !info.isUpdatesConfigured) {
    return {
      status: 'unsupported',
      message: '当前构建未启用或未绑定 OTA 热更新',
    };
  }

  try {
    const checkResult = await Updates.checkForUpdateAsync();
    if (!checkResult.isAvailable) {
      return {
        status: 'up-to-date',
        message: '当前已是最新版本',
      };
    }

    const fetchResult = await Updates.fetchUpdateAsync();
    return {
      status: fetchResult.isNew ? 'ready' : 'up-to-date',
      fetchedNewUpdate: fetchResult.isNew,
      message: fetchResult.isNew
        ? '新版本已在后台下载，下次启动生效'
        : '当前已是最新版本',
    };
  } catch (err) {
    return {
      status: 'error',
      message: '静默检查更新失败',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * 手动检查应用更新：
 * 1. 独立打包版且已绑定 updates.url：优先真实调用 expo-updates 检查并下载；
 * 2. 若无 OTA 新包、未绑定 updates.url 或处于 Expo Go：自动对比 GitHub Releases 最新版本。
 */
export async function checkAndDownloadOtaUpdate(
  options: CheckOtaOptions = {},
): Promise<OtaCheckResult> {
  const info = getOtaUpdateInfo();
  const fetchImpl = options.fetchImpl ?? fetch;

  if (info.isExpoGo) {
    return checkGithubLatestRelease(info.appVersion, fetchImpl);
  }

  if (info.isSupported && info.isUpdatesConfigured) {
    try {
      const checkResult = await Updates.checkForUpdateAsync();
      if (checkResult.isAvailable) {
        const fetchResult = await Updates.fetchUpdateAsync();
        if (fetchResult.isNew) {
          return {
            status: 'ready',
            fetchedNewUpdate: true,
            message: '新版本已就绪，立即重启生效。',
          };
        }
      }
    } catch {
      // OTA 检查异常时回退到 GitHub Releases 检查，保证用户始终获得明确反馈。
    }
    return checkGithubLatestRelease(info.appVersion, fetchImpl);
  }

  const releaseResult = await checkGithubLatestRelease(info.appVersion, fetchImpl);
  if (info.isSupported && !info.isUpdatesConfigured && releaseResult.status === 'up-to-date') {
    return {
      ...releaseResult,
      message: `${releaseResult.message}（OTA 尚未绑定，请先在电脑运行 eas init）`,
    };
  }
  return releaseResult;
}

/**
 * 立即重载应用以应用已下载的 OTA 更新。
 */
export async function applyOtaUpdate(): Promise<void> {
  await Updates.reloadAsync();
}
