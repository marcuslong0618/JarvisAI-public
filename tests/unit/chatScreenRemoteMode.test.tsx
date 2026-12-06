import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { setJmeRuntime } from '@/services/jme/jmeProvider';
import { setDesktopLinkForTests } from '@/stores/desktopLinkStore';
import { stopRemotePollingForTests, useRemoteSessionStore } from '@/stores/remoteSessionStore';
import { createFakeChatEngine } from './helpers/fakeChatEngine';

/**
 * V2-UNIFIED 模块 D：聊天页的双模式入口。
 *
 * 这里守的是「用户点了什么就发生什么」这一层，因为两个模式的后果完全不同：
 *
 * - 本地模式：这句话问模型，可能花钱，但不动文件；
 * - 远程模式：这句话送到电脑端，由 CLI Agent 真的改代码、占工作区写锁。
 *
 * 所以作用域栏必须按配对状态给出正确的下一步，并且远程模式下本地模型选择器必须消失
 * —— 留着它，用户会以为选了模型就能影响电脑端那一轮。
 */

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
  },
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <ChatScreen />
    </SafeAreaProvider>,
  );
}

describe('chat screen remote project mode', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    setJmeRuntime(null);
    useChatStore.getState().reset();
    useChatStore.setState({ isHydrated: true });
    setDesktopLinkForTests(null);
    useRemoteSessionStore.setState({
      project: null,
      sessionId: null,
      turns: [],
      run: null,
      liveLines: [],
      progress: null,
      phase: 'idle',
      error: null,
      supportsResume: false,
    });
  });

  afterEach(() => {
    cleanup();
    stopRemotePollingForTests();
    setChatEngine(null);
    setJmeRuntime(null);
    setDesktopLinkForTests(null);
    useChatStore.getState().reset();
  });

  it('opens the remote project sheet from the left drawer', async () => {
    setDesktopLinkForTests({
      baseUrl: 'http://192.168.1.23:7890',
      phoneId: 'phone-1',
      deviceId: 'device-1',
      deviceToken: 'jvd_token',
      deviceName: '桌面主机',
      pairedAt: '2026-12-03T10:00:00.000Z',
    });
    await renderScreen();

    expect(screen.queryByTestId('project-scope-bar')).toBeNull();
    await fireEvent.press(screen.getByTestId('chat-header-menu'));
    await waitFor(() => expect(screen.getByTestId('drawer-nav-remote')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('drawer-nav-remote'));

    await waitFor(() => expect(screen.getAllByText('远程项目').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('project-manual-input')).toBeNull();
  });

  it('shows the run banner and remote header pill, and allows exiting remote mode', async () => {
    useRemoteSessionStore.setState({
      project: {
        project_id: 'demo',
        name: 'Demo',
        path: '/srv/demo',
        status: 'ok',
        default_agent: 'claude',
        agents: [],
        available_agents: ['claude'],
        runnable: true,
        locked: false,
        git: { branch: 'main', dirty_count: 0 },
        last_session_id: null,
      },
      phase: 'ready',
    });
    await renderScreen();

    expect(screen.getByTestId('remote-run-banner')).toBeTruthy();
    expect(screen.getAllByText(/远程 · Demo/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('header-exit-remote')).toBeTruthy();
    expect(screen.queryByLabelText('选择模型')).toBeNull();
  });

  it('routes the composer to the desktop and keeps the text on failure', async () => {
    const send = jest.fn(async (_text: string) => false);
    useRemoteSessionStore.setState({
      project: {
        project_id: 'demo',
        name: 'Demo',
        path: '/srv/demo',
        status: 'ok',
        default_agent: 'claude',
        agents: [],
        available_agents: ['claude'],
        runnable: true,
        locked: false,
        git: { branch: 'main', dirty_count: 0 },
        last_session_id: null,
      },
      phase: 'ready',
      send,
    });
    await renderScreen();

    await fireEvent.changeText(screen.getByLabelText('消息输入框'), '把首页改成暗色');
    await fireEvent.press(screen.getByLabelText('发送消息'));

    await waitFor(() => expect(send).toHaveBeenCalledWith('把首页改成暗色'));
    // The append failed, so the operator must get their words back instead of losing
    // them to a message that never reached the computer.
    await waitFor(() =>
      expect(screen.getByLabelText('消息输入框').props.value).toBe('把首页改成暗色'),
    );
    // Nothing was written to the local chat store: remote turns are not local history.
    const state = useChatStore.getState();
    expect(state.currentConversationId).toBeNull();
  });
});
