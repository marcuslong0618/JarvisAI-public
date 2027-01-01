import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type {
  SandboxGitCredentialSummary,
  SandboxKeepAliveStatus,
} from '@/services/sandbox/sandboxTypes';
import { getSandboxGitCredentialStore } from '@/services/security/apiKeyStore';

export interface SandboxSettingsSectionProps {
  keepAlive: SandboxKeepAliveStatus | null;
  foregroundServiceRunning: boolean;
  onToggleForegroundService: () => Promise<void> | void;
  onOpenBatteryWhitelist: () => Promise<void> | void;
}

type GitInputMode = 'pat' | 'ssh';

const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

const EMPTY_SUMMARY: SandboxGitCredentialSummary = {
  mode: 'none',
  hasPat: false,
  maskedPat: null,
  hasSshKey: false,
  sshKeyFingerprint: null,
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

  const loadSummary = useCallback(async () => {
    try {
      const store = await getSandboxGitCredentialStore();
      const next = await store.getSummary();
      setSummary(next);
    } catch {
      setSummary(EMPTY_SUMMARY);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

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
      setFeedback(gitMode === 'pat' ? '✓ 已加密保存 PAT 令牌' : '✓ 已加密保存 SSH 私钥');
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

  const statusText = summary.hasPat
    ? `✓ 已配置 PAT（${summary.maskedPat ?? '已隐藏'}）`
    : summary.hasSshKey
      ? `✓ 已配置 SSH 私钥（${summary.sshKeyFingerprint ?? '已保存'}）`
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
                  {isFgRunning ? '✓ 运行中' : '未启动'}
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
                  {isWhitelisted ? '✓ 已加入白名单' : '! 可能被系统省电限制'}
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

      {/* Card 2: GitHub 加密凭证（PAT / SSH） */}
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
          GitHub 加密凭证（PAT / SSH）
        </Text>
        <Text style={[styles.statusLine, { color: theme.colors.textSecondary }]}>
          当前状态：{statusText}
        </Text>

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
  statusLine: {
    ...typography.footnote,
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
});
