import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Button, GroupedSection, Row, Screen } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  bootstrapRuntime,
  cancelCommand,
  execCommand,
  getMiniLinuxDownloadUrl,
  getPluginStatus,
  type PluginStatus,
  subscribeSandboxEvents,
} from '@/services/sandbox/sandboxBridge';
import { evaluatePluginCompatibility } from '@/services/sandbox/sandboxSupervisor';
import { useSandboxStore } from '@/stores/sandboxStore';
import { FilePreviewEditorModal } from './FilePreviewEditorModal';
import { SandboxSettingsSection } from './SandboxSettingsSection';
import { WorkspaceFileBrowser } from './WorkspaceFileBrowser';
import { WorkspaceSwitcherModal } from './WorkspaceSwitcherModal';

const QUICK_COMMANDS = ['python3 -V', 'node -v', 'git --version', 'ls -la'] as const;
const IOS_QUICK_COMMANDS = [
  'node -v',
  'node -e "console.log(1 + 1)"',
  'pwd',
  'ls -la',
  'uname -m',
  'python3 -V',
  'git --version',
] as const;
const FRIENDLY_QUICK_TESTS = [
  { id: 'py', label: '验证 Python', command: 'python3 -V', okPrefix: 'Python 运行正常' },
  { id: 'node', label: '验证 Node', command: 'node -v', okPrefix: 'Node 运行正常' },
  { id: 'ls', label: '查看工作区', command: 'ls -la', okPrefix: '工作区目录正常' },
] as const;
const IOS_FRIENDLY_QUICK_TESTS = [
  { id: 'py', label: '验证 Python 3', command: 'python3 -V', okPrefix: 'Python 3 运行正常' },
  { id: 'git', label: '验证 Git', command: 'git --version', okPrefix: 'Git 运行正常' },
  { id: 'node', label: '验证 Node (JSC)', command: 'node -e "console.log(\'JSC OK: \' + (1 + 1))"', okPrefix: 'JSC 运行正常' },
  { id: 'ls', label: '查看工作区', command: 'ls -la', okPrefix: '工作区目录正常' },
] as const;

const BOOTSTRAP_STEPS = [
  { step: 1, label: '准备基础环境' },
  { step: 2, label: '连接加速源' },
  { step: 3, label: '安装 Python / Node / Git' },
] as const;

const TERMINAL_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

export interface BootstrapProgressState {
  activeStep: number; // 0 = idle, 1..3 = active step
  percent: number;
  label: string;
}

/**
 * 解析原生初始化日志中的 `[1/3]` / `[2/3]` / `[3/3]` 标记，映射为小白友好的步骤与进度。
 */
export function parseBootstrapProgress(
  log: string,
  bootstrapping: boolean,
): BootstrapProgressState {
  const matches = [...log.matchAll(/\[([1-3])\/3\]/g)];
  const lastMatch = matches[matches.length - 1];
  if (lastMatch) {
    const stepNum = Number(lastMatch[1]);
    const matched = BOOTSTRAP_STEPS.find((item) => item.step === stepNum);
    return {
      activeStep: stepNum,
      percent: Math.round((stepNum / 3) * 100),
      label: matched?.label ?? BOOTSTRAP_STEPS[0].label,
    };
  }
  if (bootstrapping) {
    return {
      activeStep: 1,
      percent: 15,
      label: BOOTSTRAP_STEPS[0].label,
    };
  }
  return {
    activeStep: 0,
    percent: 0,
    label: '',
  };
}

function formatCompactRuntimeSummary(
  pluginStatus: PluginStatus | null,
  platform?: string,
): string {
  if (platform === 'ios') {
    const nodeVer = pluginStatus?.nodeVersion || 'JSC (iOS Native)';
    const pyVer = pluginStatus?.pythonVersion || 'pending-phase2';
    const gitVer = pluginStatus?.gitVersion || 'pending-phase2';
    const phase2Pending = pyVer === 'pending-phase2' || gitVer === 'pending-phase2';
    return phase2Pending
      ? `Node: ${nodeVer} · Python / Git: Phase 2 待接入`
      : `Node: ${nodeVer} · Python: ${pyVer} · Git: ${gitVer}`;
  }

  const formatPart = (
    raw: string | null | undefined,
    prefix: string,
    fallback: string,
  ): string => {
    if (!raw) return fallback;
    const match = /(\d+\.\d+(?:\.\d+)?)/.exec(raw);
    const verStr = match?.[1];
    if (!verStr) return raw.trim();
    const parts = verStr.split('.');
    const shortVer = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : parts[0];
    return `${prefix} ${prefix === 'Node' ? parts[0] : shortVer}`;
  };

  return [
    formatPart(pluginStatus?.pythonVersion, 'Python', 'Python'),
    formatPart(pluginStatus?.nodeVersion, 'Node', 'Node'),
    formatPart(pluginStatus?.gitVersion, 'Git', 'Git'),
  ].join(' · ');
}

function formatRuntimeValue(
  runtime: { available: boolean; version: string | null } | undefined,
  pluginVer?: string | null,
): string {
  if (pluginVer === 'pending-phase2' || runtime?.version === 'pending-phase2') {
    return '待接入（Phase 2）';
  }
  if (pluginVer) {
    return pluginVer;
  }
  if (!runtime || !runtime.available) {
    return '未就绪（需扩展包）';
  }
  return runtime.version ? `v${runtime.version}` : '已就绪';
}

function formatArchLabel(abi: string, isEmulatorAbi: boolean): string {
  if (abi === 'x86_64' || isEmulatorAbi) {
    return `${abi}（模拟器）`;
  }
  if (abi === 'arm64-v8a' || abi === 'arm64') {
    return `${abi}（真机）`;
  }
  return abi;
}

export function LinuxSandboxScreen() {
  const theme = useColorTheme();
  const status = useSandboxStore((s) => s.status);
  const currentRelPath = useSandboxStore((s) => s.currentRelPath);
  const files = useSandboxStore((s) => s.files);
  const selectedFilePath = useSandboxStore((s) => s.selectedFilePath);
  const selectedFileContent = useSandboxStore((s) => s.selectedFileContent);
  const selectedFileReadMeta = useSandboxStore((s) => s.selectedFileReadMeta);
  const workspaces = useSandboxStore((s) => s.workspaces);
  const activeWorkspaceId = useSandboxStore((s) => s.activeWorkspaceId);
  const activeWorkspaceName = useSandboxStore((s) => s.activeWorkspaceName);
  const health = useSandboxStore((s) => s.health);
  const keepAlive = useSandboxStore((s) => s.keepAlive);
  const viewMode = useSandboxStore((s) => s.viewMode);
  const sortBy = useSandboxStore((s) => s.sortBy);
  const expandedDirs = useSandboxStore((s) => s.expandedDirs);
  const loading = useSandboxStore((s) => s.loading);
  const error = useSandboxStore((s) => s.error);
  const refreshStatus = useSandboxStore((s) => s.refreshStatus);
  const loadFiles = useSandboxStore((s) => s.loadFiles);
  const openFile = useSandboxStore((s) => s.openFile);
  const saveFile = useSandboxStore((s) => s.saveFile);
  const loadNextFileChunk = useSandboxStore((s) => s.loadNextFileChunk);
  const loadWorkspaces = useSandboxStore((s) => s.loadWorkspaces);
  const createNewWorkspace = useSandboxStore((s) => s.createNewWorkspace);
  const switchActiveWorkspace = useSandboxStore((s) => s.switchActiveWorkspace);
  const renameExistingWorkspace = useSandboxStore((s) => s.renameExistingWorkspace);
  const deleteExistingWorkspace = useSandboxStore((s) => s.deleteExistingWorkspace);
  const setViewMode = useSandboxStore((s) => s.setViewMode);
  const setSortBy = useSandboxStore((s) => s.setSortBy);
  const toggleDirExpanded = useSandboxStore((s) => s.toggleDirExpanded);
  const createFolder = useSandboxStore((s) => s.createFolder);
  const deleteEntry = useSandboxStore((s) => s.deleteEntry);
  const renameEntry = useSandboxStore((s) => s.renameEntry);
  const shareFile = useSandboxStore((s) => s.shareFile);
  const refreshHealth = useSandboxStore((s) => s.refreshHealth);
  const triggerHealthRecovery = useSandboxStore((s) => s.triggerHealthRecovery);
  const refreshKeepAlive = useSandboxStore((s) => s.refreshKeepAlive);
  const openBatteryWhitelistGuide = useSandboxStore((s) => s.openBatteryWhitelistGuide);
  const startForegroundTask = useSandboxStore((s) => s.startForegroundTask);
  const stopForegroundTask = useSandboxStore((s) => s.stopForegroundTask);
  const clearSelectedFile = useSandboxStore((s) => s.clearSelectedFile);

  const [pluginStatus, setPluginStatus] = useState<PluginStatus | null>(null);
  const [workspaceSwitcherOpen, setWorkspaceSwitcherOpen] = useState(false);
  const [showFileBrowserInSafeMode, setShowFileBrowserInSafeMode] = useState(false);
  const [terminalLog, setTerminalLog] = useState<string>('');
  const [commandInput, setCommandInput] = useState<string>(
    Platform.OS === 'ios'
      ? 'node -v && pwd && ls -la'
      : 'python3 -V && node -v && git --version',
  );
  const commandEditedRef = useRef(false);
  const [bootstrapping, setBootstrapping] = useState<boolean>(false);
  const [runningCmd, setRunningCmd] = useState<boolean>(false);
  const [showBootstrapLogs, setShowBootstrapLogs] = useState<boolean>(false);
  const [showAdvancedTerminal, setShowAdvancedTerminal] = useState<boolean>(false);
  const [quickTestFeedback, setQuickTestFeedback] = useState<string | null>(null);
  const [newFileModalVisible, setNewFileModalVisible] = useState(false);
  const [newFileName, setNewFileName] = useState('hello.py');
  const [newFileContent, setNewFileContent] = useState('print("Hello from JarvisAI /workspace")\n');

  const logScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const appendLog = useCallback((chunk: string) => {
    if (!isMountedRef.current) return;
    setTerminalLog((prev) => {
      const next = prev + chunk;
      return next.length > 64_000 ? next.slice(next.length - 64_000) : next;
    });
  }, []);

  const refreshAll = useCallback(
    async (relPath = currentRelPath) => {
      const [nextStatus, pStatus] = await Promise.all([
        refreshStatus(),
        getPluginStatus().catch(() => null),
        loadFiles(relPath),
        loadWorkspaces().catch(() => undefined),
        refreshHealth().catch(() => undefined),
        refreshKeepAlive().catch(() => undefined),
      ]);
      if (!isMountedRef.current) return;
      if (
        nextStatus.supported &&
        (nextStatus.platform === 'android' || nextStatus.platform === 'ios')
      ) {
        setPluginStatus(pStatus);
        if (!commandEditedRef.current) {
          setCommandInput(
            nextStatus.platform === 'ios'
              ? 'node -v && pwd && ls -la'
              : 'python3 -V && node -v && git --version',
          );
        }
      } else {
        setPluginStatus(null);
      }
    },
    [currentRelPath, loadFiles, loadWorkspaces, refreshHealth, refreshKeepAlive, refreshStatus],
  );

  useEffect(() => {
    void refreshAll('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeSandboxEvents((event) => {
      if (event.type === 'stdout' || event.type === 'stderr') {
        if (event.chunk) {
          appendLog(event.chunk);
        }
      } else if (event.type === 'complete') {
        const suffix =
          event.exitCode === 0
            ? '\n[exit 0]\n'
            : `\n[exit ${event.exitCode ?? -1}]${event.errorMessage ? ` ${event.errorMessage}` : ''}\n`;
        appendLog(suffix);
      }
    });
    return unsubscribe;
  }, [appendLog]);

  const handleRefresh = () => {
    void refreshAll();
  };

  const handleOpenDownload = async () => {
    const url = getMiniLinuxDownloadUrl();
    try {
      await Linking.openURL(url);
    } catch (err) {
      Alert.alert('无法打开链接', err instanceof Error ? err.message : url);
    }
  };

  const handleBootstrap = async () => {
    if (bootstrapping || runningCmd) return;
    setBootstrapping(true);
    setTerminalLog('');
    appendLog('$ bootstrapRuntime\n');
    try {
      const res = await bootstrapRuntime();
      if (!res.ok) {
        Alert.alert('启用失败', res.errorMessage ?? `退出码 ${res.exitCode}`);
      }
      await refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '启用失败';
      appendLog(`[error] ${msg}\n`);
      Alert.alert('启用失败', msg);
    } finally {
      if (isMountedRef.current) {
        setBootstrapping(false);
      }
    }
  };

  const handleRunCommand = async (rawCmd?: string, friendlyLabel?: string) => {
    const cmd = (rawCmd ?? commandInput).trim();
    if (!cmd || runningCmd || bootstrapping) return;
    setRunningCmd(true);
    if (friendlyLabel) {
      setQuickTestFeedback(`正在${friendlyLabel}…`);
    }
    appendLog(`\n$ ${cmd}\n`);
    try {
      const res = await execCommand(cmd, activeWorkspaceId || 'default');
      if (res.status !== 'ok' && res.stderr && !terminalLog.endsWith(res.stderr)) {
        if (res.exitCode !== 0 && res.stderr) {
          appendLog(`${res.stderr}\n`);
        }
      }
      if (friendlyLabel && isMountedRef.current) {
        if (res.exitCode === 0) {
          const firstLine = (res.stdout || '').trim().split('\n')[0] ?? '';
          setQuickTestFeedback(
            firstLine ? `✓ ${friendlyLabel}：${firstLine}` : `✓ ${friendlyLabel}完成`,
          );
        } else {
          setQuickTestFeedback(`! ${friendlyLabel}失败（退出码 ${res.exitCode}）`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '命令执行失败';
      appendLog(`[error] ${msg}\n`);
      if (friendlyLabel && isMountedRef.current) {
        setQuickTestFeedback(`! ${msg}`);
      }
    } finally {
      if (isMountedRef.current) {
        setRunningCmd(false);
      }
    }
  };

  const handleCancelCommand = async () => {
    try {
      await cancelCommand();
      appendLog('\n[cancelled]\n');
    } catch {
      // Ignore cancel errors
    }
  };

  const handleGoParent = () => {
    if (!currentRelPath) return;
    const parts = currentRelPath.split('/').filter(Boolean);
    parts.pop();
    void loadFiles(parts.join('/'));
  };

  const handleCreateSampleFile = async () => {
    const trimmed = newFileName.trim();
    if (!trimmed) {
      Alert.alert('文件名不能为空', '请输入相对文件名，例如 hello.py');
      return;
    }
    const targetPath = currentRelPath ? `${currentRelPath}/${trimmed}` : trimmed;
    try {
      await saveFile(targetPath, newFileContent);
      setNewFileModalVisible(false);
    } catch (err) {
      Alert.alert('写入失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const runtimes = status?.envConfig?.runtimes;
  const isIos = status?.platform === 'ios';
  const isSandboxSupported = status
    ? status.supported && (status.platform === 'android' || status.platform === 'ios')
    : false;
  const pluginInstalled = Boolean(pluginStatus?.installed ?? status?.pluginInstalled);
  const isRootfsReady = Boolean(pluginStatus?.rootfsReady ?? status?.rootfsReady);
  const compatibility = useMemo(
    () =>
      evaluatePluginCompatibility({
        installed: pluginInstalled,
        pluginVersion: pluginStatus?.pluginVersion ?? status?.pluginVersion ?? null,
        aidlVersion: pluginStatus?.aidlVersion ?? status?.aidlVersion,
        capabilities: pluginStatus?.capabilities ?? status?.capabilities,
        platform: status?.platform,
      }),
    [pluginInstalled, pluginStatus, status],
  );
  const isSafeMode = health?.runtimeState === 'SAFE_MODE';
  const isProbation = health?.runtimeState === 'PROBATION';
  const unsupportedPlatformLabel = `${status?.platform ?? '未知'}（仅 Android / iOS 原生工程支持本地沙盒）`;
  const activeQuickTests = isIos ? IOS_FRIENDLY_QUICK_TESTS : FRIENDLY_QUICK_TESTS;
  const activeQuickCommands = isIos ? IOS_QUICK_COMMANDS : QUICK_COMMANDS;

  const progressState = useMemo(
    () => parseBootstrapProgress(terminalLog, bootstrapping),
    [terminalLog, bootstrapping],
  );
  const showProgressBar = bootstrapping || progressState.activeStep > 0;

  return (
    <Screen onBack={() => router.back()} scroll title={isIos ? 'iOS 原生沙盒' : '本地编程环境'}>
      {/* 加载中占位 */}
      {!status ? (
        <View style={styles.loadingWrap} testID="sandbox-loading-state">
          <ActivityIndicator color={theme.colors.text} />
          <Text style={[styles.loadingHint, { color: theme.colors.textSecondary }]}>
            正在检测本地环境…
          </Text>
        </View>
      ) : null}

      {/* 不支持平台友好提示（例如 Web 或未集成原生模块） */}
      {status && !isSandboxSupported ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-non-android-card"
        >
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            当前运行环境不支持本地沙盒
          </Text>
          <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
            当前设备为 {unsupportedPlatformLabel}。你仍可通过远程桌面桥接连接你的电脑执行代码。
          </Text>
          <View style={styles.cardActions}>
            <Button
              onPress={() => router.push('/pc-bridge')}
              testID="sandbox-connect-desktop-btn"
              title="前往远程桌面桥接"
            />
          </View>
        </View>
      ) : null}

      {/* 状态 1：内置运行时二进制未就绪（如非 arm64 架构 / 调试包未注入 .so） */}
      {status && isSandboxSupported && !pluginInstalled ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-plugin-install-card"
        >
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            内置 Mini-Linux 运行时未就绪
          </Text>
          <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
            当前安装包未检测到内置的 PRoot 二进制（libproot.so，仅支持 arm64-v8a 真机正式版）。请确认已使用包含内置运行时资产的正式安装包。
          </Text>

          <View
            style={[
              styles.stepsBox,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.stepLine, { color: theme.colors.text }]}>
              当前架构：{status.primaryAbi}
            </Text>
            <Text style={[styles.stepLine, { color: theme.colors.text }]}>
              运行时模式：内置独立进程隔离（PRoot + Alpine 3.21）
            </Text>
          </View>

          <View style={styles.cardActions}>
            <Button
              onPress={handleRefresh}
              testID="sandbox-recheck-button"
              title="重新检测内置运行时"
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      {/* 状态 2：内置运行时已就绪，待初始化 / 初始化中 */}
      {status && isSandboxSupported && pluginInstalled && !isRootfsReady ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-bootstrap-card"
        >
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            {isIos ? 'iOS 原生沙盒待初始化' : '内置 Mini-Linux 运行时已就绪'}
          </Text>
          <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
            {isIos
              ? '点击下方按钮运行工作区与原生 JavaScriptCore 引擎自检，完成后即可使用。'
              : '无需安装外部插件，点击下方按钮即可初始化内置 Alpine + Python / Node / Git 环境。'}
          </Text>

          <View style={styles.cardActions}>
            <Button
              disabled={bootstrapping}
              onPress={() => void handleBootstrap()}
              testID="sandbox-bootstrap-button"
              title={
                bootstrapping
                  ? isIos
                    ? '正在自检 iOS 原生沙盒…'
                    : '正在初始化内置 Mini-Linux 环境…'
                  : isIos
                    ? '初始化并自检 iOS 原生沙盒'
                    : '初始化内置 Mini-Linux 环境（Alpine + Python/Node/Git）'
              }
            />
          </View>

          {showProgressBar ? (
            <View
              style={[
                styles.progressCard,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="sandbox-bootstrap-progress"
            >
              <View style={styles.progressHeader}>
                <Text style={[styles.progressCurrentLabel, { color: theme.colors.text }]}>
                  {progressState.label}
                </Text>
                <Text style={[styles.progressPercent, { color: theme.colors.textSecondary }]}>
                  {progressState.percent}%
                </Text>
              </View>
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: theme.colors.controlBg },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: theme.colors.primaryFill,
                      width: `${progressState.percent}%`,
                    },
                  ]}
                />
              </View>
              <View style={styles.progressStepsRow}>
                {BOOTSTRAP_STEPS.map((item) => {
                  const done = progressState.activeStep > item.step;
                  const active = progressState.activeStep === item.step;
                  return (
                    <Text
                      key={item.step}
                      style={[
                        styles.progressStepItem,
                        {
                          color:
                            done || active ? theme.colors.text : theme.colors.textTertiary,
                          fontWeight: active ? '600' : '400',
                        },
                      ]}
                    >
                      {done ? '✓ ' : active ? '● ' : '○ '}
                      {item.label}
                    </Text>
                  );
                })}
              </View>
            </View>
          ) : null}

          <Pressable
            onPress={() => setShowBootstrapLogs((prev) => !prev)}
            style={styles.collapseRow}
            testID="sandbox-toggle-logs-button"
          >
            <Text style={[styles.collapseText, { color: theme.colors.textSecondary }]}>
              {showBootstrapLogs ? '收起详细日志 ⌃' : '查看详细日志 ⌄'}
            </Text>
          </Pressable>

          {showBootstrapLogs ? (
            <ScrollView
              onContentSizeChange={() => logScrollRef.current?.scrollToEnd({ animated: true })}
              ref={logScrollRef}
              style={[
                styles.terminalBox,
                {
                  backgroundColor: theme.colors.codeBg,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="sandbox-bootstrap-logs-drawer"
            >
              <Text selectable style={[styles.terminalText, { color: theme.colors.text }]}>
                {terminalLog || '等待输出…'}
              </Text>
            </ScrollView>
          ) : null}
        </View>
      ) : null}

      {/* 旧版插件 v0.1.0 平滑降级升级提示 */}
      {status && isSandboxSupported && pluginInstalled && compatibility.mode === 'legacy_v0_1' ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-legacy-plugin-banner"
        >
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            检测到旧版沙盒扩展包（{compatibility.pluginVersion ?? 'v0.1.0'}）
          </Text>
          <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
            {compatibility.notice ??
              '当前已自动平滑降级兼容运行；升级至 v0.2.0 扩展包可解锁多工作区原生隔离、流式执行与进程组真取消。'}
          </Text>
          <View style={styles.cardActions}>
            <Button
              onPress={() => void handleOpenDownload()}
              testID="sandbox-upgrade-plugin-btn"
              title="前往升级 v0.2.0 扩展包"
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      {/* Safe Mode / Probation 高可用自愈恢复卡片 */}
      {status && isSandboxSupported && (isSafeMode || isProbation) ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.card,
              borderColor: isSafeMode ? theme.colors.danger : theme.colors.text,
            },
          ]}
          testID="sandbox-safe-mode-card"
        >
          <View style={styles.readyHeaderRow}>
            <View
              style={[
                styles.readyDot,
                { backgroundColor: isSafeMode ? theme.colors.danger : theme.colors.text },
              ]}
            />
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
              {isSafeMode ? '安全模式（Safe Mode）' : '稳定性探测期（PROBATION）'}
            </Text>
          </View>
          <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
            {isSafeMode
              ? `运行时连续异常 ${health?.consecutiveCrashes ?? 2} 次，已暂停自动命令执行以保护电量与数据。${
                  health?.lastFailureReason ? `最近原因：${health.lastFailureReason}` : ''
                }`
              : '正在进行 2 分钟无崩溃健康观察，通过后将自动恢复稳定状态并刷新 LKG 快照。'}
          </Text>
          {health?.lastKnownGood ? (
            <Text style={[styles.quickTestLabel, { color: theme.colors.textTertiary }]}>
              LKG 快照：v{health.lastKnownGood.pluginVersion ?? '-'} ·{' '}
              {new Date(health.lastKnownGood.verifiedAt).toLocaleString()}
            </Text>
          ) : null}
          <View style={styles.cardActions}>
            <Button
              onPress={() => void triggerHealthRecovery('retry').then(() => refreshAll())}
              testID="sandbox-safe-mode-retry-btn"
              title="重试启动（2分钟探测）"
            />
            <Button
              onPress={() => void triggerHealthRecovery('rebuild').then(() => refreshAll())}
              testID="sandbox-safe-mode-rebuild-btn"
              title="重建运行时（保留工作区数据）"
              variant="secondary"
            />
            <Button
              onPress={() => setShowFileBrowserInSafeMode((prev) => !prev)}
              testID="sandbox-safe-mode-browse-btn"
              title={showFileBrowserInSafeMode ? '收起工作区文件' : '浏览/导出工作区文件'}
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      {/* 状态 3：就绪状态（小白主视图 + 折叠高级终端） */}
      {status && isSandboxSupported && pluginInstalled && isRootfsReady ? (
        <>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="sandbox-ready-card"
          >
            <View style={styles.readyHeaderRow}>
              <View style={[styles.readyDot, { backgroundColor: theme.colors.primaryFill }]} />
              <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
                {isIos ? 'iOS 原生沙盒已就绪' : '本地编程环境已就绪'}
              </Text>
              <Pressable
                onPress={() => setWorkspaceSwitcherOpen(true)}
                style={[
                  styles.quickChip,
                  {
                    borderColor: theme.colors.cardBorder,
                    backgroundColor: theme.colors.controlBg,
                    marginLeft: 'auto',
                  },
                ]}
                testID="sandbox-screen-workspace-pill"
              >
                <Text style={[styles.quickChipText, { color: theme.colors.text }]}>
                  工作区 · {activeWorkspaceName} ⌄
                </Text>
              </Pressable>
            </View>
            <Text style={[styles.readySummaryText, { color: theme.colors.textSecondary }]}>
              {formatCompactRuntimeSummary(pluginStatus, status.platform)}
            </Text>
            <Text style={[styles.cardDesc, { color: theme.colors.textSecondary }]}>
              {isIos
                ? 'Phase 1 已内置多工作区、轻量 Shell 与原生 JavaScriptCore (node / js)；Python 与 Git 将在 Phase 2 接入 XCFramework。'
                : '现在可以直接在聊天里用自然语言让 AI 写代码、做计算或本地运行脚本。'}
            </Text>

            <View style={styles.cardActions}>
              <Button
                onPress={() => router.navigate('/')}
                testID="sandbox-go-chat-button"
                title="去聊天里直接用"
              />
              {isIos ? (
                <Button
                  disabled={bootstrapping}
                  onPress={() => void handleBootstrap()}
                  testID="sandbox-rebootstrap-button"
                  title={bootstrapping ? '自检中…' : '重新自检'}
                  variant="secondary"
                />
              ) : null}
            </View>

            <View style={styles.quickTestSection}>
              <Text style={[styles.quickTestLabel, { color: theme.colors.textTertiary }]}>
                快捷自检
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickChipsRow}
              >
                {activeQuickTests.map((item) => (
                  <Pressable
                    key={item.id}
                    disabled={runningCmd}
                    onPress={() => void handleRunCommand(item.command, item.label)}
                    style={[
                      styles.quickChip,
                      {
                        borderColor: theme.colors.cardBorder,
                        backgroundColor: theme.colors.bgSecondary,
                      },
                    ]}
                    testID={`sandbox-quick-test-${item.id}`}
                  >
                    <Text style={[styles.quickChipText, { color: theme.colors.text }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              {quickTestFeedback ? (
                <Text
                  style={[styles.quickTestFeedback, { color: theme.colors.textSecondary }]}
                  testID="sandbox-quick-test-feedback"
                >
                  {quickTestFeedback}
                </Text>
              ) : null}
            </View>
          </View>

          {/* 折叠：高级终端（开发者模式） */}
          <Pressable
            onPress={() => setShowAdvancedTerminal((prev) => !prev)}
            style={[
              styles.advancedToggleCard,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="sandbox-advanced-toggle"
          >
            <Text style={[styles.advancedToggleTitle, { color: theme.colors.text }]}>
              高级终端（开发者模式）
            </Text>
            <Text style={[styles.collapseText, { color: theme.colors.textSecondary }]}>
              {showAdvancedTerminal ? '收起 ⌃' : '展开 ⌄'}
            </Text>
          </Pressable>

          {showAdvancedTerminal ? (
            <>
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="sandbox-terminal-card"
              >
                <View style={styles.terminalHeaderRow}>
                  <View style={[styles.readyPill, { backgroundColor: theme.colors.primaryFill }]}>
                    <Text style={[styles.readyPillText, { color: theme.colors.primaryFillText }]}>
                      READY
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.terminalVersions, { color: theme.colors.textSecondary }]}
                  >
                    {[
                      pluginStatus?.pythonVersion ?? 'Python',
                      pluginStatus?.nodeVersion ?? 'Node',
                      pluginStatus?.gitVersion ?? 'Git',
                    ].join(' · ')}
                  </Text>
                </View>

                <ScrollView
                  onContentSizeChange={() => logScrollRef.current?.scrollToEnd({ animated: true })}
                  ref={logScrollRef}
                  style={[
                    styles.terminalBox,
                    {
                      backgroundColor: theme.colors.codeBg,
                      borderColor: theme.colors.cardBorder,
                    },
                  ]}
                >
                  <Text selectable style={[styles.terminalText, { color: theme.colors.text }]}>
                    {terminalLog ||
                      (isIos
                        ? 'iOS 原生沙盒终端已就绪（Python 3 / Node (JSC) / Git / Shell），输入命令或点击下方快捷胶囊执行。'
                        : 'Mini-Linux 终端已就绪，输入命令或点击下方快捷胶囊执行。')}
                  </Text>
                </ScrollView>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickChipsRow}
                >
                  {activeQuickCommands.map((cmd) => (
                    <Pressable
                      key={cmd}
                      onPress={() => {
                        commandEditedRef.current = true;
                        setCommandInput(cmd);
                        void handleRunCommand(cmd);
                      }}
                      style={[
                        styles.quickChip,
                        {
                          borderColor: theme.colors.cardBorder,
                          backgroundColor: theme.colors.bg,
                        },
                      ]}
                    >
                      <Text style={[styles.monoChipText, { color: theme.colors.text }]}>
                        {cmd}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!runningCmd}
                  onChangeText={(text) => {
                    commandEditedRef.current = true;
                    setCommandInput(text);
                  }}
                  placeholder={
                    isIos
                      ? '输入命令，例如 node -e "console.log(1+1)"'
                      : '输入 Shell 命令，例如 python3 -V'
                  }
                  placeholderTextColor={theme.colors.textTertiary}
                  style={[
                    styles.input,
                    styles.monoInput,
                    {
                      color: theme.colors.text,
                      borderColor: theme.colors.cardBorder,
                      backgroundColor: theme.colors.codeBg,
                    },
                  ]}
                  testID="sandbox-command-input"
                  value={commandInput}
                />

                <View style={styles.cardActions}>
                  <Button
                    disabled={runningCmd || !commandInput.trim()}
                    onPress={() => void handleRunCommand()}
                    testID="sandbox-exec-button"
                    title={runningCmd ? '执行中…' : '执行'}
                  />
                  {runningCmd ? (
                    <Button
                      onPress={() => void handleCancelCommand()}
                      testID="sandbox-cancel-button"
                      title="停止"
                      variant="secondary"
                    />
                  ) : null}
                  <Button
                    onPress={() => setTerminalLog('')}
                    testID="sandbox-clear-button"
                    title="清屏"
                    variant="secondary"
                  />
                </View>
              </View>

              <GroupedSection title="设备与持久化环境（开发者详情）">
                <Row
                  icon={{ name: 'cpu', tone: 'blue' }}
                  title={isIos ? '设备架构' : '设备主 ABI'}
                  value={formatArchLabel(status.primaryAbi, status.isEmulatorAbi)}
                />
                {!isIos ? (
                  <Row
                    icon={{ name: 'bolt.fill', tone: 'green' }}
                    onPress={() => {
                      if (status.foregroundServiceRunning) {
                        void stopForegroundTask();
                      } else {
                        void startForegroundTask('JarvisAI 随身编程沙盒运行中');
                      }
                    }}
                    title="后台常驻执行服务"
                    value={status.foregroundServiceRunning ? '运行中（点击停止）' : '未启动（点击测试）'}
                  />
                ) : (
                  <Row
                    icon={{ name: 'cube', tone: 'blue' }}
                    title="运行模式"
                    value={status.pluginPackage}
                  />
                )}
                <Row
                  icon={{ name: 'chevron.left.forwardslash.chevron.right', tone: 'blue' }}
                  title="python3"
                  value={formatRuntimeValue(runtimes?.python3, pluginStatus?.pythonVersion)}
                />
                <Row
                  icon={{ name: 'cube', tone: 'green' }}
                  title="node"
                  value={formatRuntimeValue(runtimes?.node, pluginStatus?.nodeVersion)}
                />
                <Row
                  icon={{ name: 'arrow.triangle.branch', tone: 'orange' }}
                  title="git"
                  value={formatRuntimeValue(runtimes?.git, pluginStatus?.gitVersion)}
                />
              </GroupedSection>

              {error ? (
                <Text style={[styles.errorText, { color: theme.colors.danger }]}>{error}</Text>
              ) : null}

              <WorkspaceFileBrowser
                currentRelPath={currentRelPath}
                expandedDirs={expandedDirs}
                files={files}
                loading={loading}
                onChangeSortBy={(next) => setSortBy(next)}
                onChangeViewMode={(next) => {
                  setViewMode(next);
                  void loadFiles(currentRelPath);
                }}
                onCreateFile={async (name, content) => {
                  const targetPath = currentRelPath ? `${currentRelPath}/${name}` : name;
                  await saveFile(targetPath, content);
                }}
                onCreateFolder={async (name) => {
                  const targetPath = currentRelPath ? `${currentRelPath}/${name}` : name;
                  await createFolder(targetPath);
                }}
                onDeleteEntry={async (relPath) => {
                  await deleteEntry(relPath);
                }}
                onGoParent={handleGoParent}
                onNavigateDir={(relPath) => {
                  void loadFiles(relPath);
                }}
                onOpenFile={(relPath) => {
                  void openFile(relPath);
                }}
                onRefresh={handleRefresh}
                onRenameEntry={async (oldPath, newPath) => {
                  await renameEntry(oldPath, newPath);
                }}
                onShareFile={async (relPath) => {
                  await shareFile(relPath);
                }}
                onToggleDirExpanded={(relPath) => toggleDirExpanded(relPath)}
                sortBy={sortBy}
                viewMode={viewMode}
                workspaceName={activeWorkspaceName}
              />

              <SandboxSettingsSection
                foregroundServiceRunning={status.foregroundServiceRunning}
                keepAlive={keepAlive}
                onOpenBatteryWhitelist={async () => {
                  await openBatteryWhitelistGuide();
                }}
                onToggleForegroundService={async () => {
                  if (status.foregroundServiceRunning) {
                    await stopForegroundTask();
                  } else {
                    await startForegroundTask('JarvisAI 随身编程沙盒运行中');
                  }
                }}
              />
            </>
          ) : null}
        </>
      ) : null}

      {status && isSandboxSupported && isSafeMode && showFileBrowserInSafeMode ? (
        <WorkspaceFileBrowser
          currentRelPath={currentRelPath}
          expandedDirs={expandedDirs}
          files={files}
          loading={loading}
          onChangeSortBy={(next) => setSortBy(next)}
          onChangeViewMode={(next) => {
            setViewMode(next);
            void loadFiles(currentRelPath);
          }}
          onCreateFile={async (name, content) => {
            const targetPath = currentRelPath ? `${currentRelPath}/${name}` : name;
            await saveFile(targetPath, content);
          }}
          onCreateFolder={async (name) => {
            const targetPath = currentRelPath ? `${currentRelPath}/${name}` : name;
            await createFolder(targetPath);
          }}
          onDeleteEntry={async (relPath) => {
            await deleteEntry(relPath);
          }}
          onGoParent={handleGoParent}
          onNavigateDir={(relPath) => {
            void loadFiles(relPath);
          }}
          onOpenFile={(relPath) => {
            void openFile(relPath);
          }}
          onRefresh={handleRefresh}
          onRenameEntry={async (oldPath, newPath) => {
            await renameEntry(oldPath, newPath);
          }}
          onShareFile={async (relPath) => {
            await shareFile(relPath);
          }}
          onToggleDirExpanded={(relPath) => toggleDirExpanded(relPath)}
          sortBy={sortBy}
          viewMode={viewMode}
          workspaceName={activeWorkspaceName}
        />
      ) : null}

      <WorkspaceSwitcherModal
        activeWorkspaceId={activeWorkspaceId}
        loading={loading}
        onClose={() => setWorkspaceSwitcherOpen(false)}
        onCreateWorkspace={async (name) => {
          await createNewWorkspace(name);
        }}
        onDeleteWorkspace={async (id) => {
          await deleteExistingWorkspace(id);
        }}
        onRenameWorkspace={async (id, newName) => {
          await renameExistingWorkspace(id, newName);
        }}
        onSelectWorkspace={async (id) => {
          await switchActiveWorkspace(id);
          setWorkspaceSwitcherOpen(false);
        }}
        visible={workspaceSwitcherOpen}
        workspaces={workspaces}
      />

      <FilePreviewEditorModal
        content={selectedFileContent}
        filePath={selectedFilePath}
        loading={loading}
        onClose={clearSelectedFile}
        onLoadNextChunk={async () => {
          await loadNextFileChunk();
        }}
        onSave={async (relPath, nextContent) => {
          await saveFile(relPath, nextContent);
        }}
        onShare={async (relPath) => {
          await shareFile(relPath);
        }}
        readMeta={selectedFileReadMeta}
        visible={selectedFilePath !== null}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => setNewFileModalVisible(false)}
        transparent
        visible={newFileModalVisible}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              写入 /workspace 文件
            </Text>
            <TextInput
              onChangeText={setNewFileName}
              placeholder="例如 hello.py"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.codeBg,
                },
              ]}
              value={newFileName}
            />
            <TextInput
              multiline
              onChangeText={setNewFileContent}
              placeholder="文件内容"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                styles.multilineInput,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.codeBg,
                },
              ]}
              value={newFileContent}
            />
            <View style={styles.cardActions}>
              <Button onPress={() => void handleCreateSampleFile()} title="写入工作区" />
              <Button
                onPress={() => setNewFileModalVisible(false)}
                title="取消"
                variant="secondary"
              />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  cardDesc: {
    ...typography.footnote,
    lineHeight: 20,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  stepsBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    padding: spacing.md,
    gap: spacing.xs,
  },
  stepLine: {
    ...typography.subheadline,
    fontWeight: '500',
  },
  progressCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    padding: spacing.md,
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressCurrentLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  progressPercent: {
    ...typography.caption,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  progressStepsRow: {
    gap: 4,
  },
  progressStepItem: {
    ...typography.caption,
  },
  collapseRow: {
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
  collapseText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  readyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  readyDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  readySummaryText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  quickTestSection: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  quickTestLabel: {
    ...typography.caption,
  },
  quickTestFeedback: {
    ...typography.caption,
    marginTop: 2,
  },
  advancedToggleCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  advancedToggleTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  terminalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  readyPill: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  readyPillText: {
    fontFamily: TERMINAL_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  terminalVersions: {
    fontFamily: TERMINAL_FONT,
    fontSize: 11,
    flex: 1,
  },
  terminalBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    padding: spacing.md,
    minHeight: 140,
    maxHeight: 220,
  },
  terminalText: {
    fontFamily: TERMINAL_FONT,
    fontSize: 12,
    lineHeight: 17,
  },
  quickChipsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: 2,
  },
  quickChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  quickChipText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  monoChipText: {
    fontFamily: TERMINAL_FONT,
    fontSize: 12,
  },
  monoInput: {
    fontFamily: TERMINAL_FONT,
    fontSize: 13,
  },
  workspaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  workspaceTitleWrap: {
    flex: 1,
  },
  workspaceTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  workspacePath: {
    ...typography.caption,
  },
  workspaceBtns: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  smallBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  smallBtnText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  loadingWrap: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  loadingHint: {
    ...typography.footnote,
  },
  errorText: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
  emptyBox: {
    padding: spacing.lg,
  },
  emptyText: {
    ...typography.footnote,
    lineHeight: 19,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalSheet: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    padding: spacing.lg,
    gap: spacing.md,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  modalTitle: {
    ...typography.body,
    fontWeight: '600',
    flex: 1,
  },
  modalClose: {
    ...typography.subheadline,
  },
  codeScroll: {
    borderRadius: radii.small,
    padding: spacing.md,
    maxHeight: 320,
  },
  codeText: {
    fontFamily: TERMINAL_FONT,
    fontSize: 13,
    lineHeight: 18,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.subheadline,
  },
  multilineInput: {
    minHeight: 120,
    textAlignVertical: 'top',
  },
});
