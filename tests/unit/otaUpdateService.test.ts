import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mockCheckForUpdateAsync = jest.fn<() => Promise<{ isAvailable: boolean }>>();
const mockFetchUpdateAsync = jest.fn<() => Promise<{ isNew: boolean }>>();
const mockReloadAsync = jest.fn<() => Promise<void>>();

jest.mock('expo-updates', () => ({
  __esModule: true,
  isEnabled: true,
  channel: 'production',
  runtimeVersion: '2.2.0',
  updateId: 'update-123',
  checkForUpdateAsync: (...args: unknown[]) =>
    (mockCheckForUpdateAsync as (...a: unknown[]) => unknown)(...args),
  fetchUpdateAsync: (...args: unknown[]) =>
    (mockFetchUpdateAsync as (...a: unknown[]) => unknown)(...args),
  reloadAsync: (...args: unknown[]) =>
    (mockReloadAsync as (...a: unknown[]) => unknown)(...args),
}));

const mockUpdates = jest.requireMock('expo-updates') as {
  isEnabled: boolean;
  channel: string | null;
  runtimeVersion: string | null;
  updateId: string | null;
};

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      updates: {
        url: 'https://u.expo.dev/11111111-2222-3333-4444-555555555555',
      },
    },
  },
}));

const mockConstants = (
  jest.requireMock('expo-constants') as {
    default: { expoConfig: { updates: { url: string } } };
  }
).default;

const mockGetAppInfo = jest.fn();
jest.mock('@/services/appInfo', () => ({
  getAppInfo: () => mockGetAppInfo(),
}));

import {
  applyOtaUpdate,
  checkAndDownloadOtaUpdate,
  checkForOtaUpdateSilently,
  compareSemver,
  getOtaUpdateInfo,
  isUpdatesUrlConfigured,
} from '@/services/updates/otaUpdateService';

function createFetchResponse(ok: boolean, body: unknown, status = 200) {
  return jest.fn(async () => ({
    ok,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

describe('otaUpdateService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdates.isEnabled = true;
    mockUpdates.channel = 'production';
    mockUpdates.runtimeVersion = '2.2.0';
    mockUpdates.updateId = 'update-123';
    mockConstants.expoConfig.updates.url =
      'https://u.expo.dev/11111111-2222-3333-4444-555555555555';
    mockGetAppInfo.mockReturnValue({
      appName: 'JarvisAI',
      version: '2.2.0',
      packageVersion: '2.2.0',
      runtimeKind: 'standalone',
    });
  });

  test('compareSemver handles v-prefixed and multi-part versions', () => {
    expect(compareSemver('2.2.0', 'v2.3.0')).toBe(1);
    expect(compareSemver('2.2.0', 'v2.2.0')).toBe(0);
    expect(compareSemver('2.2.1', 'v2.2.0')).toBe(-1);
  });

  test('isUpdatesUrlConfigured detects placeholder TO_FILL url', () => {
    expect(isUpdatesUrlConfigured()).toBe(true);
    mockConstants.expoConfig.updates.url =
      'https://u.expo.dev/TO_FILL_RUN_eas_build_configure';
    expect(isUpdatesUrlConfigured()).toBe(false);
  });

  test('Expo Go skips expo-updates and checks GitHub Releases instead', async () => {
    mockGetAppInfo.mockReturnValue({
      appName: 'JarvisAI',
      version: '2.2.0',
      packageVersion: '2.2.0',
      runtimeKind: 'expo-go',
    });

    const info = getOtaUpdateInfo();
    expect(info.isExpoGo).toBe(true);
    expect(info.isSupported).toBe(false);
    expect(info.statusLabel).toBe('开发预览模式');

    const silentResult = await checkForOtaUpdateSilently();
    expect(silentResult.status).toBe('expo-go');

    const fetchNewer = createFetchResponse(true, {
      tag_name: 'v2.3.0',
      html_url: 'https://github.com/marcuslong0618/JarvisAI-public/releases/tag/v2.3.0',
    });
    const manualNewer = await checkAndDownloadOtaUpdate({ fetchImpl: fetchNewer });
    expect(manualNewer.status).toBe('release-available');
    expect(manualNewer.latestVersion).toBe('2.3.0');
    expect(mockCheckForUpdateAsync).not.toHaveBeenCalled();

    const fetchSame = createFetchResponse(true, {
      tag_name: 'v2.2.0',
      html_url: 'https://github.com/marcuslong0618/JarvisAI-public/releases/tag/v2.2.0',
    });
    const manualSame = await checkAndDownloadOtaUpdate({ fetchImpl: fetchSame });
    expect(manualSame.status).toBe('up-to-date');
  });

  test('silently checks and downloads available update in standalone build', async () => {
    mockCheckForUpdateAsync.mockResolvedValue({ isAvailable: true });
    mockFetchUpdateAsync.mockResolvedValue({ isNew: true });

    const result = await checkForOtaUpdateSilently();
    expect(result.status).toBe('ready');
    expect(result.fetchedNewUpdate).toBe(true);
    expect(mockCheckForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(mockFetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(mockReloadAsync).not.toHaveBeenCalled();
  });

  test('manual check falls back to GitHub Releases when no OTA update is available', async () => {
    mockCheckForUpdateAsync.mockResolvedValue({ isAvailable: false });
    const fetchSame = createFetchResponse(true, {
      tag_name: 'v2.2.0',
      html_url: 'https://github.com/marcuslong0618/JarvisAI-public/releases/tag/v2.2.0',
    });

    const result = await checkAndDownloadOtaUpdate({ fetchImpl: fetchSame });
    expect(result.status).toBe('up-to-date');
    expect(mockFetchUpdateAsync).not.toHaveBeenCalled();
  });

  test('standalone build with unconfigured updates.url hints eas init', async () => {
    mockConstants.expoConfig.updates.url =
      'https://u.expo.dev/TO_FILL_RUN_eas_build_configure';
    const fetchSame = createFetchResponse(true, {
      tag_name: 'v2.2.0',
      html_url: 'https://github.com/marcuslong0618/JarvisAI-public/releases/tag/v2.2.0',
    });

    const result = await checkAndDownloadOtaUpdate({ fetchImpl: fetchSame });
    expect(result.status).toBe('up-to-date');
    expect(result.message).toContain('eas init');
    expect(mockCheckForUpdateAsync).not.toHaveBeenCalled();
  });

  test('manual check downloads new OTA update and applyOtaUpdate reloads app', async () => {
    mockCheckForUpdateAsync.mockResolvedValue({ isAvailable: true });
    mockFetchUpdateAsync.mockResolvedValue({ isNew: true });
    mockReloadAsync.mockResolvedValue(undefined);

    const result = await checkAndDownloadOtaUpdate();
    expect(result.status).toBe('ready');
    expect(result.fetchedNewUpdate).toBe(true);

    await applyOtaUpdate();
    expect(mockReloadAsync).toHaveBeenCalledTimes(1);
  });

  test('catches check errors safely without throwing', async () => {
    mockCheckForUpdateAsync.mockRejectedValue(new Error('Network timeout'));
    const failingFetch = jest.fn(async () => {
      throw new Error('GitHub unreachable');
    }) as unknown as typeof fetch;

    const silentResult = await checkForOtaUpdateSilently();
    expect(silentResult.status).toBe('error');
    expect(silentResult.error).toContain('Network timeout');

    const manualResult = await checkAndDownloadOtaUpdate({ fetchImpl: failingFetch });
    expect(manualResult.status).toBe('error');
    expect(manualResult.error).toContain('GitHub unreachable');
  });
});
