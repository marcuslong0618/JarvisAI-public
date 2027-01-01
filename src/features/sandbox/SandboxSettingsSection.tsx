import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  fetchGitHubAuthenticatedUser,
  pollGitHubDeviceToken,
  requestGitHubDeviceCode,
} from '@/services/sandbox/githubDeviceAuth';
import type {
  SandboxGitCredentialSummary,
  SandboxKeepAliveStatus,
} from '@/services/sandbox/sandboxTypes';
import { getSandboxGitCredentialStore } from '@/services/security/apiKeyStore';
import { copyToClipboard } from '@/utils/clipboard';

export interface SandboxSettingsSectionProps {
  keepAlive: SandboxKeepAliveStatus | null;
  foregroundServiceRunning: boolean;
  onToggleForegroundService: () => Promise<void> | void;
  onOpenBatteryWhitelist: () => Promise<void> | void;
}

type GitInputMode = 'pat' | 'ssh';
type DeviceModalPhase = 'requesting' | 'waiting' | 'saving' | 'error';

const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

const EMPTY_SUMMARY: SandboxGitCredentialSummary = {
  mode: 'none',
  hasPat: false,
  maskedPat: null,
  hasSshKey: false,
  sshKeyFingerprint: null,
  authSource: 'none',
  githubUsername: null,
};

export function SandboxSettingsSection({
  keepAlive,
  foregroundServiceRunning,
  onToggleForegroundService,
  onOpenBatteryWhitelist,
}: SandboxSettingsSectionProps) {
  const theme = useColorTheme();
  const [gitMode, setGitMode] = useState<GitInputMode>('pat');
  const [inputValue, setInputValue] = useState('');
  const [summary, setSummary] = useState<SandboxGitCredentialSummary>(EMPTY_SUMMARY);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);

  // GitHub OAuth Device Flow modal state (independent of App login OAuth)
  const [deviceModalVisible, setDeviceModalVisible] = useState(false);
  const [devicePhase, setDevicePhase] = useState<DeviceModalPhase>('requesting');
  const [deviceUserCode, setDeviceUserCode] = useState('');
  const [deviceVerificationUri, setDeviceVerificationUri] = useState('');
  const [deviceStatusText, setDeviceStatusText] = useState('');
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const deviceAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const loadSummary = useCallback(async () => {
    try {
      const store = await getSandboxGitCredentialStore();
      const next = await store.getSummary();
      if (mountedRef.current) {
        setSummary(next);
      }
    } catch {
      if (mountedRef.current) {
        setSummary(EMPTY_SUMMARY);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadSummary();
    return () => {
      mountedRef.current = false;
      deviceAbortRef.current?.abort();
      deviceAbortRef.current = null;
    };
  }, [loadSummary]);

  const abortDeviceFlow = useCallback(() => {
    deviceAbortRef.current?.abort();
    deviceAbortRef.current = null;
  }, []);

  const handleCloseDeviceModal = useCallback(() => {
    abortDeviceFlow();
    setDeviceModalVisible(false);
    setDeviceError(null);
    setCopiedCode(false);
  }, [abortDeviceFlow]);

  const handleStartDeviceAuth = useCallback(async () => {
    abortDeviceFlow();
    const controller = new AbortController();
    deviceAbortRef.current = controller;

    setFeedback(null);
    setCopiedCode(false);
    setDeviceError(null);
    setDeviceUserCode('');
    setDeviceVerificationUri('');
    setDevicePhase('requesting');
    setDeviceStatusText('正在向 GitHub 申请一次性授权码…');
    setDeviceModalVisible(true);

    try {
      const codeRes = await requestGitHubDeviceCode({ signal: controller.signal });
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }

      setDeviceUserCode(codeRes.userCode);
      setDeviceVerificationUri(codeRes.verificationUri);
      setDevicePhase('waiting');
      setDeviceStatusText(`等待你在浏览器完成授权（每 ${codeRes.intervalSeconds} 秒检查一次）…`);

      void Linking.openURL(codeRes.verificationUri).catch(() => {
        if (mountedRef.current && !controller.signal.aborted) {
          setDeviceStatusText('无法自动打开浏览器，请点击下方按钮打开授权页并输入短码。');
        }
      });

      const pollRes = await pollGitHubDeviceToken({
        deviceCode: codeRes.deviceCode,
        intervalSeconds: codeRes.intervalSeconds,
        expiresInSeconds: codeRes.expiresInSeconds,
        signal: controller.signal,
        onTick: (tick) => {
          if (!mountedRef.current || controller.signal.aborted) {
            return;
          }
          if (tick.status === 'slow_down') {
            setDeviceStatusText(
              `等待授权中（已按 GitHub 要求调整为每 ${tick.intervalSeconds} 秒检查一次）…`,
            );
          } else {
            setDeviceStatusText(
              `等待你在浏览器完成授权（每 ${tick.intervalSeconds} 秒检查一次）…`,
            );
          }
        },
      });

      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      if (pollRes.status === 'cancelled') {
        setDeviceModalVisible(false);
        return;
      }

      if (pollRes.status !== 'authorized') {
        setDevicePhase('error');
        setDeviceError(pollRes.errorMessage);
        setDeviceStatusText('');
        return;
      }

      setDevicePhase('saving');
      setDeviceStatusText('授权成功，正在获取账号信息并加密保存至本机…');

      const user = await fetchGitHubAuthenticatedUser(pollRes.accessToken, {
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      const store = await getSandboxGitCredentialStore();
      await store.saveOAuthToken(pollRes.accessToken, user?.login ?? null);
      const next = await store.getSummary();
      if (!mountedRef.current) {
        return;
      }

      setSummary(next);
      setDeviceModalVisible(false);
      setFeedback(
        user?.login
          ? `已授权并加密连接 GitHub 账号 @${user.login}`
          : '已授权并加密保存 GitHub 凭证',
      );
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      const msg = err instanceof Error ? err.message : '发起 GitHub 网页授权失败';
      setDevicePhase('error');
      setDeviceError(msg);
      setDeviceStatusText('');
    } finally {
      if (deviceAbortRef.current === controller) {
        deviceAbortRef.current = null;
      }
    }
  }, [abortDeviceFlow]);

  const handleCopyUserCode = useCallback(async () => {
    if (!deviceUserCode) return;
    const ok = await copyToClipboard(deviceUserCode);
    if (ok && mountedRef.current) {
      setCopiedCode(true);
    }
  }, [deviceUserCode]);

  const handleOpenVerificationUri = useCallback(async () => {
    if (!deviceVerificationUri) return;
    try {
      await Linking.openURL(deviceVerificationUri);
    } catch {
      Alert.alert('打开失败', '无法调用系统浏览器，请手动访问授权页面。');
    }
  }, [deviceVerificationUri]);

  const handleSave = async () => {
    const trimmed = inputValue.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const store = await getSandboxGitCredentialStore();
      if (gitMode === 'pat') {
        await store.savePat(trimmed);
      } else {
        await store.saveSshKey(trimmed);
      }
      setInputValue('');
      const next = await store.getSummary();
      setSummary(next);
      setFeedback(gitMode === 'pat' ? '已加密保存 PAT 令牌' : '已加密保存 SSH 私钥');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加密保存失败';
      Alert.alert('保存失败', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const store = await getSandboxGitCredentialStore();
      await store.clearAll();
      setInputValue('');
      setSummary(EMPTY_SUMMARY);
      setFeedback('已清除本地加密凭证');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '清除失败';
      Alert.alert('清除失败', msg);
    } finally {
      setBusy(false);
    }
  };

  const isWhitelisted = Boolean(keepAlive?.ignoringBatteryOptimizations);
  const isFgRunning = Boolean(keepAlive?.foregroundServiceRunning ?? foregroundServiceRunning);
  const keepAliveSupported = keepAlive?.supported !== false;
  const isOAuthConnected = summary.hasPat && summary.authSource === 'oauth_device';

  const statusText = isOAuthConnected
    ? summary.githubUsername
      ? `已通过网页授权连接：@${summary.githubUsername}`
      : `已通过网页授权连接（${summary.maskedPat ?? '已隐藏'}）`
    : summary.hasPat
      ? `已配置 PAT（${summary.maskedPat ?? '已隐藏'}）`
      : summary.hasSshKey
        ? `已配置 SSH 私钥（${summary.sshKeyFingerprint ?? '已保存'}）`
        : '未配置';

  return (
    <View style={styles.section}>
      {/* Card 1: 后台运行保活与电池优化 */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.card,
            borderColor: theme.colors.cardBorder,
          },
        ]}
        testID="sandbox-keepalive-card"
      >
        <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
          {keepAliveSupported ? '后台运行保活与电池优化' : '后台生命周期管理'}
        </Text>
        <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
          {keepAliveSupported
            ? '长时间执行构建或运行脚本时，可开启前台保活服务并将应用加入系统电池优化白名单，避免切后台后被系统冻结。'
            : 'iOS 由系统统一管理后台生命周期，无需手动开启前台常驻服务或电池优化白名单。'}
        </Text>

        {keepAliveSupported ? (
          <>
            <View
              style={[
                styles.statusRow,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              <View style={styles.statusMeta}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>前台保活服务</Text>
                <Text style={[styles.rowValue, { color: theme.colors.textSecondary }]}>
                  {isFgRunning ? '运行中' : '未启动'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => void onToggleForegroundService()}
                style={[
                  styles.smallPill,
                  {
                    backgroundColor: isFgRunning
                      ? theme.colors.card
                      : theme.colors.primaryFill,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="sandbox-keepalive-toggle"
              >
                <Text
                  style={[
                    styles.smallPillText,
                    {
                      color: isFgRunning
                        ? theme.colors.text
                        : theme.colors.primaryFillText,
                    },
                  ]}
                >
                  {isFgRunning ? '停止' : '开启'}
                </Text>
              </Pressable>
            </View>

            <View
              style={[
                styles.statusRow,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              <View style={styles.statusMeta}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>电池优化白名单</Text>
                <Text style={[styles.rowValue, { color: theme.colors.textSecondary }]}>
                  {isWhitelisted ? '已加入白名单' : '可能被系统省电限制'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => void onOpenBatteryWhitelist()}
                style={[
                  styles.smallPill,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="sandbox-battery-whitelist-btn"
              >
                <Text style={[styles.smallPillText, { color: theme.colors.text }]}>
                  前往电池优化白名单
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>

      {/* Card 2: GitHub 加密凭证（网页授权 / 高级手动凭证） */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.card,
            borderColor: theme.colors.cardBorder,
          },
        ]}
        testID="sandbox-git-credentials-card"
      >
        <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
          GitHub 加密凭证
        </Text>
        <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
          授权仅用于本地沙盒 git push / pull，与 App 登录账号相互独立，令牌仅加密保存在本机。
        </Text>

        <View
          style={[
            styles.statusRow,
            {
              backgroundColor: theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          <View style={styles.statusMeta}>
            <Text style={[styles.rowLabel, { color: theme.colors.text }]}>当前状态</Text>
            <Text
              style={[styles.rowValue, { color: theme.colors.textSecondary }]}
              testID="sandbox-git-cred-status"
            >
              {statusText}
            </Text>
          </View>
        </View>

        {isOAuthConnected ? (
          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void handleStartDeviceAuth()}
              style={[
                styles.primaryPill,
                {
                  backgroundColor: busy ? theme.colors.controlBg : theme.colors.primaryFill,
                },
              ]}
              testID="sandbox-github-oauth-reauth-btn"
            >
              <Text
                style={[
                  styles.pillText,
                  {
                    color: busy ? theme.colors.textTertiary : theme.colors.primaryFillText,
                  },
                ]}
              >
                重新授权
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void handleClear()}
              style={[
                styles.secondaryPill,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                  opacity: busy ? 0.45 : 1,
                },
              ]}
              testID="sandbox-github-oauth-disconnect-btn"
            >
              <Text style={[styles.pillText, { color: theme.colors.text }]}>断开清除</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void handleStartDeviceAuth()}
            style={[
              styles.fullWidthPrimaryBtn,
              {
                backgroundColor: busy ? theme.colors.controlBg : theme.colors.primaryFill,
              },
            ]}
            testID="sandbox-github-oauth-btn"
          >
            <Text
              style={[
                styles.pillText,
                {
                  color: busy ? theme.colors.textTertiary : theme.colors.primaryFillText,
                },
              ]}
            >
              网页授权连接 GitHub
            </Text>
          </Pressable>
        )}

        {/* 折叠区域：高级手动输入凭证（PAT / SSH） */}
        <View
          style={[
            styles.advancedContainer,
            { borderTopColor: theme.colors.cardBorder },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => setAdvancedExpanded((prev) => !prev)}
            style={styles.advancedToggle}
            testID="sandbox-git-advanced-toggle"
          >
            <Text style={[styles.advancedToggleText, { color: theme.colors.textSecondary }]}>
              高级：手动输入凭证
            </Text>
            <Text style={[styles.advancedChevron, { color: theme.colors.textTertiary }]}>
              {advancedExpanded ? '收起' : '展开'}
            </Text>
          </Pressable>

          {advancedExpanded ? (
            <View style={styles.advancedBody}>
              <View style={styles.modeRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setGitMode('pat');
                    setInputValue('');
                    setFeedback(null);
                  }}
                  style={[
                    styles.modePill,
                    {
                      backgroundColor:
                        gitMode === 'pat' ? theme.colors.primaryFill : theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                  testID="sandbox-git-mode-pat"
                >
                  <Text
                    style={[
                      styles.modePillText,
                      {
                        color:
                          gitMode === 'pat' ? theme.colors.primaryFillText : theme.colors.text,
                      },
                    ]}
                  >
                    PAT 令牌
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setGitMode('ssh');
                    setInputValue('');
                    setFeedback(null);
                  }}
                  style={[
                    styles.modePill,
                    {
                      backgroundColor:
                        gitMode === 'ssh' ? theme.colors.primaryFill : theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                  testID="sandbox-git-mode-ssh"
                >
                  <Text
                    style={[
                      styles.modePillText,
                      {
                        color:
                          gitMode === 'ssh' ? theme.colors.primaryFillText : theme.colors.text,
                      },
                    ]}
                  >
                    SSH 私钥
                  </Text>
                </Pressable>
              </View>

              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
                multiline={gitMode === 'ssh'}
                onChangeText={setInputValue}
                placeholder={
                  gitMode === 'pat'
                    ? '输入 GitHub Personal Access Token'
                    : '粘贴 SSH 私钥内容（PEM / OpenSSH 格式）'
                }
                placeholderTextColor={theme.colors.textTertiary}
                secureTextEntry={gitMode === 'pat'}
                style={[
                  gitMode === 'ssh' ? styles.sshInput : styles.patInput,
                  {
                    color: theme.colors.text,
                    backgroundColor: theme.colors.codeBg,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="sandbox-git-cred-input"
                value={inputValue}
              />

              <View style={styles.actionsRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={!inputValue.trim() || busy}
                  onPress={() => void handleSave()}
                  style={[
                    styles.primaryPill,
                    {
                      backgroundColor:
                        !inputValue.trim() || busy
                          ? theme.colors.controlBg
                          : theme.colors.primaryFill,
                    },
                  ]}
                  testID="sandbox-git-cred-save"
                >
                  <Text
                    style={[
                      styles.pillText,
                      {
                        color:
                          !inputValue.trim() || busy
                            ? theme.colors.textTertiary
                            : theme.colors.primaryFillText,
                      },
                    ]}
                  >
                    {busy ? '处理中…' : '加密保存'}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={busy || (!summary.hasPat && !summary.hasSshKey)}
                  onPress={() => void handleClear()}
                  style={[
                    styles.secondaryPill,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                      opacity: !summary.hasPat && !summary.hasSshKey ? 0.45 : 1,
                    },
                  ]}
                  testID="sandbox-git-cred-clear"
                >
                  <Text style={[styles.pillText, { color: theme.colors.text }]}>清除凭证</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>

        {feedback ? (
          <Text style={[styles.feedbackText, { color: theme.colors.textSecondary }]}>
            {feedback}
          </Text>
        ) : null}

        <Text style={[styles.securityNotice, { color: theme.colors.textTertiary }]}>
          {Platform.OS === 'ios'
            ? '安全说明：凭证仅加密存储于 iOS Keychain / SecureStore 中，绝不会写入工作区文件、终端日志或 AI 对话提示词。'
            : '安全说明：凭证仅加密存储于 Android Keystore / SecureStore 中，绝不会写入工作区文件、终端日志或 AI 对话提示词。'}
        </Text>
      </View>

      {/* GitHub Device Flow 授权弹窗（极简黑白灰单色风格） */}
      <Modal
        animationType="fade"
        onRequestClose={handleCloseDeviceModal}
        transparent
        visible={deviceModalVisible}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="sandbox-github-device-modal"
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              GitHub 网页授权连接
            </Text>
            <Text style={[styles.modalDesc, { color: theme.colors.textSecondary }]}>
              在系统浏览器打开的 GitHub 页面中输入以下一次性授权码，完成后应用会自动加密保存凭证。
            </Text>

            {deviceUserCode ? (
              <View
                style={[
                  styles.codeBox,
                  {
                    backgroundColor: theme.colors.codeBg,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text
                  selectable
                  style={[styles.userCodeText, { color: theme.colors.text }]}
                  testID="sandbox-github-device-code"
                >
                  {deviceUserCode}
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.codeBox,
                  {
                    backgroundColor: theme.colors.codeBg,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <ActivityIndicator color={theme.colors.textSecondary} size="small" />
              </View>
            )}

            {deviceUserCode ? (
              <View style={styles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCopyUserCode()}
                  style={[
                    styles.modalActionBtn,
                    {
                      backgroundColor: theme.colors.primaryFill,
                    },
                  ]}
                  testID="sandbox-github-device-copy-btn"
                >
                  <Text style={[styles.pillText, { color: theme.colors.primaryFillText }]}>
                    {copiedCode ? '已复制短码' : '复制短码'}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleOpenVerificationUri()}
                  style={[
                    styles.modalActionBtn,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.cardBorder,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                  testID="sandbox-github-device-open-btn"
                >
                  <Text style={[styles.pillText, { color: theme.colors.text }]}>
                    打开 GitHub 授权页
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {deviceStatusText ? (
              <View style={styles.statusInlineRow}>
                {devicePhase === 'requesting' ||
                devicePhase === 'waiting' ||
                devicePhase === 'saving' ? (
                  <ActivityIndicator color={theme.colors.textSecondary} size="small" />
                ) : null}
                <Text style={[styles.modalStatusText, { color: theme.colors.textSecondary }]}>
                  {deviceStatusText}
                </Text>
              </View>
            ) : null}

            {deviceError ? (
              <Text
                style={[styles.modalErrorText, { color: theme.colors.text }]}
                testID="sandbox-github-device-error"
              >
                {deviceError}
              </Text>
            ) : null}

            <View style={styles.modalFooterRow}>
              {devicePhase === 'error' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleStartDeviceAuth()}
                  style={[
                    styles.primaryPill,
                    { backgroundColor: theme.colors.primaryFill },
                  ]}
                  testID="sandbox-github-device-retry-btn"
                >
                  <Text style={[styles.pillText, { color: theme.colors.primaryFillText }]}>
                    重新获取
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={handleCloseDeviceModal}
                style={[
                  styles.secondaryPill,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="sandbox-github-device-cancel-btn"
              >
                <Text style={[styles.pillText, { color: theme.colors.text }]}>
                  {devicePhase === 'error' ? '关闭' : '取消授权'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
  },
  card: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  cardTitle: {
    ...typography.body,
    fontWeight: '700',
  },
  cardDesc: {
    ...typography.footnote,
  },
  statusRow: {
    alignItems: 'center',
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  statusMeta: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  rowValue: {
    ...typography.caption,
  },
  smallPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  smallPillText: {
    ...typography.caption,
    fontWeight: '600',
  },
  fullWidthPrimaryBtn: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  advancedContainer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
  },
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  advancedToggleText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  advancedChevron: {
    ...typography.caption,
  },
  advancedBody: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modePill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  modePillText: {
    ...typography.caption,
    fontWeight: '600',
  },
  patInput: {
    ...typography.footnote,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT,
    minHeight: 42,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  sshInput: {
    ...typography.footnote,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT,
    minHeight: 96,
    padding: spacing.md,
    textAlignVertical: 'top',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  primaryPill: {
    borderRadius: 999,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  secondaryPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  feedbackText: {
    ...typography.caption,
    fontWeight: '600',
  },
  securityNotice: {
    ...typography.caption,
    lineHeight: 17,
  },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
    maxWidth: 420,
    padding: spacing.lg,
    width: '100%',
  },
  modalTitle: {
    ...typography.body,
    fontWeight: '700',
  },
  modalDesc: {
    ...typography.footnote,
    lineHeight: 19,
  },
  codeBox: {
    alignItems: 'center',
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 72,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  userCodeText: {
    fontFamily: MONO_FONT,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 4,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modalActionBtn: {
    alignItems: 'center',
    borderRadius: 999,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  statusInlineRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modalStatusText: {
    ...typography.caption,
    flex: 1,
    lineHeight: 17,
  },
  modalErrorText: {
    ...typography.footnote,
    fontWeight: '600',
    lineHeight: 19,
  },
  modalFooterRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
  },
});
