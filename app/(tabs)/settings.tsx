import { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Button, GroupedSection, Row, Screen, SegmentedControl } from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import type { ThemePreference } from '@/types/settings';
import { DesktopLinkSection } from '@/features/desktop/DesktopLinkSection';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { canUserAccessAdmin } from '@/services/auth/authClient';
import { HelpFeedbackModal } from '@/components/settings/HelpFeedbackModal';
import { useAuthStore } from '@/stores/authStore';
import { useChatStore } from '@/stores/chatStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useJkgStore } from '@/stores/jkgStore';
import { usePersonaStore } from '@/stores/personaStore';
import { useProviderStore } from '@/stores/providerStore';
import { getSecureStorageName } from '@/utils/platformStorageLabel';
import { useAndroidUpdateStore } from '@/stores/androidUpdateStore';
import { useAnnouncementStore } from '@/stores/announcementStore';
import { filterUnreadAnnouncements } from '@/services/announcements/announcementService';
import type { WebSearchMode } from '@/services/jai/types';
import { getAppInfo } from '@/services/appInfo';
import { WebSearchSettingsModal } from '@/features/settings/WebSearchSettingsModal';

/**
 * 设置页（极简黑白灰分组排版）。
 *
 * 结构：顶部账号区 → 通用与外观 → AI 与核心能力 → 设备互联 → 支持与关于 → 退出登录。
 */

const LANGUAGE_LABEL = '简体中文';

const THEME_OPTIONS: SegmentedControlOption<ThemePreference>[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
];

const WEB_SEARCH_MODE_OPTIONS: SegmentedControlOption<WebSearchMode>[] = [
  { label: '自动', value: 'auto' },
  { label: '强制', value: 'on' },
  { label: '关闭', value: 'off' },
];

export default function SettingsScreen() {
  const theme = useColorTheme();
  const appInfo = getAppInfo();
  const androidHasUpdate = useAndroidUpdateStore((s) => s.hasAvailableUpdate);
  const announcementItems = useAnnouncementStore((s) => s.items);
  const announcementReadIds = useAnnouncementStore((s) => s.readIds);
  const openAllAnnouncements = useAnnouncementStore(
    (s) => s.openAllAnnouncements,
  );
  const unreadAnnouncementCount = filterUnreadAnnouncements(
    announcementItems,
    announcementReadIds,
  ).length;

  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const authHydrating = useAuthStore((state) => state.authHydrating);
  const authHydrate = useAuthStore((state) => state.hydrate);
  const logout = useAuthStore((state) => state.logout);

  const themePreference = useSettingsStore((state) => state.themePreference);
  const setThemePreference = useSettingsStore((state) => state.setThemePreference);
  const jaiEnabled = useSettingsStore((state) => state.jaiEnabled);
  const setJaiEnabled = useSettingsStore((state) => state.setJaiEnabled);
  const webSearchMode = useChatStore((state) => state.webSearchMode);
  const setWebSearchMode = useChatStore((state) => state.setWebSearchMode);
  const jaiFastModelRef = useSettingsStore((state) => state.jaiFastModelRef);
  const setJaiFastModelRef = useSettingsStore((state) => state.setJaiFastModelRef);
  const hydratePersonas = usePersonaStore((state) => state.hydrate);
  const hydrateProviders = useProviderStore((state) => state.hydrate);
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore((state) => state.modelsByProvider);
  const activePersonaId = usePersonaStore((state) => state.activePersonaId);
  const personas = usePersonaStore((state) => state.personas);
  const jkgPhase = useJkgStore((state) => state.phase);
  const [webSearchOpen, setWebSearchOpen] = useState(false);
  const [jaiModelPickerOpen, setJaiModelPickerOpen] = useState(false);
  const [helpFeedbackOpen, setHelpFeedbackOpen] = useState(false);

  useEffect(() => {
    void authHydrate();
    void hydratePersonas();
    void hydrateProviders();
  }, [authHydrate, hydratePersonas, hydrateProviders]);

  const personaName =
    personas.find((persona) => persona.id === activePersonaId)?.name ?? null;

  const fastModelOptions = providers
    .filter((provider) => provider.enabled)
    .flatMap((provider) =>
      (modelsByProvider[provider.id] ?? [])
        .filter((model) => model.enabled)
        .map((model) => ({
          id: model.id,
          label: `${provider.name} · ${model.displayName}`,
        })),
    );
  const fastModelLabel =
    jaiFastModelRef === null
      ? '跟随主力模型'
      : (fastModelOptions.find((item) => item.id === jaiFastModelRef)?.label ??
          jaiFastModelRef);

  const showPrivacy = () => {
    Alert.alert(
      '隐私说明',
      `JarvisAI 是本地优先助手。数据默认保存在本机；模型请求会把必要上下文发送给所选服务商。API Key 只写入 ${getSecureStorageName()}。`,
    );
  };

  const confirmLogout = () => {
    Alert.alert('退出登录', '确定要退出当前账户吗？', [
      { text: '取消', style: 'cancel' },
      { text: '退出登录', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  return (
    <Screen onBack={() => router.navigate('/(tabs)')} scroll title="设置">
      <Pressable
        onPress={() => router.push('/account')}
        style={[styles.profile, { backgroundColor: theme.colors.bgElevated }]}
        testID="settings-profile"
      >
        <View
          style={[styles.avatar, { backgroundColor: theme.colors.bgSecondary }]}
        >
          <SymbolView
            name="person.crop.circle.fill"
            size={44}
            tintColor={theme.colors.textSecondary}
          />
        </View>
        <View style={styles.profileText}>
          <Text style={[styles.name, { color: theme.colors.text }]}>
            {user?.name ??
              (authHydrating || authStatus === 'loading' ? '正在恢复登录态…' : '未登录')}
          </Text>
          <Text style={[styles.id, { color: theme.colors.textSecondary }]}>
            {user !== null
              ? (user.email ?? '点击管理账户与安全')
              : authHydrating
                ? '正在读取本地凭据'
                : '登录后可同步账户设置'}
          </Text>
        </View>
        <SymbolView
          name="chevron.right"
          size={14}
          tintColor={theme.colors.textSecondary}
        />
      </Pressable>

      <GroupedSection title="通用与外观">
        <Row
          onPress={() => router.push('/account')}
          title="账户与安全"
        />
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>外观主题</Text>
          <View style={styles.segmentRight}>
            <SegmentedControl
              onChange={setThemePreference}
              options={THEME_OPTIONS}
              value={themePreference}
            />
          </View>
        </View>
        <Row
          title="语言设置"
          value={LANGUAGE_LABEL}
        />
        {canUserAccessAdmin(user) ? (
          <Row
            onPress={() => router.push('/users')}
            title="权限管理"
          />
        ) : null}
      </GroupedSection>

      <GroupedSection title="AI 与核心能力">
        <Row
          onPress={() => router.push('/personas')}
          title="当前人格"
          value={personaName ?? '未设置'}
        />
        <Row
          onPress={() => router.push('/providers')}
          title="Provider 管理"
        />
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text, flex: 1 }]}>
            启用智能中枢（JAI）
          </Text>
          <Switch
            ios_backgroundColor={theme.colors.bgSecondary}
            onValueChange={setJaiEnabled}
            testID="settings-jai-enabled"
            thumbColor={theme.colors.bg}
            trackColor={{ false: theme.colors.bgSecondary, true: theme.colors.text }}
            value={jaiEnabled}
          />
        </View>
        <Row
          onPress={() => setJaiModelPickerOpen(true)}
          title="轻量推理模型"
          value={fastModelLabel}
        />
        <View style={styles.themeRow} testID="settings-jai-web-search">
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>
            自动联网
          </Text>
          <View style={styles.segmentRight}>
            <SegmentedControl
              onChange={setWebSearchMode}
              options={WEB_SEARCH_MODE_OPTIONS}
              value={webSearchMode}
            />
          </View>
        </View>
        <Row
          onPress={() => router.navigate('/(tabs)/memory')}
          title="记忆"
        />
        <Row
          onPress={() => router.push('/jkg')}
          title="知识图谱"
          value={JKG_LABEL[jkgPhase]}
        />
        <Row
          onPress={() => setWebSearchOpen(true)}
          title="联网搜索"
        />
        <Row
          onPress={() => router.push('/sandbox')}
          title="Linux 沙盒"
        />
        <Row
          onPress={() => router.navigate('/(tabs)/budget')}
          title="成本控制设置"
        />
      </GroupedSection>

      <DesktopLinkSection />

      <GroupedSection title="支持与关于">
        <Row
          onPress={() => void openAllAnnouncements()}
          right={
            unreadAnnouncementCount > 0 ? (
              <View style={styles.updateDotRow}>
                <View
                  accessibilityLabel="有未读系统公告"
                  style={[
                    styles.announcementUnreadDot,
                    { backgroundColor: theme.colors.text },
                  ]}
                />
              </View>
            ) : undefined
          }
          title="系统公告"
        />
        <Row
          onPress={() => setHelpFeedbackOpen(true)}
          title="帮助与反馈"
        />
        <Row
          onPress={showPrivacy}
          title="隐私说明"
          value="查看"
        />
        <Row
          onPress={() => router.push('/licenses')}
          title="开源许可"
        />
        <Row
          onPress={() => router.push('/about')}
          right={
            Platform.OS === 'android' && androidHasUpdate ? (
              <View style={styles.updateDotRow}>
                <View
                  accessibilityLabel="有可用更新"
                  style={[
                    styles.updateDot,
                    { backgroundColor: theme.colors.danger },
                  ]}
                />
                <Text
                  style={[
                    styles.updateVersionText,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {appInfo.version ?? '未提供'}
                </Text>
              </View>
            ) : undefined
          }
          title="关于 JarvisAI"
          value={
            Platform.OS === 'android' && androidHasUpdate
              ? undefined
              : (appInfo.version ?? '未提供')
          }
        />
      </GroupedSection>

      {user !== null ? (
        <View style={styles.logoutWrap}>
          <Button
            onPress={confirmLogout}
            testID="settings-logout"
            title="退出登录"
            variant="secondary"
          />
        </View>
      ) : null}

      <WebSearchSettingsModal
        onClose={() => setWebSearchOpen(false)}
        visible={webSearchOpen}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => setJaiModelPickerOpen(false)}
        transparent
        visible={jaiModelPickerOpen}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bgElevated },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              选择轻量推理模型
            </Text>
            <ScrollView style={styles.modalList}>
              <Pressable
                onPress={() => {
                  setJaiFastModelRef(null);
                  setJaiModelPickerOpen(false);
                }}
                style={[
                  styles.modalItem,
                  { borderBottomColor: theme.colors.separator },
                ]}
              >
                <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                  跟随主力模型（默认）
                </Text>
              </Pressable>
              {fastModelOptions.map((option) => (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    setJaiFastModelRef(option.id);
                    setJaiModelPickerOpen(false);
                  }}
                  style={[
                    styles.modalItem,
                    { borderBottomColor: theme.colors.separator },
                  ]}
                >
                  <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              onPress={() => setJaiModelPickerOpen(false)}
              title="关闭"
              variant="secondary"
            />
          </View>
        </View>
      </Modal>
      <HelpFeedbackModal
        onClose={() => setHelpFeedbackOpen(false)}
        visible={helpFeedbackOpen}
      />
    </Screen>
  );
}

const JKG_LABEL = {
  idle: '未检测',
  disabled: '未启用',
  schema_not_ready: '未就绪',
  ready: '已连接',
  error: '连接失败',
} as const;

const styles = StyleSheet.create({
  profile: {
    alignItems: 'center',
    borderRadius: 16,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  avatar: {
    alignItems: 'center',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
  profileText: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.title2,
    fontWeight: '700',
  },
  id: {
    ...typography.footnote,
  },
  themeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 50,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  segmentRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  themeLabel: {
    ...typography.body,
    flexShrink: 1,
  },
  logoutWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl + spacing.lg,
  },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '65%',
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.title2,
    fontWeight: '600',
  },
  modalList: {
    maxHeight: 300,
  },
  modalItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.md,
  },
  modalItemText: {
    ...typography.body,
  },
  updateDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  updateDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  announcementUnreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  updateVersionText: {
    ...typography.body,
  },
});
