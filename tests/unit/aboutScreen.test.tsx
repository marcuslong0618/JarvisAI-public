import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
  },
}));

import { AboutScreen } from '@/features/about/AboutScreen';
import { resolveAppInfo } from '@/services/appInfo';
import { PROJECT_INFO } from '@/constants/projectInfo';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function info(version: string, build: string) {
  return resolveAppInfo({
    expoConfig: {
      name: 'JarvisAI',
      version,
      sdkVersion: '58.0.0',
      ios: { buildNumber: build },
      android: null,
    },
    iosBuildNumber: build,
    expoGoConfig: null,
    expoVersion: null,
    executionEnvironment: 'standalone',
    appOwnership: null,
    platformOS: 'ios',
    platformVersion: '18.1',
    isDev: false,
    packageVersion: '1.0.0',
    expoDependency: '~58.0.23',
  });
}

function renderAbout(appInfo: ReturnType<typeof info>) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <AboutScreen info={appInfo} />
    </SafeAreaProvider>,
  );
}

describe('about screen', () => {
  afterEach(() => {
    cleanup();
    mockPush.mockClear();
  });

  it('shows the real version and build passed from app metadata', async () => {
    await renderAbout(info('1.2.3', '42'));

    expect(screen.getByText('JarvisAI')).toBeTruthy();
    expect(screen.getByText('检查应用更新')).toBeTruthy();
    expect(screen.getByText(PROJECT_INFO.version)).toBeTruthy();
    expect(screen.getAllByText('42').length).toBeGreaterThan(0);
    expect(screen.getByText('iOS')).toBeTruthy();
    expect(screen.getByText(new RegExp(`© \\d{4} ${PROJECT_INFO.author}`))).toBeTruthy();
  });

  it('updates when the version and build change', async () => {
    await renderAbout(info('2.0.0', '7'));
    expect(screen.getByText(PROJECT_INFO.version)).toBeTruthy();
    expect(screen.queryByText('2.0.0')).toBeNull();
  });

  it('shows a different version on a later render without caching', async () => {
    await renderAbout(info('3.1.4', '108'));
    expect(screen.getByText(PROJECT_INFO.version)).toBeTruthy();
    expect(screen.queryByText('3.1.4')).toBeNull();
  });

  it('shows 未提供 instead of a fake version when metadata is missing', async () => {
    const unknown = resolveAppInfo({
      expoConfig: null,
      iosBuildNumber: null,
      platformOS: 'ios',
      platformVersion: '18.1',
      isDev: true,
      packageVersion: null,
      expoDependency: null,
    });
    await renderAbout(unknown);

    expect(screen.getAllByText('未提供').length).toBeGreaterThan(0);
    expect(screen.getByText(PROJECT_INFO.buildType)).toBeTruthy();
  });

  it('opens the real third-party license list', async () => {
    await renderAbout(info('1.2.3', '42'));

    await fireEvent.press(screen.getByText('第三方开源许可'));

    expect(mockPush).toHaveBeenCalledWith('/licenses');
  });

  it('distinguishes package.json version and Expo SDK from the app version', async () => {
    await renderAbout(info('1.2.3', '42'));

    expect(screen.getByText('package.json 版本')).toBeTruthy();
    expect(screen.getByText('Expo SDK')).toBeTruthy();
    expect(screen.getByText('58.0.0')).toBeTruthy();
    expect(screen.getByText(PROJECT_INFO.version)).toBeTruthy();
  });
});
