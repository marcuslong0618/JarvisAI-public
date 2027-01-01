import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SandboxCodingBar } from '@/components/chat/SandboxCodingBar';
import { FilePreviewEditorModal } from '@/features/sandbox/FilePreviewEditorModal';
import { LinuxSandboxScreen } from '@/features/sandbox/LinuxSandboxScreen';
import { WorkspaceFileBrowser } from '@/features/sandbox/WorkspaceFileBrowser';
import { WorkspaceSwitcherModal } from '@/features/sandbox/WorkspaceSwitcherModal';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import { LARGE_FILE_READONLY_BYTES } from '@/services/sandbox/sandboxTypes';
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
  listWorkspaceFilesV2: jest.fn(),
  readWorkspaceFile: jest.fn(),
  readWorkspaceFileChunk: jest.fn(),
  writeWorkspaceFile: jest.fn(),
  writeWorkspaceFileV2: jest.fn(),
  listWorkspaces: jest.fn(),
  getRuntimeHealth: jest.fn(),
  recoverRuntime: jest.fn(),
  getKeepAliveStatus: jest.fn(),
  openBatteryOptimizationSettings: jest.fn(),
  execInPlugin: jest.fn(),
  startAgentForegroundService: jest.fn(),
  stopAgentForegroundService: jest.fn(),
  subscribeAgentStopped: jest.fn(() => () => undefined),
}));

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe('Phase 2 monochrome sandbox UI components', () => {
  afterEach(async () => {
    await cleanup();
    jest.clearAllMocks();
  });

  it('renders WorkspaceSwitcherModal and triggers workspace switch & creation', async () => {
    const onSelect = jest.fn();
    const onCreate = jest.fn();
    await render(
      <WorkspaceSwitcherModal
        activeWorkspaceId="default"
        onClose={jest.fn()}
        onCreateWorkspace={onCreate}
        onDeleteWorkspace={jest.fn()}
        onRenameWorkspace={jest.fn()}
        onSelectWorkspace={onSelect}
        visible
        workspaces={[
          { id: 'default', name: 'default', createdAt: 1000, updatedAt: 1000, sizeBytes: 1024, fileCount: 3, isActive: true },
          { id: 'ws-2', name: '量化脚本', createdAt: 2000, updatedAt: 2000, sizeBytes: 2048, fileCount: 5, isActive: false },
        ]}
      />,
    );

    await fireEvent.press(screen.getByTestId('workspace-select-ws-2'));
    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith('ws-2');
    });

    await fireEvent.changeText(screen.getByTestId('workspace-create-input'), '新项目');
    await fireEvent.press(screen.getByTestId('workspace-create-submit'));
    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith('新项目');
    });
  });

  it('renders WorkspaceFileBrowser in tree mode and toggles directory expansion & sorting', async () => {
    const onToggleDir = jest.fn();
    const onSortChange = jest.fn();
    const onOpenFile = jest.fn();

    await render(
      <WorkspaceFileBrowser
        currentRelPath=""
        expandedDirs={{ src: true }}
        files={[
          {
            name: 'src',
            path: 'src',
            isDirectory: true,
            size: 0,
            modifiedAt: 2000,
            children: [
              { name: 'app.py', path: 'src/app.py', isDirectory: false, size: 512, modifiedAt: 3000, extension: 'py' },
            ],
          },
        ]}
        onChangeSortBy={onSortChange}
        onChangeViewMode={jest.fn()}
        onCreateFile={jest.fn()}
        onCreateFolder={jest.fn()}
        onDeleteEntry={jest.fn()}
        onGoParent={jest.fn()}
        onNavigateDir={jest.fn()}
        onOpenFile={onOpenFile}
        onRefresh={jest.fn()}
        onRenameEntry={jest.fn()}
        onShareFile={jest.fn()}
        onToggleDirExpanded={onToggleDir}
        sortBy="name"
        viewMode="tree"
        workspaceName="default"
      />,
    );

    expect(screen.getByTestId('workspace-file-browser')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('file-entry-src'));
    expect(onToggleDir).toHaveBeenCalledWith('src');

    await fireEvent.press(screen.getByTestId('file-entry-src/app.py'));
    expect(onOpenFile).toHaveBeenCalledWith('src/app.py');

    await fireEvent.press(screen.getByTestId('file-browser-sort-time'));
    expect(onSortChange).toHaveBeenCalledWith('modifiedAt');
  });

  it('locks large files into chunked read-only mode in FilePreviewEditorModal', async () => {
    const onLoadNext = jest.fn();
    await render(
      <FilePreviewEditorModal
        content="chunk-1-content"
        filePath="uploads/huge.log"
        onClose={jest.fn()}
        onLoadNextChunk={onLoadNext}
        onSave={jest.fn()}
        onShare={jest.fn()}
        readMeta={{
          ok: true,
          path: 'uploads/huge.log',
          content: 'chunk-1-content',
          totalBytes: LARGE_FILE_READONLY_BYTES + 10_000,
          totalLines: 5000,
          offsetBytes: 0,
          readBytes: 65_536,
          truncated: true,
          readOnlyLargeFile: true,
        }}
        visible
      />,
    );

    expect(screen.getByTestId('file-preview-large-readonly-banner')).toBeTruthy();
    expect(screen.queryByTestId('file-editor-toggle-edit')).toBeNull();
    await fireEvent.press(screen.getByTestId('file-preview-load-next-chunk'));
    expect(onLoadNext).toHaveBeenCalledTimes(1);
  });

  it('renders legacy v0.1.0 upgrade banner and Safe Mode recovery card on LinuxSandboxScreen', async () => {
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
      aidlVersion: 1,
      capabilities: [],
      workspacePath: '/workspace',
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
      aidlVersion: 1,
      capabilities: [],
    });
    (sandboxBridge.listWorkspaceFilesV2 as jest.Mock).mockResolvedValue([]);
    (sandboxBridge.listWorkspaces as jest.Mock).mockResolvedValue({
      ok: true,
      activeWorkspaceId: 'default',
      workspaces: [{ id: 'default', name: 'default', createdAt: 1000, updatedAt: 1000, sizeBytes: 0, fileCount: 0, isActive: true }],
    });
    (sandboxBridge.getRuntimeHealth as jest.Mock).mockResolvedValue({
      schemaVersion: 1,
      runtimeState: 'SAFE_MODE',
      consecutiveCrashes: 2,
      currentBootStartedAt: 1000,
      stabilityWindowMs: 120_000,
      isCurrentBootStable: false,
      lastKnownGood: null,
      lastFailureReason: 'proot exited unexpectedly',
      lastFailureAt: 2000,
    });
    (sandboxBridge.getKeepAliveStatus as jest.Mock).mockResolvedValue({
      foregroundServiceRunning: false,
      ignoringBatteryOptimizations: false,
      supported: true,
    });

    useSandboxStore.setState({ status: null, health: null, files: [] });

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <LinuxSandboxScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-legacy-plugin-banner')).toBeTruthy();
      expect(screen.getByTestId('sandbox-safe-mode-card')).toBeTruthy();
      expect(screen.getByTestId('sandbox-safe-mode-retry-btn')).toBeTruthy();
      expect(screen.getByTestId('sandbox-safe-mode-rebuild-btn')).toBeTruthy();
    });
  }, 15_000);

  it('shows active workspace pill in SandboxCodingBar when coding mode is enabled', async () => {
    const onOpenSwitcher = jest.fn();
    await render(
      <SandboxCodingBar
        enabled
        healthState="SAFE_MODE"
        isRunning={false}
        onAbort={jest.fn()}
        onApprove={jest.fn()}
        onOpenManager={jest.fn()}
        onOpenWorkspaceSwitcher={onOpenSwitcher}
        onReject={jest.fn()}
        onToggle={jest.fn()}
        pendingApproval={null}
        workspaceName="量化策略"
      />,
    );

    expect(screen.getByTestId('sandbox-bar-safe-mode-pill')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sandbox-active-workspace-pill'));
    expect(onOpenSwitcher).toHaveBeenCalledTimes(1);
  });
});
