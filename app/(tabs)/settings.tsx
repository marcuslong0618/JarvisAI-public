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
import { useVoiceStore } from '@/stores/voiceStore';
import { getSecureStorageName } from '@/utils/platformStorageLabel';
import { useAndroidUpdateStore } from '@/stores/androidUpdateStore';
import { useAnnouncementStore } from '@/stores/announcementStore';
import { filterUnreadAnnouncements } from '@/services/announcements/announcementService';
import type { SpeechRatePreset } from '@/services/voice/voiceSettings';
import type { WebSearchMode } from '@/services/jai/types';
import { getAppInfo } from '@/services/appInfo';
import { WebSearchSettingsModal } from '@/features/settings/WebSearchSettingsModal';

/**
 * 设置页（按产品截图重排）。
 *
 * 结构：头部账户卡 → 账户 / 权限 / 通知 / 外观 / 语言
 *      → 成本 / 记忆 / 关于 / 帮助 → 退出登录。
 * 所有二级入口只指向真实存在的页面；未接入的能力显示「未配置」，不伪造数据。
 */

const LANGUAGE_LABEL = '简体中文';

const THEME_OPTIONS: SegmentedControlOption<ThemePreference>[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
];

const SPEECH_RATE_OPTIONS: SegmentedControlOption<SpeechRatePreset>[] = [
  { label: '慢', value: 'slow' },
  { label: '正常', value: 'normal' },
  { label: '快', value: 'fast' },
];

const STT_MODEL_OPTIONS = ['whisper-1', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe'] as const;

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
  const [sttPickerOpen, setSttPickerOpen] = useState(false);
  const [helpFeedbackOpen, setHelpFeedbackOpen] = useState(false);
  const voiceSettings = useVoiceStore((state) => state.settings);
  const hydrateVoice = useVoiceStore((state) => state.hydrate);
  const updateVoiceSettings = useVoiceStore((state) => state.updateSettings);

  useEffect(() => {
    void authHydrate();
    void hydratePersonas();
    void hydrateProviders();
    void hydrateVoice();
  }, [authHydrate, hydratePersonas, hydrateProviders, hydrateVoice]);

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
              ? `ID: ${user.id}`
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

      <GroupedSection>
        <Row
          icon={{ name: 'lock.shield.fill', tone: 'blue' }}
          onPress={() => router.push('/account')}
          title="账户与安全"
        />
        {canUserAccessAdmin(user) ? (
          <Row
            icon={{ name: 'checkmark.seal.fill', tone: 'purple' }}
            onPress={() => router.push('/users')}
            title="权限管理"
          />
        ) : null}
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'bell.fill', tone: 'blue' }}
          title="通知设置"
          value="未配置"
        />
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>外观与主题</Text>
          <SegmentedControl
            onChange={setThemePreference}
            options={THEME_OPTIONS}
            value={themePreference}
          />
        </View>
        <Row
          icon={{ name: 'globe', tone: 'purple' }}
          title="语言设置"
          value={LANGUAGE_LABEL}
        />
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'dollarsign.circle.fill', tone: 'green' }}
          onPress={() => router.navigate('/(tabs)/budget')}
          title="成本控制设置"
        />
        <Row
          icon={{ name: 'books.vertical.fill', tone: 'purple' }}
          onPress={() => router.navigate('/(tabs)/memory')}
          title="记忆"
        />
        <Row
          icon={{ name: 'info.circle.fill', tone: 'blue' }}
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
        <Row
          icon={{ name: 'questionmark.circle.fill', tone: 'blue' }}
          title="开源许可"
          onPress={() => router.push('/licenses')}
        />
        <Row
          icon={{ name: 'megaphone.fill', tone: 'blue' }}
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
          icon={{ name: 'questionmark.circle.fill', tone: 'blue' }}
          onPress={() => setHelpFeedbackOpen(true)}
          title="帮助与反馈"
        />
      </GroupedSection>

      <GroupedSection>
        <Row
          icon={{ name: 'person.crop.circle', tone: 'purple' }}
          onPress={() => router.push('/personas')}
          title="当前人格"
          value={personaName ?? '未设置'}
        />
        <Row
          icon={{ name: 'server.rack', tone: 'blue' }}
          onPress={() => router.push('/providers')}
          title="Provider 管理"
        />
        <Row
          icon={{ name: 'point.3.connected.trianglepath.dotted', tone: 'teal' }}
          onPress={() => router.push('/jkg')}
          title="知识图谱"
          value={JKG_LABEL[jkgPhase]}
        />
        <Row
          icon={{ name: 'globe', tone: 'blue' }}
          onPress={() => setWebSearchOpen(true)}
          title="联网搜索"
        />
        <Row
          icon={{ name: 'terminal', tone: 'purple' }}
          onPress={() => router.push('/sandbox')}
          title="Linux 沙盒"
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

      <GroupedSection title="智能中枢（JAI）">
        <View style={styles.themeRow}>
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>
            启用智能中枢（JAI）
          </Text>
          <Switch
            onValueChange={setJaiEnabled}
            testID="settings-jai-enabled"
            value={jaiEnabled}
          />
        </View>
        <Row
          icon={{ name: 'hare.fill', tone: 'teal' }}
          onPress={() => setJaiModelPickerOpen(true)}
          title="轻量推理模型（省钱路由）"
          value={fastModelLabel}
        />
        <View style={styles.themeRow} testID="settings-jai-web-search">
          <Text style={[styles.themeLabel, { color: theme.colors.text }]}>
            自动联网
          </Text>
          <View style={{ flex: 1 }}>
            <SegmentedControl
              onChange={setWebSearchMode}
              options={WEB_SEARCH_MODE_OPTIONS}
              value={webSearchMode}
            />
          </View>
        </View>
      </GroupedSection>

      <GroupedSection footer="语音功能暂已下线，当前版本不可使用。" title="语音交互">
        <View style={[styles.themeRow, { opacity: 0.48 }]} pointerEvents="none">
          <Text style={[styles.themeLabel, { color: theme.colors.textTertiary, flex: 1 }]}>
            语音模式下自动播报回复
          </Text>
          <View
            style={[
              styles.comingSoonPill,
              {
                backgroundColor: theme.colors.controlBg,
                borderColor: theme.colors.separator,
              },
            ]}
          >
            <Text style={[styles.comingSoonText, { color: theme.colors.textSecondary }]}>
              已下线
            </Text>
          </View>
          <Switch
            disabled
            onValueChange={() => {}}
            testID="settings-voice-autospeak"
            value={false}
          />
        </View>
        <Row
          disabled
          icon={{ name: 'waveform', tone: 'blue' }}
          right={
            <View
              style={[
                styles.comingSoonPill,
                {
                  backgroundColor: theme.colors.controlBg,
                  borderColor: theme.colors.separator,
                },
              ]}
            >
              <Text style={[styles.comingSoonText, { color: theme.colors.textSecondary }]}>
                已下线
              </Text>
            </View>
          }
          subtitle="语音功能暂已下线"
          title="语音转文字（STT）服务"
        />
        <View style={[styles.themeRow, { opacity: 0.48 }]} pointerEvents="none">
          <Text style={[styles.themeLabel, { color: theme.colors.textTertiary }]}>
            播报语速
          </Text>
          <View style={{ flex: 1 }}>
            <SegmentedControl
              disabled
              onChange={() => {}}
              options={SPEECH_RATE_OPTIONS}
              value={voiceSettings.speechRate}
            />
          </View>
          <View
            style={[
              styles.comingSoonPill,
              {
                backgroundColor: theme.colors.controlBg,
                borderColor: theme.colors.separator,
              },
            ]}
          >
            <Text style={[styles.comingSoonText, { color: theme.colors.textSecondary }]}>
              已下线
            </Text>
          </View>
        </View>
      </GroupedSection>

      <GroupedSection title="高级">
        <Row
          disabled
          icon={{ name: 'lock.slash.fill', tone: 'orange' }}
          right={
            <View
              style={[
                styles.comingSoonPill,
                {
                  backgroundColor: theme.colors.controlBg,
                  borderColor: theme.colors.separator,
                },
              ]}
            >
              <Text
                style={[
                  styles.comingSoonText,
                  { color: theme.colors.textSecondary },
                ]}
              >
                待上线
              </Text>
            </View>
          }
          subtitle="该功能暂未开放"
          title="破甲模式"
        />
        <Row
          icon={{ name: 'hand.raised.fill', tone: 'red' }}
          onPress={showPrivacy}
          title="隐私说明"
          value="查看"
        />
      </GroupedSection>

      <DesktopLinkSection />

      <WebSearchSettingsModal
        onClose={() => setWebSearchOpen(false)}
        visible={webSearchOpen}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => setSttPickerOpen(false)}
        transparent
        visible={sttPickerOpen}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bgElevated },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              选择语音转文字（STT）服务
            </Text>
            <ScrollView style={styles.modalList}>
              <Pressable
                onPress={() => {
                  void updateVoiceSettings({ sttProviderId: null });
                }}
                style={[
                  styles.modalItem,
                  {
                    borderBottomColor: theme.colors.separator,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                  },
                ]}
              >
                <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                  自动选择已启用服务商
                </Text>
                {voiceSettings.sttProviderId === null ? (
                  <Text style={{ color: theme.colors.accent }}>✓</Text>
                ) : null}
              </Pressable>
              {providers
                .filter((p) => p.enabled)
                .map((provider) => (
                  <Pressable
                    key={provider.id}
                    onPress={() => {
                      void updateVoiceSettings({ sttProviderId: provider.id });
                    }}
                    style={[
                      styles.modalItem,
                      {
                        borderBottomColor: theme.colors.separator,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                      },
                    ]}
                  >
                    <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                      {provider.name}
                    </Text>
                    {voiceSettings.sttProviderId === provider.id ? (
                      <Text style={{ color: theme.colors.accent }}>✓</Text>
                    ) : null}
                  </Pressable>
                ))}
              <Text style={[styles.modalTitle, { color: theme.colors.textSecondary, marginTop: spacing.md, fontSize: 13 }]}>
                STT 模型
              </Text>
              {STT_MODEL_OPTIONS.map((modelName) => (
                <Pressable
                  key={modelName}
                  onPress={() => {
                    void updateVoiceSettings({ sttModel: modelName });
                  }}
                  style={[
                    styles.modalItem,
                    {
                      borderBottomColor: theme.colors.separator,
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                    },
                  ]}
                >
                  <Text style={[styles.modalItemText, { color: theme.colors.text }]}>
                    {modelName}
                  </Text>
                  {voiceSettings.sttModel === modelName ? (
                    <Text style={{ color: theme.colors.accent }}>✓</Text>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
            <Button
              onPress={() => setSttPickerOpen(false)}
              title="完成"
              variant="secondary"
            />
          </View>
        </View>
      </Modal>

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
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  comingSoonPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  comingSoonText: {
    ...typography.caption,
    fontWeight: '600',
  },
  themeLabel: {
    ...typography.body,
    flexShrink: 1,
  },
  logoutWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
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
