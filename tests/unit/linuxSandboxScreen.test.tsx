import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SandboxCodingBar } from '@/components/chat/SandboxCodingBar';
import {
  LinuxSandboxScreen,
  parseBootstrapProgress,
} from '@/features/sandbox/LinuxSandboxScreen';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import { useSandboxStore } from '@/stores/sandboxStore';

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    push: jest.fn(),
    navigate: jest.fn(),
  },
}));

jest.mock('@/services/sandbox/sandboxBridge', () => ({
  MINI_LINUX_PLUGIN_PACKAGE: 'cn.trumpcard.jarvis.minilinux',
  MINI_LINUX_RELEASES_URL: 'https://github.com/marcuslong0618/jarvis-minilinux-plugin/releases',
  MINI_LINUX_DIRECT_APK_URL: '',
  getMiniLinuxDownloadUrl: jest.fn(
    () => 'https://github.com/marcuslong0618/jarvis-minilinux-plugin/releases',
  ),
  getSandboxStatus: jest.fn(),
  getPluginStatus: jest.fn(),
  bootstrapRuntime: jest.fn(),
  execCommand: jest.fn(),
  cancelCommand: jest.fn(),
  subscribeSandboxEvents: jest.fn(() => () => undefined),
  listWorkspaceFiles: jest.fn(),
  readWorkspaceFile: jest.fn(),
  writeWorkspaceFile: jest.fn(),
  execInPlugin: jest.fn(),
  startAgentForegroundService: jest.fn(),
  stopAgentForegroundService: jest.fn(),
  subscribeAgentStopped: jest.fn(() => () => undefined),
}));

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('LinuxSandboxScreen & SandboxCodingBar', () => {
  beforeEach(() => {
    (sandboxBridge.getPluginStatus as jest.Mock).mockResolvedValue({
      installed: false,
      bound: false,
      rootfsReady: false,
      pythonVersion: null,
      nodeVersion: null,
      gitVersion: null,
    });
    useSandboxStore.setState({
      status: null,
      files: [],
      currentRelPath: '',
      selectedFilePath: null,
      selectedFileContent: null,
      loading: false,
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('renders built-in runtime missing card when native binaries are not ready', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: true,
      platform: 'android',
      primaryAbi: 'arm64-v8a',
      supportedAbis: ['arm64-v8a'],
      isEmulatorAbi: false,
      pluginPackage: 'builtin:proot-alpine-3.21',
      pluginInstalled: false,
      pluginVersion: null,
      workspacePath: '/data/user/0/com.jarvisai.app/files/jarvis-sandbox/workspace',
      envConfig: { schemaVersion: 1, runtimes: {} },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-plugin-install-card')).toBeTruthy();
      expect(screen.getByText('内置 Mini-Linux 运行时未就绪')).toBeTruthy();
      expect(screen.getByText('重新检测内置运行时')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('sandbox-recheck-button'));
    await waitFor(() => {
      expect(sandboxBridge.getSandboxStatus).toHaveBeenCalledTimes(2);
    });
  }, 15_000);

  it('renders clean unsupported notice on web without native sandbox', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: false,
      platform: 'web',
      primaryAbi: 'web',
      supportedAbis: [],
      isEmulatorAbi: false,
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      pluginInstalled: false,
      pluginVersion: null,
      workspacePath: '/workspace (仅 Android / iOS 原生工程可用)',
      envConfig: { schemaVersion: 1, runtimes: {} },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-non-android-card')).toBeTruthy();
      expect(screen.getByText('当前运行环境不支持本地沙盒')).toBeTruthy();
      expect(screen.queryByTestId('sandbox-plugin-install-card')).toBeNull();
    });
  }, 15_000);

  it('renders iOS native sandbox Phase 2 ready card with Python 3, JSC, and libgit2 runtimes', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: true,
      platform: 'ios',
      primaryAbi: 'arm64',
      supportedAbis: ['arm64'],
      isEmulatorAbi: true,
      pluginPackage: 'builtin:ios-sandbox-phase2',
      pluginInstalled: true,
      pluginBound: true,
      rootfsReady: true,
      pluginVersion: '3.2.0-ios-phase2',
      aidlVersion: 2,
      capabilities: [
        'workspaces',
        'file_ops',
        'streaming_v2',
        'process_group_cancel',
        'health_lkg',
        'builtin',
        'ios_jsc',
        'ios_python3',
        'ios_libgit2',
        'ios_system',
      ],
      activeWorkspaceId: 'default',
      workspacePath: '/var/mobile/Documents/jarvis_sandbox/workspaces/default',
      envConfig: {
        schemaVersion: 1,
        runtimes: {
          python3: { available: true, version: 'Python 3.12.12 (iOS Native)' },
          node: { available: true, version: 'JSC (iOS Native)' },
          git: { available: true, version: 'libgit2 1.9.7 (iOS Native)' },
        },
      },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.getPluginStatus as jest.Mock).mockResolvedValue({
      installed: true,
      bound: true,
      rootfsReady: true,
      pythonVersion: 'Python 3.12.12 (iOS Native)',
      nodeVersion: 'JSC (iOS Native)',
      gitVersion: 'libgit2 1.9.7 (iOS Native)',
      pluginVersion: '3.2.0-ios-phase2',
      aidlVersion: 2,
      capabilities: [
        'workspaces',
        'file_ops',
        'streaming_v2',
        'process_group_cancel',
        'health_lkg',
        'builtin',
        'ios_jsc',
        'ios_python3',
        'ios_libgit2',
        'ios_system',
      ],
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);
    (sandboxBridge.execCommand as jest.Mock).mockResolvedValue({
      status: 'ok',
      exitCode: 0,
      stdout: 'Python 3.12.12\n',
      stderr: '',
      pluginPackage: 'builtin:ios-sandbox-phase2',
      primaryAbi: 'arm64',
      cwd: 'default',
    });

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('iOS 原生沙盒')).toBeTruthy();
      expect(screen.getByTestId('sandbox-ready-card')).toBeTruthy();
      expect(screen.getByText('iOS 原生沙盒已就绪')).toBeTruthy();
      expect(
        screen.getByText('Node: JSC (iOS Native) · Python: Python 3.12.12 (iOS Native) · Git: libgit2 1.9.7 (iOS Native)'),
      ).toBeTruthy();
      expect(screen.getByTestId('sandbox-rebootstrap-button')).toBeTruthy();
      expect(screen.getByTestId('sandbox-screen-workspace-pill')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('sandbox-quick-test-py'));
    await waitFor(() => {
      expect(sandboxBridge.execCommand).toHaveBeenCalledWith('python3 -V', 'default');
      expect(screen.getByText('✓ 验证 Python 3：Python 3.12.12')).toBeTruthy();
    });
  }, 15_000);

  it('maps [1/3], [2/3], [3/3] bootstrap logs to friendly steps and keeps raw logs collapsed by default', async () => {
    expect(parseBootstrapProgress('', true)).toEqual({
      activeStep: 1,
      percent: 15,
      label: '准备基础环境',
    });
    expect(parseBootstrapProgress('[1/3] extracting rootfs...', true)).toEqual({
      activeStep: 1,
      percent: 33,
      label: '准备基础环境',
    });
    expect(parseBootstrapProgress('[1/3] done\n[2/3] mirror...', true)).toEqual({
      activeStep: 2,
      percent: 67,
      label: '连接加速源',
    });
    expect(parseBootstrapProgress('[2/3] ok\n[3/3] apk add python3...', true)).toEqual({
      activeStep: 3,
      percent: 100,
      label: '安装 Python / Node / Git',
    });

    const holder: {
      eventCallback: ((e: sandboxBridge.JarvisSandboxEvent) => void) | null;
      resolveBootstrap: ((v: sandboxBridge.BootstrapResult) => void) | null;
    } = {
      eventCallback: null,
      resolveBootstrap: null,
    };
    (sandboxBridge.subscribeSandboxEvents as jest.Mock).mockImplementation((cb) => {
      holder.eventCallback = cb;
      return () => undefined;
    });
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: true,
      platform: 'android',
      primaryAbi: 'arm64-v8a',
      supportedAbis: ['arm64-v8a'],
      isEmulatorAbi: false,
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      pluginInstalled: true,
      pluginBound: true,
      rootfsReady: false,
      pluginVersion: '0.1.0',
      workspacePath: '/data/user/0/com.jarvisai.app/files/jarvis-sandbox/workspace',
      envConfig: { schemaVersion: 1, runtimes: {} },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.getPluginStatus as jest.Mock).mockResolvedValue({
      installed: true,
      bound: true,
      rootfsReady: false,
      pythonVersion: null,
      nodeVersion: null,
      gitVersion: null,
      pluginVersion: '0.1.0',
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);
    (sandboxBridge.bootstrapRuntime as jest.Mock).mockImplementation(
      () =>
        new Promise<sandboxBridge.BootstrapResult>((resolve) => {
          holder.resolveBootstrap = resolve;
        }),
    );

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-bootstrap-card')).toBeTruthy();
      expect(
        screen.getByText('初始化内置 Mini-Linux 环境（Alpine + Python/Node/Git）'),
      ).toBeTruthy();
      expect(screen.queryByTestId('sandbox-bootstrap-logs-drawer')).toBeNull();
    });

    fireEvent.press(screen.getByTestId('sandbox-bootstrap-button'));
    await waitFor(() => {
      expect(screen.getByTestId('sandbox-bootstrap-progress')).toBeTruthy();
    });

    holder.eventCallback?.({
      type: 'stdout',
      requestId: 'req_boot',
      stream: 'stdout',
      chunk: '[2/3] configuring mirror\n',
    });
    await waitFor(() => {
      expect(screen.getByText('67%')).toBeTruthy();
      expect(screen.getByText('连接加速源')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('sandbox-toggle-logs-button'));
    await waitFor(() => {
      expect(screen.getByTestId('sandbox-bootstrap-logs-drawer')).toBeTruthy();
    });

    holder.resolveBootstrap?.({ ok: true, exitCode: 0, errorMessage: null });
    await waitFor(() => {
      expect(sandboxBridge.bootstrapRuntime).toHaveBeenCalledTimes(1);
    });
  }, 15_000);

  it('renders ready summary, collapses advanced terminal by default, and executes command when expanded', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: true,
      platform: 'android',
      primaryAbi: 'arm64-v8a',
      supportedAbis: ['arm64-v8a'],
      isEmulatorAbi: false,
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      pluginInstalled: true,
      pluginBound: true,
      rootfsReady: true,
      pluginVersion: '0.1.0',
      workspacePath: '/data/user/0/com.jarvisai.app/files/jarvis-sandbox/workspace',
      envConfig: { schemaVersion: 1, runtimes: {} },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.getPluginStatus as jest.Mock).mockResolvedValue({
      installed: true,
      bound: true,
      rootfsReady: true,
      pythonVersion: 'Python 3.12.9',
      nodeVersion: 'v22.14.0',
      gitVersion: 'git version 2.47.2',
      pluginVersion: '0.1.0',
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);
    (sandboxBridge.execCommand as jest.Mock).mockResolvedValue({
      status: 'ok',
      exitCode: 0,
      stdout: 'Python 3.12.9\n',
      stderr: '',
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      primaryAbi: 'arm64-v8a',
      cwd: 'default',
    });

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-ready-card')).toBeTruthy();
      expect(screen.getByText('本地编程环境已就绪')).toBeTruthy();
      expect(screen.getByText('Python 3.12 · Node 22 · Git 2.47')).toBeTruthy();
      expect(screen.getByTestId('sandbox-go-chat-button')).toBeTruthy();
      expect(screen.queryByTestId('sandbox-terminal-card')).toBeNull();
    });

    fireEvent.press(screen.getByTestId('sandbox-advanced-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('sandbox-terminal-card')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('sandbox-exec-button'));
    await waitFor(() => {
      expect(sandboxBridge.execCommand).toHaveBeenCalledWith(
        'python3 -V && node -v && git --version',
        'default',
      );
    });
  }, 15_000);

  it('renders SandboxCodingBar with L2/L3 approval actions and abort button', async () => {
    const onApprove = jest.fn();
    const onReject = jest.fn();
    const onAbort = jest.fn();
    const onToggle = jest.fn();
    const onOpenManager = jest.fn();

    await render(
      <SandboxCodingBar
        enabled
        isRunning
        onAbort={onAbort}
        onApprove={onApprove}
        onOpenManager={onOpenManager}
        onReject={onReject}
        onToggle={onToggle}
        pendingApproval={{
          requestId: 'req_1',
          stepId: 'step_1',
          toolName: 'linux_exec',
          toolLabel: '沙盒命令执行',
          riskLevel: 'L3',
          argsSummary: 'command=python3 demo.py',
          reason: '在移动端沙盒执行命令',
          createdAt: Date.now(),
        }}
      />,
    );

    expect(screen.getByTestId('sandbox-l23-approval-bar')).toBeTruthy();
    expect(screen.getByText('L3')).toBeTruthy();

    fireEvent.press(screen.getByTestId('sandbox-approval-approve'));
    expect(onApprove).toHaveBeenCalledWith('req_1');

    fireEvent.press(screen.getByTestId('sandbox-approval-reject'));
    expect(onReject).toHaveBeenCalledWith('req_1');

    fireEvent.press(screen.getByTestId('sandbox-approval-abort'));
    expect(onAbort).toHaveBeenCalledTimes(1);
  });
});
