import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SettingsScreen from '../../app/(tabs)/settings';
import { getAppInfo } from '@/services/appInfo';
import { useChatStore } from '@/stores/chatStore';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    get push() {
      return mockPush;
    },
    replace: jest.fn(),
  },
}));
const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('settings screen', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
    useChatStore.getState().reset();
    mockPush.mockClear();
  });

  afterEach(() => {
    cleanup();
    useSettingsStore.getState().reset();
    useChatStore.getState().reset();
  });

  it('shows the real local status and switches the theme preference', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );

    // 账户卡：未登录时显示「未登录」，不伪造用户名或 ID（截图中的 Jarvis / user_001 不得硬编码）。
    expect(screen.getByTestId('settings-profile')).toBeTruthy();
    expect(screen.getByText('未登录')).toBeTruthy();
    expect(screen.queryByText('user_001')).toBeNull();
    expect(screen.queryByText('ID: user_001')).toBeNull();

    // 极简黑白灰分组：通用与外观 / AI 与核心能力 / 设备互联 / 支持与关于。
    expect(screen.getByText('通用与外观')).toBeTruthy();
    expect(screen.getByText('AI 与核心能力')).toBeTruthy();
    expect(screen.getByText('支持与关于')).toBeTruthy();
    expect(screen.getByText('账户与安全')).toBeTruthy();
    // 未登录态按 canUserAccessAdmin(user) 隐藏管理员入口
    expect(screen.queryByText('权限管理')).toBeNull();
    // 无效占位项已隐藏
    expect(screen.queryByText('通知设置')).toBeNull();
    expect(screen.queryByText('破甲模式')).toBeNull();
    expect(screen.queryByText('语音交互')).toBeNull();
    expect(screen.getByText('外观主题')).toBeTruthy();
    expect(screen.getByText('语言设置')).toBeTruthy();
    expect(screen.getByText('成本控制设置')).toBeTruthy();
    expect(screen.getAllByText('记忆').length).toBeGreaterThan(0);
    expect(screen.getByText('帮助与反馈')).toBeTruthy();

    // 未登录时不显示退出登录。
    expect(screen.queryByText('退出登录')).toBeNull();
    expect(screen.queryByTestId('settings-logout')).toBeNull();

    await fireEvent.press(screen.getByText('深色'));
    expect(useSettingsStore.getState().themePreference).toBe('dark');

    await fireEvent.press(screen.getByText('浅色'));
    expect(useSettingsStore.getState().themePreference).toBe('light');

    await fireEvent.press(screen.getByText('跟随系统'));
    expect(useSettingsStore.getState().themePreference).toBe('system');
  });

  it('opens the real about and licenses pages and shows metadata-derived version', async () => {
    const appInfo = getAppInfo();
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );

    // 版本号来自真实安装包元数据；取不到时不显示，不写死。
    if (appInfo.version !== null) {
      expect(screen.getAllByText(appInfo.version).length).toBeGreaterThan(0);
    }

    await fireEvent.press(screen.getByText('关于 JarvisAI'));
    expect(mockPush).toHaveBeenCalledWith('/about');

    await fireEvent.press(screen.getByText('开源许可'));
    expect(mockPush).toHaveBeenCalledWith('/licenses');

    expect(screen.queryByText('检查应用更新')).toBeNull();
    const webSearchSection = screen.getByTestId('settings-jai-web-search');
    expect(webSearchSection).toBeTruthy();
    expect(useChatStore.getState().webSearchMode).toBe('auto');

    await fireEvent.press(within(webSearchSection).getByText('强制'));
    expect(useChatStore.getState().webSearchMode).toBe('on');

    await fireEvent.press(within(webSearchSection).getByText('关闭'));
    expect(useChatStore.getState().webSearchMode).toBe('off');
  });
});
