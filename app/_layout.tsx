import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PairingConfirmModal } from '@/components/pairing/PairingConfirmModal';
import { AndroidUpdateModal } from '@/components/updates/AndroidUpdateModal';
import { AnnouncementModal } from '@/components/announcements/AnnouncementModal';
import { useColorTheme } from '@/hooks/useColorTheme';
import { jarvisHubClient } from '@/services/auth/authClient';
import { useAnnouncementStore } from '@/stores/announcementStore';
import { useAuthStore } from '@/stores/authStore';
import { useChatStore } from '@/stores/chatStore';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAndroidUpdateStore } from '@/stores/androidUpdateStore';
import { confirmAndroidOtaBootSuccess } from '@/services/updates/androidOtaService';
import { checkForOtaUpdateSilently } from '@/services/updates/otaUpdateService';

export default function RootLayout() {
  const theme = useColorTheme();
  const hydrate = useChatStore((state) => state.hydrate);
  const hydrateSettings = useSettingsStore((state) => state.hydrate);
  const hydrateDesktopLink = useDesktopLinkStore((state) => state.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // iOS-REMEDIATION-01 / T03：启动时恢复用户最后一次选择的主题。
  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  // V2-UNIFIED：启动时读一次已配对的电脑端，让首页与设置页第一帧就显示真实状态，
  // 而不是先闪一下「未连接」。这里不发网络请求，只读 SecureStore。
  useEffect(() => {
    void hydrateDesktopLink();
  }, [hydrateDesktopLink]);

  // 启动时还原云端登录态，并监听切回前台时做单飞静默校验（网络波动不掉登录）
  const appStateRef = useRef<string>(AppState.currentState ?? 'active');
  useEffect(() => {
    void jarvisHubClient.hydrate();
    void useAuthStore.getState().hydrate();
    void useAnnouncementStore.getState().refreshSilently();

    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if ((prev === 'background' || prev === 'inactive') && nextState === 'active') {
        void jarvisHubClient.hydrate();
        void useAuthStore.getState().hydrate();
        void useAnnouncementStore.getState().refreshSilently();
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    void confirmAndroidOtaBootSuccess();
    void checkForOtaUpdateSilently();
    void useAndroidUpdateStore.getState().checkSilently();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.colors.bg },
          headerBackTitle: '返回',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.colors.bgElevated },
          headerTintColor: theme.colors.accent,
          headerTitleStyle: { color: theme.colors.text },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="files" options={{ headerShown: false }} />
        <Stack.Screen
          name="conversations"
          options={{ presentation: 'modal', title: '会话' }}
        />
        <Stack.Screen name="about" options={{ title: '关于 JarvisAI' }} />
        <Stack.Screen name="pair" options={{ title: '扫码配对' }} />
        <Stack.Screen name="licenses" options={{ title: '开源许可' }} />
        <Stack.Screen name="jailbreak" options={{ title: '破甲模式' }} />
        <Stack.Screen name="account" options={{ title: '账户与安全' }} />
        <Stack.Screen
          name="auth/oauth-callback"
          options={{ animation: 'none', headerShown: false }}
        />
        <Stack.Screen name="register" options={{ title: '注册' }} />
        <Stack.Screen name="users" options={{ title: '用户管理' }} />
      </Stack>
      {/*
        V2-UNIFIED：配对确认弹窗挂在根部，因为电脑端发起配对时用户很可能不在
        设置页。它是这条链路上唯一需要人参与的一步。
      */}
      <PairingConfirmModal />
      <AndroidUpdateModal />
      <AnnouncementModal />
    </SafeAreaProvider>
  );
}
