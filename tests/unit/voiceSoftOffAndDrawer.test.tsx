import { describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';

jest.mock(
  'expo-sharing',
  () => ({
    isAvailableAsync: jest.fn(async () => false),
    shareAsync: jest.fn(async () => undefined),
  }),
  { virtual: true },
);

jest.mock(
  'expo-speech',
  () => ({
    speak: jest.fn(),
    stop: jest.fn(async () => undefined),
    isSpeakingAsync: jest.fn(async () => false),
  }),
  { virtual: true },
);

jest.mock(
  'expo-video',
  () => ({
    useVideoPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn() })),
    VideoView: () => null,
  }),
  { virtual: true },
);

import { AppDrawer } from '@/components/AppDrawer';
import { ChatComposer } from '@/components/chat/ChatComposer';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { ENABLE_VOICE_FEATURES } from '@/services/voice/voiceFeatureFlag';
import type { CloudSessionSnapshot } from '@/services/auth/authClient';
import type { ChatMessage } from '@/types/chat';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      bg: '#FFFFFF',
      bgElevated: '#FFFFFF',
      bgSecondary: '#F2F2F7',
      controlBg: '#F2F2F7',
      cardBorder: '#E5E5EA',
      separator: '#E5E5EA',
      text: '#000000',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#000000',
      primaryFill: '#000000',
      primaryFillText: '#FFFFFF',
      userBubble: '#000000',
      userBubbleText: '#FFFFFF',
      aiBubbleText: '#000000',
      danger: '#000000',
      warning: '#000000',
      overlay: 'rgba(0,0,0,0.4)',
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('Voice soft-off & AppDrawer monochrome account entry', () => {
  it('keeps ENABLE_VOICE_FEATURES = false and hides STT, VoiceMode, and TTS buttons', async () => {
    expect(ENABLE_VOICE_FEATURES).toBe(false);

    const composer = await render(
      <ChatComposer
        isGenerating={false}
        onChangeText={() => undefined}
        onOpenVoiceMode={() => undefined}
        onSend={() => undefined}
        onStop={() => undefined}
        onVoiceToggle={() => undefined}
        value=""
      />,
    );

    expect(composer.queryByTestId('composer-voice-button')).toBeNull();
    expect(composer.queryByTestId('composer-voice-mode-button')).toBeNull();

    const msg: ChatMessage = {
      id: 'm1',
      conversationId: 'c1',
      role: 'assistant',
      content: '这是一条测试回复',
      status: 'done',
      isMock: false,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const bubble = await render(
      <MessageBubble
        message={msg}
        onLongPress={() => undefined}
        onToggleSpeak={() => undefined}
      />,
    );

    expect(bubble.queryByText(/朗读/)).toBeNull();
    expect(bubble.queryByText(/停止/)).toBeNull();
  });

  it('renders login CTA when logged out and 5-tier monochrome badges when logged in', async () => {
    const loggedOutSnapshot: CloudSessionSnapshot = {
      hydrated: true,
      loggedIn: false,
      baseUrl: 'https://api.trumpcard.cn',
      quota: null,
      models: [],
      selectedModelId: null,
      lastSyncAt: null,
    };

    const loggedOutView = await render(
      <AppDrawer
        cloudSession={loggedOutSnapshot}
        conversations={[]}
        currentConversationId={null}
        onClose={() => undefined}
        onNavigate={() => undefined}
        onNewConversation={() => undefined}
        onOpenAccount={() => undefined}
        onSelectConversation={() => undefined}
        onTogglePin={() => undefined}
        pinnedIds={[]}
        userInitial="J"
        visible
      />,
    );

    expect(loggedOutView.getByTestId('drawer-cloud-auth-cta')).toBeTruthy();
    expect(loggedOutView.getByText('登录 / 注册领免费积分')).toBeTruthy();

    const tiers = [
      { tier: 'member', expected: '普通会员' },
      { tier: 'beta', expected: '内测专属' },
      { tier: 'afdian', expected: '爱发电付费用户' },
      { tier: 'shareholder', expected: '核心股东' },
      { tier: 'partner', expected: '合作商' },
    ];

    for (const item of tiers) {
      const loggedInView = await render(
        <AppDrawer
          cloudSession={{
            hydrated: true,
            loggedIn: true,
            baseUrl: 'https://api.trumpcard.cn',
            quota: {
              user_id: 'u1',
              email: 'vip@jarvisai.cn',
              nickname: 'VIP',
              status: 'active',
              membership_tier: item.tier,
              balance_credits: 120,
              total_used_credits: 5,
              signup_bonus_claimed: true,
              created_at: '2026-12-01T00:00:00Z',
            },
            models: [],
            selectedModelId: null,
            lastSyncAt: null,
          }}
          conversations={[]}
          currentConversationId={null}
          onClose={() => undefined}
          onNavigate={() => undefined}
          onNewConversation={() => undefined}
          onOpenAccount={() => undefined}
          onSelectConversation={() => undefined}
          onTogglePin={() => undefined}
          pinnedIds={[]}
          userInitial="V"
          visible
        />,
      );

      expect(loggedInView.getByText('vip@jarvisai.cn')).toBeTruthy();
      expect(loggedInView.getByTestId('drawer-cloud-credits')).toBeTruthy();
      expect(loggedInView.getByText('120 积分')).toBeTruthy();
      expect(loggedInView.getByText(item.expected)).toBeTruthy();
    }
  });
});
