import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, Stack } from 'expo-router';
import {
  Banner,
  GroupedSection,
  Row,
  ScalePressable,
  Screen,
} from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  AuthError,
  isHighlightedMembershipTier,
  jarvisHubClient,
  resolveMembershipTierLabel,
  toCloudModelId,
  useCloudSession,
} from '@/services/auth/authClient';
import {
  handleMobileOAuthCallbackUrl,
  launchMobileOAuthLink,
  launchMobileOAuthLogin,
  subscribeOAuthCallbackResult,
  type MobileOAuthProvider,
} from '@/services/auth/mobileOAuth';
import { initializeProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { getSecureKeyStore } from '@/services/security/apiKeyStore';
import { useChatStore } from '@/stores/chatStore';
import { useSettingsStore } from '@/stores/settingsStore';

const ACCENT_TEAL = '#0F766E';

type AuthMode = 'login' | 'register';
type LoginMethod = 'password' | 'otp';

function formatCredits(value: number | undefined | null): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(2).replace(/\.?0+$/, '');
}

async function hasAnyLocalByokKey(): Promise<boolean> {
  try {
    const [repo, keyStore] = await Promise.all([
      initializeProviderRepository(),
      getSecureKeyStore(),
    ]);
    const providers = await repo.listProviders();
    for (const provider of providers) {
      if (!provider.enabled) continue;
      if (await keyStore.hasApiKey(provider.id)) {
        return true;
      }
    }
  } catch {
    // 忽略探测错误，保守按未配置处理
  }
  return false;
}

/**
 * 账户与额度（二级页面，100% Expo Go 兼容 · 纯黑白极简风）。
 *
 * - 登录 / 注册（支持密码与 60s 倒计时邮箱验证码）；
 * - 5 档纯黑白单色等级徽章、剩余积分与累计消耗卡片；
 * - CDK 兑换码充值、消费流水明细、偏好云同步；
 * - 退出登录与二次确认注销账号；
 * - 登录成功自动拉取 `/v1/models`，未配置本地 BYOK Key 时默认选中首个云端模型。
 */
export default function AccountScreen() {
  const theme = useColorTheme();
  const cloud = useCloudSession();
  const themePreference = useSettingsStore((s) => s.themePreference);

  const [baseUrlInput, setBaseUrlInput] = useState(cloud.baseUrl);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [otpCountdown, setOtpCountdown] = useState(0);

  const [cdkCode, setCdkCode] = useState('');

  const [deleteStepOpen, setDeleteStepOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteOtp, setDeleteOtp] = useState('');
  const [deleteCountdown, setDeleteCountdown] = useState(0);

  // 忘记密码重置弹窗状态
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetCountdown, setResetCountdown] = useState(0);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetHint, setResetHint] = useState<string | null>(null);

  // 已登录修改密码弹窗状态
  const [changeModalOpen, setChangeModalOpen] = useState(false);
  const [changeCurrentPassword, setChangeCurrentPassword] = useState('');
  const [changeNewPassword, setChangeNewPassword] = useState('');
  const [changeConfirmPassword, setChangeConfirmPassword] = useState('');
  const [changeError, setChangeError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'info' | 'warning' | 'danger';
    message: string;
  } | null>(null);

  useEffect(() => {
    void jarvisHubClient.hydrate();
  }, []);

  useEffect(() => {
    setBaseUrlInput(cloud.baseUrl);
  }, [cloud.baseUrl]);

  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = setTimeout(() => setOtpCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [otpCountdown]);

  useEffect(() => {
    if (deleteCountdown <= 0) return;
    const timer = setTimeout(() => setDeleteCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [deleteCountdown]);

  useEffect(() => {
    if (resetCountdown <= 0) return;
    const timer = setTimeout(() => setResetCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resetCountdown]);

  const afterAuthenticated = useCallback(async () => {
    const models = await jarvisHubClient.listCloudModels().catch(() => []);
    const hasLocal = await hasAnyLocalByokKey();
    const currentSelection = useChatStore.getState().selection;
    if ((!hasLocal || currentSelection === null) && models.length > 0) {
      const selectedApiId = jarvisHubClient.getSnapshot().selectedModelId;
      const targetModel =
        (selectedApiId ? models.find((m) => m.id === selectedApiId) : undefined) ??
        models[0]!;
      await jarvisHubClient.setSelectedModelId(targetModel.id);
      await useChatStore.getState().setPreferredModel(toCloudModelId(targetModel.id));
    }
    await useChatStore.getState().refreshSelection();
  }, []);

  const handleOAuthLogin = useCallback(async (provider: MobileOAuthProvider) => {
    setBusy(true);
    setFeedback(null);
    try {
      await launchMobileOAuthLogin(provider);
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message:
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : '无法打开系统浏览器发起授权，请稍后重试。',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  const handleOAuthLink = useCallback(async (provider: MobileOAuthProvider) => {
    setBusy(true);
    setFeedback(null);
    try {
      await launchMobileOAuthLink(provider);
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message:
          error instanceof AuthError && error.message.trim().length > 0
            ? error.message
            : '无法发起第三方账号绑定，请稍后重试。',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeOAuthCallbackResult((event) => {
      if (event.kind === 'login_success') {
        setFeedback({ kind: 'info', message: `已登录：${event.email}` });
        void afterAuthenticated();
      } else if (event.kind === 'link_success') {
        setFeedback({ kind: 'info', message: event.message });
      } else {
        setFeedback({ kind: 'danger', message: event.message });
      }
    });

    const linkingSub =
      typeof Linking.addEventListener === 'function'
        ? Linking.addEventListener('url', ({ url }) => {
            void handleMobileOAuthCallbackUrl(url);
          })
        : null;

    return () => {
      unsubscribe();
      linkingSub?.remove();
    };
  }, [afterAuthenticated]);

  const handleSaveBaseUrl = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const saved = await jarvisHubClient.setBaseUrl(baseUrlInput);
      setBaseUrlInput(saved);
      setFeedback({ kind: 'info', message: `已保存云端地址：${saved}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setFeedback({ kind: 'warning', message: '请先输入邮箱地址。' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      if (authMode === 'register') {
        const res = await jarvisHubClient.sendOtp(trimmed, 'register');
        setOtpCountdown(res.cooldown_seconds > 0 ? res.cooldown_seconds : 60);
        setFeedback({
          kind: 'info',
          message: res.dev_code
            ? `验证码已发送（开发模式：${res.dev_code}）`
            : '验证码已发送至邮箱，请注意查收。',
        });
      } else {
        const res = await jarvisHubClient.sendEmailCode(trimmed, 'login');
        setOtpCountdown(res.cooldown_seconds > 0 ? res.cooldown_seconds : 60);
        setFeedback({
          kind: 'info',
          message: res.dev_code
            ? `${res.message}（开发模式：${res.dev_code}）`
            : res.message || '如果该邮箱已注册，验证码已发送，请在 10 分钟内查收。',
        });
      }
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '发送验证码失败。',
      });
    } finally {
      setBusy(false);
    }
  };

  const openResetPasswordModal = () => {
    setResetEmail(email.trim());
    setResetCode('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetError(null);
    setResetHint(null);
    setResetModalOpen(true);
  };

  const handleSendResetCode = async () => {
    const trimmed = resetEmail.trim();
    if (!trimmed) {
      setResetError('请先输入注册邮箱。');
      return;
    }
    setBusy(true);
    setResetError(null);
    try {
      const res = await jarvisHubClient.sendEmailCode(trimmed, 'reset_password');
      setResetCountdown(res.cooldown_seconds > 0 ? res.cooldown_seconds : 60);
      setResetHint(
        res.dev_code
          ? `${res.message}（开发模式：${res.dev_code}）`
          : res.message || '如果该邮箱已注册，验证码已发送，请在 10 分钟内查收。',
      );
    } catch (error) {
      setResetError(error instanceof AuthError ? error.message : '发送验证码失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitResetPassword = async () => {
    const trimmedEmail = resetEmail.trim();
    const trimmedCode = resetCode.trim();
    if (!trimmedEmail) {
      setResetError('请输入邮箱地址。');
      return;
    }
    if (!/^\d{6}$/.test(trimmedCode)) {
      setResetError('请输入 6 位数字邮箱验证码。');
      return;
    }
    if (resetNewPassword.length < 8) {
      setResetError('新密码长度至少需要 8 位。');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError('两次输入的新密码不一致。');
      return;
    }
    setBusy(true);
    setResetError(null);
    try {
      const res = await jarvisHubClient.resetPasswordWithEmailCode({
        email: trimmedEmail,
        code: trimmedCode,
        newPassword: resetNewPassword,
      });
      setResetModalOpen(false);
      setAuthMode('login');
      setLoginMethod('password');
      setEmail(trimmedEmail);
      setPassword('');
      setOtpCode('');
      setFeedback({
        kind: 'info',
        message: res.message || '密码已重置，请使用新密码登录。',
      });
    } catch (error) {
      setResetError(error instanceof AuthError ? error.message : '重置密码失败。');
    } finally {
      setBusy(false);
    }
  };

  const openChangePasswordModal = () => {
    setChangeCurrentPassword('');
    setChangeNewPassword('');
    setChangeConfirmPassword('');
    setChangeError(null);
    setChangeModalOpen(true);
  };

  const handleSubmitChangePassword = async () => {
    if (!changeCurrentPassword) {
      setChangeError('请输入当前密码。');
      return;
    }
    if (changeNewPassword.length < 8) {
      setChangeError('新密码长度至少需要 8 位。');
      return;
    }
    if (changeNewPassword !== changeConfirmPassword) {
      setChangeError('两次输入的新密码不一致。');
      return;
    }
    if (changeNewPassword === changeCurrentPassword) {
      setChangeError('新密码不能与当前密码相同。');
      return;
    }
    setBusy(true);
    setChangeError(null);
    try {
      await jarvisHubClient.changePassword({
        currentPassword: changeCurrentPassword,
        newPassword: changeNewPassword,
        platform: Platform.OS,
      });
      setChangeModalOpen(false);
      setChangeCurrentPassword('');
      setChangeNewPassword('');
      setChangeConfirmPassword('');
      setFeedback({
        kind: 'info',
        message: '密码已修改，其他设备已下线。',
      });
    } catch (error) {
      setChangeError(error instanceof AuthError ? error.message : '修改密码失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFeedback({ kind: 'warning', message: '请输入邮箱地址。' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      if (authMode === 'register') {
        if (!otpCode.trim() || !password) {
          setFeedback({ kind: 'warning', message: '请填写邮箱验证码与密码。' });
          setBusy(false);
          return;
        }
        await jarvisHubClient.registerCloud({
          email: trimmedEmail,
          otp_code: otpCode.trim(),
          password,
          nickname: nickname.trim() || undefined,
        });
        await afterAuthenticated();
        setFeedback({ kind: 'info', message: '注册成功，已自动接入云端模型。' });
      } else {
        if (loginMethod === 'password' && !password) {
          setFeedback({ kind: 'warning', message: '请输入登录密码。' });
          setBusy(false);
          return;
        }
        if (loginMethod === 'otp' && !otpCode.trim()) {
          setFeedback({ kind: 'warning', message: '请输入邮箱验证码。' });
          setBusy(false);
          return;
        }
        if (loginMethod === 'password') {
          await jarvisHubClient.loginCloud({
            email: trimmedEmail,
            password,
          });
        } else {
          await jarvisHubClient.loginWithEmailCode({
            email: trimmedEmail,
            code: otpCode.trim(),
            platform: Platform.OS,
          });
        }
        await afterAuthenticated();
        setFeedback({ kind: 'info', message: '登录成功。' });
      }
      setPassword('');
      setOtpCode('');
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '认证失败，请重试。',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshQuota = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const [, models] = await Promise.all([
        jarvisHubClient.getQuota(),
        jarvisHubClient.listCloudModels(),
      ]);
      if (useChatStore.getState().selection === null && models.length > 0) {
        const selectedApiId = jarvisHubClient.getSnapshot().selectedModelId;
        const targetModel =
          (selectedApiId ? models.find((m) => m.id === selectedApiId) : undefined) ??
          models[0]!;
        await jarvisHubClient.setSelectedModelId(targetModel.id);
        await useChatStore.getState().setPreferredModel(toCloudModelId(targetModel.id));
      }
      await useChatStore.getState().refreshSelection();
      setFeedback({ kind: 'info', message: '积分额度与模型列表已刷新。' });
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '刷新失败。',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRedeem = async () => {
    const trimmed = cdkCode.trim();
    if (!trimmed) {
      setFeedback({ kind: 'warning', message: '请输入 CDK 兑换码。' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await jarvisHubClient.redeemCode(trimmed);
      setCdkCode('');
      await jarvisHubClient.getQuota();
      setFeedback({
        kind: 'info',
        message: `兑换成功！到账 ${formatCredits(res.redeemed_credits)} 积分，当前剩余 ${formatCredits(res.balance_credits)} 积分。`,
      });
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '兑换失败。',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await jarvisHubClient.syncPush(
        [
          {
            record_key: 'mobile_preferences',
            payload: {
              themePreference,
              selectedModelId: cloud.selectedModelId,
              updatedAt: new Date().toISOString(),
            },
            deleted: false,
          },
        ],
        'preferences',
      );
      const pulled = await jarvisHubClient.syncPull(0, 'preferences');
      const pulledCount = pulled.records?.length ?? 0;
      setFeedback({
        kind: 'info',
        message: `偏好云同步完成（同步记录 ${pulledCount} 条）。`,
      });
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '云同步失败。',
      });
    } finally {
      setBusy(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert('退出登录', '退出后将停止使用云端积分模型，确定继续吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          await jarvisHubClient.logoutCloud();
          await useChatStore.getState().refreshSelection();
          setDeleteStepOpen(false);
          setFeedback(null);
          setBusy(false);
        },
      },
    ]);
  };

  const handleRequestDeleteAccount = () => {
    Alert.alert(
      '确认注销账号',
      '注销后账号积分与云端同步数据将永久删除且不可恢复。请在下方输入密码或邮箱验证码完成二次确认。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '继续验证',
          style: 'destructive',
          onPress: () => setDeleteStepOpen(true),
        },
      ],
    );
  };

  const handleSendDeleteOtp = async () => {
    const targetEmail = cloud.quota?.email;
    if (!targetEmail) return;
    setBusy(true);
    try {
      const res = await jarvisHubClient.sendOtp(targetEmail, 'delete');
      setDeleteCountdown(res.cooldown_seconds > 0 ? res.cooldown_seconds : 60);
      setFeedback({ kind: 'info', message: '注销验证码已发送至邮箱。' });
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '发送注销验证码失败。',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deletePassword && !deleteOtp.trim()) {
      setFeedback({ kind: 'warning', message: '请输入密码或注销验证码。' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await jarvisHubClient.deleteAccount({
        ...(deletePassword ? { password: deletePassword } : {}),
        ...(deleteOtp.trim() ? { otp_code: deleteOtp.trim() } : {}),
      });
      await useChatStore.getState().refreshSelection();
      setDeleteStepOpen(false);
      setDeletePassword('');
      setDeleteOtp('');
      setFeedback({ kind: 'info', message: '账号已永久注销。' });
    } catch (error) {
      setFeedback({
        kind: 'danger',
        message: error instanceof AuthError ? error.message : '注销失败，请核对密码或验证码。',
      });
    } finally {
      setBusy(false);
    }
  };

  const quota = cloud.quota;

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen
        subtitle="JarvisHub 云端账号、积分额度与多端偏好同步"
        title="账户与额度"
      >
        {feedback ? (
          <Banner
            message={feedback.message}
            title={
              feedback.kind === 'danger'
                ? '操作失败'
                : feedback.kind === 'warning'
                  ? '提示'
                  : '云端状态'
            }
            variant={feedback.kind}
          />
        ) : null}

        <GroupedSection
          footer="默认连接官方 JarvisHub；如使用私有部署地址，可在此修改后保存。"
          title="云端服务器"
        >
          <View style={styles.fieldRow}>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setBaseUrlInput}
              placeholder="https://api.trumpcard.cn"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                styles.flexInput,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                  color: theme.colors.text,
                },
              ]}
              value={baseUrlInput}
            />
            <ScalePressable
              disabled={busy}
              onPress={() => {
                void handleSaveBaseUrl();
              }}
              style={[
                styles.outlineBtn,
                { borderColor: theme.colors.separator },
              ]}
            >
              <Text style={[styles.outlineBtnText, { color: theme.colors.text }]}>
                保存
              </Text>
            </ScalePressable>
          </View>
        </GroupedSection>

        {cloud.authHydrating ? (
          <GroupedSection title="账户状态">
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
              <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>
                正在恢复本地登录态…
              </Text>
            </View>
          </GroupedSection>
        ) : !cloud.loggedIn || !quota ? (
          <GroupedSection
            footer="登录成功后将自动拉取云端可用模型；若未配置本地 BYOK Key，将自动默认选中首个云端模型。"
            title="登录 / 注册"
          >
            <View style={styles.tabRow}>
              {(['login', 'register'] as const).map((mode) => {
                const active = authMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => setAuthMode(mode)}
                    style={[
                      styles.tabPill,
                      active
                        ? { backgroundColor: theme.colors.primaryFill }
                        : {
                            backgroundColor: theme.colors.bgSecondary,
                            borderColor: theme.colors.separator,
                            borderWidth: StyleSheet.hairlineWidth,
                          },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        {
                          color: active
                            ? theme.colors.primaryFillText
                            : theme.colors.text,
                        },
                      ]}
                    >
                      {mode === 'login' ? '登录' : '注册领积分'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {authMode === 'login' ? (
              <View style={styles.subTabRow}>
                {(['password', 'otp'] as const).map((method) => {
                  const active = loginMethod === method;
                  return (
                    <Pressable
                      key={method}
                      onPress={() => setLoginMethod(method)}
                      style={styles.subTabBtn}
                    >
                      <Text
                        style={[
                          styles.subTabText,
                          {
                            color: active
                              ? theme.colors.text
                              : theme.colors.textTertiary,
                            fontWeight: active ? '700' : '400',
                          },
                        ]}
                      >
                        {method === 'password' ? '密码登录' : '验证码登录'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <View style={styles.formStack}>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="邮箱地址"
                placeholderTextColor={theme.colors.textTertiary}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                value={email}
              />

              {authMode === 'register' || loginMethod === 'otp' ? (
                <View style={styles.fieldRow}>
                  <TextInput
                    keyboardType="number-pad"
                    onChangeText={setOtpCode}
                    placeholder="6 位邮箱验证码"
                    placeholderTextColor={theme.colors.textTertiary}
                    style={[
                      styles.input,
                      styles.flexInput,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                        color: theme.colors.text,
                      },
                    ]}
                    value={otpCode}
                  />
                  <ScalePressable
                    disabled={busy || otpCountdown > 0}
                    onPress={() => {
                      void handleSendOtp();
                    }}
                    style={[
                      styles.outlineBtn,
                      { borderColor: theme.colors.separator },
                    ]}
                    testID="account-send-otp"
                  >
                    <Text
                      style={[
                        styles.outlineBtnText,
                        {
                          color:
                            otpCountdown > 0
                              ? theme.colors.textTertiary
                              : theme.colors.text,
                        },
                      ]}
                    >
                      {otpCountdown > 0 ? `${otpCountdown}s` : '获取验证码'}
                    </Text>
                  </ScalePressable>
                </View>
              ) : null}

              {authMode === 'register' || loginMethod === 'password' ? (
                <>
                  <TextInput
                    onChangeText={setPassword}
                    placeholder={authMode === 'register' ? '设置密码（至少 8 位）' : '密码'}
                    placeholderTextColor={theme.colors.textTertiary}
                    secureTextEntry
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                        color: theme.colors.text,
                      },
                    ]}
                    value={password}
                  />
                  {authMode === 'login' && loginMethod === 'password' ? (
                    <View style={styles.forgotRow}>
                      <Pressable
                        hitSlop={8}
                        onPress={openResetPasswordModal}
                        testID="account-forgot-password-btn"
                      >
                        <Text style={[styles.forgotText, { color: ACCENT_TEAL }]}>
                          忘记密码？
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </>
              ) : null}

              {authMode === 'register' ? (
                <TextInput
                  onChangeText={setNickname}
                  placeholder="昵称（选填）"
                  placeholderTextColor={theme.colors.textTertiary}
                  style={[
                    styles.input,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                      color: theme.colors.text,
                    },
                  ]}
                  value={nickname}
                />
              ) : null}

              <ScalePressable
                disabled={busy}
                onPress={() => {
                  void handleAuthSubmit();
                }}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="account-submit-auth"
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.colors.primaryFillText },
                  ]}
                >
                  {busy
                    ? '处理中…'
                    : authMode === 'register'
                      ? '注册并登录'
                      : '立即登录'}
                </Text>
              </ScalePressable>

              <View style={styles.oauthDividerRow}>
                <View
                  style={[
                    styles.oauthDividerLine,
                    { backgroundColor: theme.colors.separator },
                  ]}
                />
                <Text
                  style={[
                    styles.oauthDividerText,
                    { color: theme.colors.textTertiary },
                  ]}
                >
                  或使用第三方账号
                </Text>
                <View
                  style={[
                    styles.oauthDividerLine,
                    { backgroundColor: theme.colors.separator },
                  ]}
                />
              </View>

              <View style={styles.oauthRow}>
                <ScalePressable
                  accessibilityLabel="使用 GitHub 登录"
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    void handleOAuthLogin('github');
                  }}
                  style={[
                    styles.oauthCapsuleBtn,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                  testID="account-oauth-github-btn"
                >
                  <Text
                    style={[styles.oauthCapsuleText, { color: theme.colors.text }]}
                  >
                    GitHub 登录
                  </Text>
                </ScalePressable>
                <ScalePressable
                  accessibilityLabel="使用妖火网登录"
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    void handleOAuthLogin('yaohuo');
                  }}
                  style={[
                    styles.oauthCapsuleBtn,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                  testID="account-oauth-yaohuo-btn"
                >
                  <Text
                    style={[styles.oauthCapsuleText, { color: theme.colors.text }]}
                  >
                    妖火网登录
                  </Text>
                </ScalePressable>
              </View>
            </View>
          </GroupedSection>
        ) : (
          <>
            <GroupedSection title="会员与积分额度">
              <View style={styles.quotaCard}>
                <View style={styles.quotaHeader}>
                  <View style={styles.quotaIdentity}>
                    <Text
                      numberOfLines={1}
                      style={[styles.quotaEmail, { color: theme.colors.text }]}
                    >
                      {quota.email}
                    </Text>
                    <View
                      style={[
                        styles.tierBadge,
                        isHighlightedMembershipTier(quota.membership_tier)
                          ? { backgroundColor: theme.colors.primaryFill }
                          : {
                              borderColor: theme.colors.separator,
                              borderWidth: StyleSheet.hairlineWidth,
                            },
                      ]}
                      testID="account-membership-badge"
                    >
                      <Text
                        style={[
                          styles.tierBadgeText,
                          {
                            color: isHighlightedMembershipTier(quota.membership_tier)
                              ? theme.colors.primaryFillText
                              : theme.colors.textSecondary,
                          },
                        ]}
                      >
                        {resolveMembershipTierLabel(
                          quota.membership_tier,
                          quota.membership_tier_label,
                        )}
                      </Text>
                    </View>
                  </View>
                  <ScalePressable
                    disabled={busy}
                    onPress={() => {
                      void handleRefreshQuota();
                    }}
                    style={[
                      styles.outlineBtn,
                      { borderColor: theme.colors.separator },
                    ]}
                  >
                    <Text style={[styles.outlineBtnText, { color: theme.colors.text }]}>
                      刷新
                    </Text>
                  </ScalePressable>
                </View>

                <View style={styles.metricsGrid}>
                  <View
                    style={[
                      styles.metricBox,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.metricLabel, { color: theme.colors.textSecondary }]}
                    >
                      剩余积分
                    </Text>
                    <Text style={[styles.metricValue, { color: theme.colors.text }]}>
                      {formatCredits(quota.balance_credits)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metricBox,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.metricLabel, { color: theme.colors.textSecondary }]}
                    >
                      累计消耗
                    </Text>
                    <Text style={[styles.metricValue, { color: theme.colors.text }]}>
                      {formatCredits(quota.total_used_credits)}
                    </Text>
                  </View>
                </View>
              </View>
            </GroupedSection>

            <GroupedSection
              footer="绑定后可使用对应第三方账号快捷登录（当前支持 GitHub 与妖火网）。"
              title="第三方账号绑定"
            >
              <View style={styles.oauthLinkCard}>
                <View style={styles.oauthRow}>
                  <ScalePressable
                    accessibilityLabel="绑定 GitHub 账号"
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => {
                      void handleOAuthLink('github');
                    }}
                    style={[
                      styles.oauthCapsuleBtn,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.cardBorder,
                      },
                    ]}
                    testID="account-oauth-link-github-btn"
                  >
                    <Text
                      style={[
                        styles.oauthCapsuleText,
                        { color: theme.colors.text },
                      ]}
                    >
                      绑定 GitHub
                    </Text>
                  </ScalePressable>
                  <ScalePressable
                    accessibilityLabel="绑定妖火网账号"
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => {
                      void handleOAuthLink('yaohuo');
                    }}
                    style={[
                      styles.oauthCapsuleBtn,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.cardBorder,
                      },
                    ]}
                    testID="account-oauth-link-yaohuo-btn"
                  >
                    <Text
                      style={[
                        styles.oauthCapsuleText,
                        { color: theme.colors.text },
                      ]}
                    >
                      绑定妖火网
                    </Text>
                  </ScalePressable>
                </View>
              </View>
            </GroupedSection>

            <GroupedSection title="CDK 兑换码充值">
              <View style={styles.fieldRow}>
                <TextInput
                  autoCapitalize="characters"
                  autoCorrect={false}
                  onChangeText={setCdkCode}
                  placeholder="输入 CDK 兑换码"
                  placeholderTextColor={theme.colors.textTertiary}
                  style={[
                    styles.input,
                    styles.flexInput,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                      color: theme.colors.text,
                    },
                  ]}
                  value={cdkCode}
                />
                <ScalePressable
                  disabled={busy}
                  onPress={() => {
                    void handleRedeem();
                  }}
                  style={[
                    styles.primaryBtnCompact,
                    { backgroundColor: theme.colors.primaryFill },
                  ]}
                  testID="account-redeem-btn"
                >
                  <Text
                    style={[
                      styles.primaryBtnText,
                      { color: theme.colors.primaryFillText },
                    ]}
                  >
                    兑换
                  </Text>
                </ScalePressable>
              </View>
            </GroupedSection>

            <GroupedSection
              footer={
                cloud.lastSyncAt
                  ? `上次同步：${cloud.lastSyncAt}`
                  : '同步主题偏好与当前云端模型选择。'
              }
              title="偏好云同步"
            >
              <Row
                onPress={
                  busy
                    ? undefined
                    : () => {
                        void handleSyncNow();
                      }
                }
                title="立即云同步"
                value={busy ? '同步中…' : `${cloud.models.length} 个云端模型`}
              />
            </GroupedSection>

            <GroupedSection
              footer="完整的积分充值与模型消耗流水已统一收拢至「成本」页，支持按需折叠查看。"
              title="积分消耗明细"
            >
              <Row
                onPress={() => router.navigate('/(tabs)/budget')}
                title="查看积分消耗明细"
                value="在成本页查看 ›"
              />
            </GroupedSection>

            <GroupedSection title="账户操作">
              <Row
                onPress={busy ? undefined : openChangePasswordModal}
                title="修改密码"
                value="安全设置"
              />
              <Row
                destructive
                onPress={busy ? undefined : confirmLogout}
                title="退出登录"
              />
              <Row
                destructive
                onPress={busy ? undefined : handleRequestDeleteAccount}
                title="注销账号"
                value="永久删除"
              />
            </GroupedSection>

            {deleteStepOpen ? (
              <GroupedSection
                footer="注销操作不可逆，请确认后提交。"
                title="注销二次验证"
              >
                <View style={styles.formStack}>
                  <TextInput
                    onChangeText={setDeletePassword}
                    placeholder="输入登录密码（或下方使用验证码）"
                    placeholderTextColor={theme.colors.textTertiary}
                    secureTextEntry
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                        color: theme.colors.text,
                      },
                    ]}
                    value={deletePassword}
                  />
                  <View style={styles.fieldRow}>
                    <TextInput
                      keyboardType="number-pad"
                      onChangeText={setDeleteOtp}
                      placeholder="注销验证码（选填）"
                      placeholderTextColor={theme.colors.textTertiary}
                      style={[
                        styles.input,
                        styles.flexInput,
                        {
                          backgroundColor: theme.colors.bgSecondary,
                          borderColor: theme.colors.separator,
                          color: theme.colors.text,
                        },
                      ]}
                      value={deleteOtp}
                    />
                    <ScalePressable
                      disabled={busy || deleteCountdown > 0}
                      onPress={() => {
                        void handleSendDeleteOtp();
                      }}
                      style={[
                        styles.outlineBtn,
                        { borderColor: theme.colors.separator },
                      ]}
                    >
                      <Text
                        style={[
                          styles.outlineBtnText,
                          {
                            color:
                              deleteCountdown > 0
                                ? theme.colors.textTertiary
                                : theme.colors.text,
                          },
                        ]}
                      >
                        {deleteCountdown > 0 ? `${deleteCountdown}s` : '发验证码'}
                      </Text>
                    </ScalePressable>
                  </View>
                  <ScalePressable
                    disabled={busy}
                    onPress={() => {
                      void handleConfirmDeleteAccount();
                    }}
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: theme.colors.danger },
                    ]}
                  >
                    <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
                      确认永久注销
                    </Text>
                  </ScalePressable>
                </View>
              </GroupedSection>
            ) : null}
          </>
        )}
      </Screen>

      {/* 忘记密码重置弹窗 */}
      <Modal
        animationType="slide"
        onRequestClose={() => setResetModalOpen(false)}
        transparent
        visible={resetModalOpen}
      >
        <Pressable
          onPress={() => setResetModalOpen(false)}
          style={[styles.modalOverlay, { backgroundColor: theme.colors.overlay }]}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bgElevated,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="account-reset-password-modal"
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
                重置登录密码
              </Text>
              <Pressable hitSlop={8} onPress={() => setResetModalOpen(false)}>
                <Text
                  style={[styles.modalClose, { color: theme.colors.textSecondary }]}
                >
                  关闭
                </Text>
              </Pressable>
            </View>

            <View style={styles.modalBody}>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                onChangeText={(v) => {
                  setResetEmail(v);
                  setResetError(null);
                }}
                placeholder="注册邮箱"
                placeholderTextColor={theme.colors.textTertiary}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="reset-email-input"
                value={resetEmail}
              />

              <View style={styles.modalCodeRow}>
                <TextInput
                  keyboardType="number-pad"
                  maxLength={6}
                  onChangeText={(v) => {
                    setResetCode(v);
                    setResetError(null);
                  }}
                  placeholder="6 位邮箱验证码"
                  placeholderTextColor={theme.colors.textTertiary}
                  style={[
                    styles.input,
                    styles.flexInput,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                      color: theme.colors.text,
                    },
                  ]}
                  testID="reset-code-input"
                  value={resetCode}
                />
                <ScalePressable
                  disabled={busy || resetCountdown > 0}
                  onPress={() => {
                    void handleSendResetCode();
                  }}
                  style={[
                    styles.outlineBtn,
                    {
                      borderColor:
                        resetCountdown > 0
                          ? theme.colors.separator
                          : ACCENT_TEAL,
                    },
                  ]}
                  testID="reset-send-code-btn"
                >
                  <Text
                    style={[
                      styles.outlineBtnText,
                      {
                        color:
                          resetCountdown > 0
                            ? theme.colors.textTertiary
                            : ACCENT_TEAL,
                      },
                    ]}
                  >
                    {resetCountdown > 0 ? `${resetCountdown}s` : '获取验证码'}
                  </Text>
                </ScalePressable>
              </View>

              {resetHint ? (
                <Text style={[styles.modalHint, { color: ACCENT_TEAL }]}>
                  {resetHint}
                </Text>
              ) : null}

              <TextInput
                onChangeText={(v) => {
                  setResetNewPassword(v);
                  setResetError(null);
                }}
                placeholder="新密码（至少 8 位）"
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="reset-new-password-input"
                value={resetNewPassword}
              />

              <TextInput
                onChangeText={(v) => {
                  setResetConfirmPassword(v);
                  setResetError(null);
                }}
                placeholder="确认新密码"
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="reset-confirm-password-input"
                value={resetConfirmPassword}
              />

              {resetError ? (
                <Text
                  style={[styles.modalError, { color: theme.colors.danger }]}
                  testID="reset-error-text"
                >
                  {resetError}
                </Text>
              ) : null}

              <ScalePressable
                disabled={busy}
                onPress={() => {
                  void handleSubmitResetPassword();
                }}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="reset-submit-btn"
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.colors.primaryFillText },
                  ]}
                >
                  {busy ? '提交中…' : '确认重置密码'}
                </Text>
              </ScalePressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* 已登录修改密码弹窗 */}
      <Modal
        animationType="slide"
        onRequestClose={() => setChangeModalOpen(false)}
        transparent
        visible={changeModalOpen}
      >
        <Pressable
          onPress={() => setChangeModalOpen(false)}
          style={[styles.modalOverlay, { backgroundColor: theme.colors.overlay }]}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bgElevated,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="account-change-password-modal"
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
                修改登录密码
              </Text>
              <Pressable hitSlop={8} onPress={() => setChangeModalOpen(false)}>
                <Text
                  style={[styles.modalClose, { color: theme.colors.textSecondary }]}
                >
                  关闭
                </Text>
              </Pressable>
            </View>

            <View style={styles.modalBody}>
              <TextInput
                onChangeText={(v) => {
                  setChangeCurrentPassword(v);
                  setChangeError(null);
                }}
                placeholder="当前密码"
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="change-current-password-input"
                value={changeCurrentPassword}
              />

              <TextInput
                onChangeText={(v) => {
                  setChangeNewPassword(v);
                  setChangeError(null);
                }}
                placeholder="新密码（至少 8 位）"
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="change-new-password-input"
                value={changeNewPassword}
              />

              <TextInput
                onChangeText={(v) => {
                  setChangeConfirmPassword(v);
                  setChangeError(null);
                }}
                placeholder="确认新密码"
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.separator,
                    color: theme.colors.text,
                  },
                ]}
                testID="change-confirm-password-input"
                value={changeConfirmPassword}
              />

              {changeError ? (
                <Text
                  style={[styles.modalError, { color: theme.colors.danger }]}
                  testID="change-error-text"
                >
                  {changeError}
                </Text>
              ) : null}

              <ScalePressable
                disabled={busy}
                onPress={() => {
                  void handleSubmitChangePassword();
                }}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="change-submit-btn"
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.colors.primaryFillText },
                  ]}
                >
                  {busy ? '提交中…' : '确认修改密码'}
                </Text>
              </ScalePressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fieldRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  flexInput: {
    flex: 1,
  },
  input: {
    ...typography.subheadline,
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  outlineBtn: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  outlineBtnText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  tabPill: {
    alignItems: 'center',
    borderRadius: radii.medium,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
  },
  tabText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  subTabRow: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  subTabBtn: {
    paddingVertical: 4,
  },
  subTabText: {
    ...typography.footnote,
  },
  formStack: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  primaryBtn: {
    alignItems: 'center',
    borderRadius: radii.medium,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: spacing.lg,
  },
  primaryBtnCompact: {
    alignItems: 'center',
    borderRadius: radii.medium,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.lg,
  },
  primaryBtnText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  quotaCard: {
    gap: spacing.md,
    padding: spacing.md,
  },
  quotaHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  quotaIdentity: {
    alignItems: 'flex-start',
    flex: 1,
    gap: 6,
    minWidth: 0,
  },
  quotaEmail: {
    ...typography.body,
    fontWeight: '600',
  },
  tierBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tierBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metricBox: {
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    gap: 4,
    padding: spacing.md,
  },
  metricLabel: {
    ...typography.caption,
  },
  metricValue: {
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 28,
  },
  forgotRow: {
    alignItems: 'flex-end',
    marginTop: -2,
  },
  forgotText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: radii.large,
    borderTopRightRadius: radii.large,
    borderWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.body,
    fontWeight: '700',
  },
  modalClose: {
    ...typography.subheadline,
    fontWeight: '500',
  },
  modalBody: {
    gap: spacing.sm,
  },
  modalCodeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  modalHint: {
    ...typography.caption,
    fontWeight: '500',
  },
  modalError: {
    ...typography.footnote,
    fontWeight: '500',
  },
  oauthDividerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  oauthDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  oauthDividerText: {
    ...typography.caption,
  },
  oauthRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  oauthLinkCard: {
    padding: spacing.md,
  },
  oauthCapsuleBtn: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  oauthCapsuleText: {
    ...typography.footnote,
    fontWeight: '600',
  },
});
