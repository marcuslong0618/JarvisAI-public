import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { AppDrawer } from '@/components/AppDrawer';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { useChatStore } from '@/stores/chatStore';
import type { Conversation } from '@/types/chat';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      bgElevated: '#FFFFFF',
      bgSecondary: '#F2F2F7',
      separator: '#E5E5EA',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#000000',
      primaryFill: '#000000',
      primaryFillText: '#FFFFFF',
      overlay: 'rgba(0,0,0,0.4)',
      controlSelectedBg: '#E5E5EA',
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function makeSlowEngine() {
  let resolveRun: ((value: unknown) => void) | null = null;
  let capturedSignal: AbortSignal | null = null;
  const engine = {
    preflight: async () => ({
      ok: true as const,
      selection: {
        providerId: 'prv_t',
        providerName: 'Test',
        serviceType: 'pay_as_you_go' as const,
        modelId: 'mdl_t',
        modelName: 'Test Model',
        apiModelId: 'test-model',
        currency: 'CNY' as const,
        inputPerMtok: 1,
        outputPerMtok: 2,
      },
      budget: {
        totalMicroCny: 20_000_000,
        usedMicroCny: 0,
        reservedMicroCny: 0,
        remainingMicroCny: 20_000_000,
        level: 'ok' as const,
      },
    }),
    run: async (input: { signal: AbortSignal; onDelta: (c: string) => void }) => {
      capturedSignal = input.signal;
      input.onDelta('流式片段');
      return await new Promise<Record<string, unknown>>((resolve) => {
        resolveRun = resolve as (value: unknown) => void;
      });
    },
    finishLate: (content: string) => {
      resolveRun?.({
        ok: true,
        content,
        usage: null,
        usageSource: 'estimated',
        costMicroCny: 1,
        providerRequestId: null,
        finishReason: 'stop',
        latencyMs: 10,
        selection: null,
        toolTraces: [],
      });
    },
    isAborted: () => capturedSignal?.aborted ?? false,
  };
  return engine;
}

describe('Conversation deletion (AppDrawer & chatStore)', () => {
  const sampleConversations: Conversation[] = [
    {
      id: 'c_old',
      title: '旧会话',
      modelId: null,
      createdAt: 100,
      updatedAt: 100,
      lastMessageAt: 100,
    },
    {
      id: 'c_mid',
      title: '中间会话',
      modelId: null,
      createdAt: 100,
      updatedAt: 200,
      lastMessageAt: 200,
    },
    {
      id: 'c_new',
      title: '最新会话',
      modelId: null,
      createdAt: 100,
      updatedAt: 300,
      lastMessageAt: 300,
    },
  ];

  beforeEach(() => {
    useChatStore.getState().reset();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
    jest.restoreAllMocks();
  });

  it('shows confirmation alert when pressing AppDrawer delete button', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onDeleteConversation = jest.fn();

    const { getByTestId } = await render(
      <AppDrawer
        conversations={sampleConversations}
        currentConversationId="c_new"
        onClose={jest.fn()}
        onDeleteConversation={onDeleteConversation}
        onNavigate={jest.fn()}
        onNewConversation={jest.fn()}
        onSelectConversation={jest.fn()}
        onTogglePin={jest.fn()}
        pinnedIds={['c_old']}
        userInitial="J"
        visible
      />,
    );

    await fireEvent.press(getByTestId('drawer-conv-delete-c_mid'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    const cancelBtn = buttons.find((b) => b.style === 'cancel');
    const deleteBtn = buttons.find((b) => b.style === 'destructive');
    expect(cancelBtn).toBeDefined();
    expect(deleteBtn).toBeDefined();

    // Cancel does not delete
    cancelBtn?.onPress?.();
    expect(onDeleteConversation).not.toHaveBeenCalled();

    // Confirm triggers deletion
    deleteBtn?.onPress?.();
    expect(onDeleteConversation).toHaveBeenCalledWith('c_mid');
  });

  it('shows pin + delete action menu on AppDrawer long press when onDeleteConversation is provided', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onTogglePin = jest.fn();
    const onDeleteConversation = jest.fn();

    const { getByTestId } = await render(
      <AppDrawer
        conversations={sampleConversations}
        currentConversationId="c_new"
        onClose={jest.fn()}
        onDeleteConversation={onDeleteConversation}
        onNavigate={jest.fn()}
        onNewConversation={jest.fn()}
        onSelectConversation={jest.fn()}
        onTogglePin={onTogglePin}
        pinnedIds={['c_old']}
        userInitial="J"
        visible
      />,
    );

    await fireEvent(getByTestId('drawer-conv-c_old'), 'longPress');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const menuButtons = alertSpy.mock.calls[0]?.[2] ?? [];
    const unpinBtn = menuButtons.find((b) => b.text === '取消置顶');
    const deleteMenuBtn = menuButtons.find((b) => b.text === '删除会话');
    expect(unpinBtn).toBeDefined();
    expect(deleteMenuBtn).toBeDefined();

    unpinBtn?.onPress?.();
    expect(onTogglePin).toHaveBeenCalledWith('c_old');

    deleteMenuBtn?.onPress?.();
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const confirmButtons = alertSpy.mock.calls[1]?.[2] ?? [];
    confirmButtons.find((b) => b.style === 'destructive')?.onPress?.();
    expect(onDeleteConversation).toHaveBeenCalledWith('c_old');
  });

  it('switches to most recently updated remaining conversation and cleans all associated store caches', () => {
    useChatStore.setState({
      conversations: sampleConversations,
      messagesByConversation: {
        c_old: [
          {
            id: 'm_old_1',
            conversationId: 'c_old',
            role: 'user',
            content: 'old',
            status: 'done',
            isMock: false,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        c_mid: [
          {
            id: 'm_mid_1',
            conversationId: 'c_mid',
            role: 'assistant',
            content: 'mid',
            status: 'done',
            isMock: false,
            createdAt: 2,
            updatedAt: 2,
          },
        ],
        c_new: [
          {
            id: 'm_new_1',
            conversationId: 'c_new',
            role: 'assistant',
            content: 'new',
            status: 'done',
            isMock: false,
            createdAt: 3,
            updatedAt: 3,
          },
        ],
      },
      currentConversationId: 'c_new',
      pinnedConversationIds: ['c_new', 'c_old'],
      memoryNotes: { m_new_1: '已记住', m_old_1: '保留' },
      memoryUsage: {
        m_new_1: { items: [], tokens: 10, dropped: 0, truncated: false },
        m_old_1: { items: [], tokens: 5, dropped: 0, truncated: false },
      },
      toolTraces: { m_new_1: [], m_old_1: [] },
      jaiTraces: {
        m_new_1: {
          intent: 'direct_chat',
          intentSource: 'rule',
          modelTierUsed: { fastModel: null, primaryModel: 'test-model' },
          steps: [],
          pendingApproval: null,
          summary: '',
          totalDurationMs: 0,
        },
        m_old_1: {
          intent: 'direct_chat',
          intentSource: 'rule',
          modelTierUsed: { fastModel: null, primaryModel: 'test-model' },
          steps: [],
          pendingApproval: null,
          summary: '',
          totalDurationMs: 0,
        },
      },
      captureNotice: {
        conversationId: 'c_new',
        count: 1,
        projectId: null,
        projectName: null,
      },
    });

    useChatStore.getState().deleteConversation('c_new');
    const afterFirst = useChatStore.getState();
    // Should pick c_mid (updatedAt 200) over c_old (updatedAt 100), not array index 0
    expect(afterFirst.currentConversationId).toBe('c_mid');
    expect(afterFirst.pinnedConversationIds).toEqual(['c_old']);
    expect(afterFirst.memoryNotes['m_new_1']).toBeUndefined();
    expect(afterFirst.memoryNotes['m_old_1']).toBe('保留');
    expect(afterFirst.memoryUsage['m_new_1']).toBeUndefined();
    expect(afterFirst.memoryUsage['m_old_1']).toBeDefined();
    expect(afterFirst.toolTraces['m_new_1']).toBeUndefined();
    expect(afterFirst.toolTraces['m_old_1']).toBeDefined();
    expect(afterFirst.jaiTraces['m_new_1']).toBeUndefined();
    expect(afterFirst.jaiTraces['m_old_1']).toBeDefined();
    expect(afterFirst.captureNotice).toBeNull();

    // Delete remaining conversations -> currentConversationId becomes null cleanly
    useChatStore.getState().deleteConversation('c_mid');
    useChatStore.getState().deleteConversation('c_old');
    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(useChatStore.getState().currentConversationId).toBeNull();

    // Creating a new conversation after deleting all works without error
    const freshId = useChatStore.getState().createConversation();
    expect(useChatStore.getState().currentConversationId).toBe(freshId);
    expect(useChatStore.getState().conversations).toHaveLength(1);
  });

  it('aborts active streaming generation and blocks late completion from resurrecting deleted conversation', async () => {
    const slowEngine = makeSlowEngine();
    setChatEngine(slowEngine as never);

    const res = await useChatStore.getState().sendMessage('正在生成的会话');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    await waitFor(() => {
      expect(useChatStore.getState().isGenerating).toBe(true);
    });

    useChatStore.getState().deleteConversation(res.conversationId);
    expect(slowEngine.isAborted()).toBe(true);
    expect(useChatStore.getState().isGenerating).toBe(false);
    expect(useChatStore.getState().generatingConversationId).toBeNull();
    expect(useChatStore.getState().conversations).toHaveLength(0);

    // Simulate late response resolving after deletion
    slowEngine.finishLate('不应复活的内容');
    await new Promise<void>((resolve) => setTimeout(resolve, 40));

    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(useChatStore.getState().messagesByConversation[res.conversationId]).toBeUndefined();
    expect(useChatStore.getState().currentConversationId).toBeNull();
  });
});
