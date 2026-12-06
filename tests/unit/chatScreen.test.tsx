import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { WELCOME_SUGGESTIONS } from '@/constants/welcome';
import { setJmeRuntime, type JmeRuntime } from '@/services/jme/jmeProvider';
import {
  createFakeChatEngine,
  FAKE_REPLY_TEXT,
} from './helpers/fakeChatEngine';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    push: jest.fn(),
    replace: jest.fn(),
  },
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('chat screen', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    setJmeRuntime(null);
    useChatStore.getState().reset();
    useChatStore.setState({ isHydrated: true });
  });

  afterEach(() => {
    cleanup();
    setChatEngine(null);
    setJmeRuntime(null);
    useChatStore.getState().reset();
  });

  it('shows the welcome state and sends a real message from a suggestion', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ChatScreen />
      </SafeAreaProvider>,
    );

    // 极简空态首页：展示 3 条单色线框快捷建议，无悬浮项目芯片与独立联网栏。
    expect(screen.getByTestId('welcome-minimal-state')).toBeTruthy();
    expect(screen.getByText('JarvisAI')).toBeTruthy();
    expect(screen.getByText(WELCOME_SUGGESTIONS[0]!)).toBeTruthy();
    expect(screen.getByText(WELCOME_SUGGESTIONS[1]!)).toBeTruthy();
    expect(screen.getByText(WELCOME_SUGGESTIONS[2]!)).toBeTruthy();
    expect(screen.queryByTestId('project-scope-bar')).toBeNull();
    expect(screen.queryByTestId('web-search-toggle')).toBeNull();

    await fireEvent.press(screen.getByText(WELCOME_SUGGESTIONS[1]!));

    await waitFor(() => {
      expect(screen.getByLabelText('发送消息')).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText('发送消息'));

    await waitFor(
      () => {
        expect(useChatStore.getState().isGenerating).toBe(false);
      },
      { interval: 20, timeout: 5000 },
    );

    const state = useChatStore.getState();
    const conversationId = state.currentConversationId;
    expect(conversationId).not.toBeNull();
    if (conversationId !== null) {
      const messages = state.messagesByConversation[conversationId] ?? [];
      expect(messages).toHaveLength(2);
      expect(messages[0]?.content).toBe(WELCOME_SUGGESTIONS[1]!);
      expect(messages[1]?.status).toBe('done');
      expect(messages[1]?.content).toBe(FAKE_REPLY_TEXT);
    }

    expect(screen.getByText(new RegExp(FAKE_REPLY_TEXT))).toBeTruthy();
    expect(screen.queryByLabelText('停止生成')).toBeNull();
  });

  it('挂载时不请求项目目录（P2-10）', async () => {
    const listProjects = jest.fn(async () => ({ data: [], total: 0 }));
    setJmeRuntime({
      client: { listProjects },
      tokenStore: { readJmeToken: async () => 'test-token' },
      retrieval: {},
      extraction: {},
      getSettings: async () => ({ enabled: true }),
    } as unknown as JmeRuntime);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ChatScreen />
      </SafeAreaProvider>,
    );

    expect(listProjects).not.toHaveBeenCalled();
  });
});
