import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SandboxCodingBar } from '@/components/chat/SandboxCodingBar';
import { LinuxSandboxScreen } from '@/features/sandbox/LinuxSandboxScreen';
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
  getSandboxStatus: jest.fn(),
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

  it('renders ABI, plugin install guide card, env.json runtimes and workspace files', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: true,
      platform: 'android',
      primaryAbi: 'arm64-v8a',
      supportedAbis: ['arm64-v8a'],
      isEmulatorAbi: false,
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      pluginInstalled: false,
      pluginVersion: null,
      workspacePath: '/data/user/0/com.jarvisai.app/files/jarvis-sandbox/workspace',
      envConfig: {
        schemaVersion: 1,
        runtimes: {
          python3: { available: false, version: null },
          node: { available: false, version: null },
          git: { available: false, version: null },
        },
      },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([
      {
        name: 'demo.py',
        path: 'demo.py',
        isDirectory: false,
        size: 42,
        modifiedAt: 1000,
      },
    ]);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('arm64-v8a（真机）')).toBeTruthy();
      expect(screen.getByTestId('sandbox-plugin-install-card')).toBeTruthy();
      expect(screen.getByText('python3')).toBeTruthy();
      expect(screen.getByText('node')).toBeTruthy();
      expect(screen.getByText('git')).toBeTruthy();
      expect(screen.getByText('demo.py')).toBeTruthy();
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

  it('renders clean iOS unsupported notice without Android APK install card', async () => {
    (sandboxBridge.getSandboxStatus as jest.Mock).mockResolvedValue({
      supported: false,
      platform: 'ios',
      primaryAbi: 'ios',
      supportedAbis: [],
      isEmulatorAbi: false,
      pluginPackage: 'cn.trumpcard.jarvis.minilinux',
      pluginInstalled: false,
      pluginVersion: null,
      workspacePath: '/workspace (仅 Android 原生工程可用)',
      envConfig: {
        schemaVersion: 1,
        runtimes: {
          python3: { available: false, version: null },
          node: { available: false, version: null },
          git: { available: false, version: null },
        },
      },
      foregroundServiceRunning: false,
    });
    (sandboxBridge.listWorkspaceFiles as jest.Mock).mockResolvedValue([]);

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(
      () => {
        expect(screen.getByText('当前平台')).toBeTruthy();
        expect(screen.getByText('iOS（仅 Android 支持本地沙盒）')).toBeTruthy();
        expect(screen.getByTestId('sandbox-non-android-card')).toBeTruthy();
        expect(screen.queryByTestId('sandbox-plugin-install-card')).toBeNull();
      },
      { timeout: 5000 },
    );
  }, 15_000);
});
