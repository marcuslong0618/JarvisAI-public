import { NativeModules, Platform } from 'react-native';
import {
  cancelCommand,
  execCommand,
  execCommandStream,
  execInPlugin,
  getPluginStatus,
  getSandboxStatus,
  listWorkspaceFiles,
  listWorkspaces,
  MINI_LINUX_PLUGIN_PACKAGE,
  readWorkspaceFile,
  writeWorkspaceFile,
} from '@/services/sandbox/sandboxBridge';
import {
  executeLinuxExec,
  executeLinuxFileOps,
} from '@/services/sandbox/sandboxTools';
import { requiresUserApproval, TOOL_RISK_LEVELS } from '@/services/jai/toolRegistry';
import { useSandboxStore } from '@/stores/sandboxStore';
import { ToolExecutionError } from '@/types/tools';

describe('sandboxBridge & sandboxTools', () => {
  const originalOs = Platform.OS;
  const originalJarvisSandbox = NativeModules.JarvisSandbox;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    NativeModules.JarvisSandbox = originalJarvisSandbox;
    useSandboxStore.setState({ codingModeEnabled: false });
    jest.restoreAllMocks();
  });

  it('enforces L2/L3 risk levels for linux_file_ops and linux_exec', () => {
    expect(TOOL_RISK_LEVELS.linux_file_ops).toBe('L2');
    expect(TOOL_RISK_LEVELS.linux_exec).toBe('L3');
    expect(requiresUserApproval('L2')).toBe(true);
    expect(requiresUserApproval('L3')).toBe(true);
  });

  it('returns unsupported status safely when running on web or when native module is absent on iOS', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const webStatus = await getSandboxStatus();
    expect(webStatus.supported).toBe(false);
    expect(webStatus.pluginPackage).toBe(MINI_LINUX_PLUGIN_PACKAGE);

    const webExecRes = await execInPlugin('python3 --version');
    expect(webExecRes.status).toBe('unsupported_platform');

    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    NativeModules.JarvisSandbox = undefined;
    const missingStatus = await getSandboxStatus();
    expect(missingStatus.supported).toBe(false);
    expect(missingStatus.platform).toBe('ios');
  });

  it('delegates to NativeModules.JarvisSandbox on iOS Phase 1 with JSC runtime and workspaces', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    const mockIosNative = {
      getSandboxStatus: jest.fn().mockResolvedValue({
        primaryAbi: 'arm64',
        supportedAbis: ['arm64'],
        isEmulatorAbi: true,
        pluginPackage: 'builtin:ios-sandbox-phase1',
        pluginInstalled: true,
        pluginBound: true,
        rootfsReady: true,
        pluginVersion: '3.2.0-ios-phase1',
        aidlVersion: 2,
        capabilities: [
          'workspaces',
          'file_ops',
          'streaming_v2',
          'process_group_cancel',
          'health_lkg',
          'builtin',
          'ios_jsc',
        ],
        activeWorkspaceId: 'default',
        workspacePath: '/var/mobile/Documents/jarvis_sandbox/workspaces/default',
        envConfig: {
          schemaVersion: 1,
          runtimes: {
            python3: { available: false, version: 'pending-phase2' },
            node: { available: true, version: 'JSC (iOS Native)' },
            git: { available: false, version: 'pending-phase2' },
          },
        },
        foregroundServiceRunning: false,
      }),
      getPluginStatus: jest.fn().mockResolvedValue({
        installed: true,
        bound: true,
        rootfsReady: true,
        nativeBinariesReady: true,
        abi: 'arm64',
        aidlVersion: 2,
        capabilities: ['workspaces', 'file_ops', 'streaming_v2', 'process_group_cancel', 'health_lkg', 'builtin', 'ios_jsc'],
        activeWorkspaceId: 'default',
        pythonVersion: 'pending-phase2',
        nodeVersion: 'JSC (iOS Native)',
        gitVersion: 'pending-phase2',
        pluginVersion: '3.2.0-ios-phase1',
      }),
      execCommand: jest.fn().mockResolvedValue({
        status: 'ok',
        exitCode: 0,
        stdout: '2\n',
        stderr: '',
        pluginPackage: 'builtin:ios-sandbox-phase1',
        primaryAbi: 'arm64',
        cwd: 'default',
      }),
      execCommandV2: jest.fn().mockResolvedValue({
        status: 'ok',
        exitCode: 0,
        stdout: 'hello\n',
        stderr: '',
        pluginPackage: 'builtin:ios-sandbox-phase1',
        primaryAbi: 'arm64',
        cwd: 'default',
        requestId: 'req-ios-1',
        workspaceName: 'default',
        durationMs: 12,
        timedOut: false,
        cancelled: false,
      }),
      cancelCommand: jest.fn().mockResolvedValue(true),
      manageWorkspaces: jest.fn().mockResolvedValue(
        JSON.stringify({
          ok: true,
          activeWorkspaceId: 'default',
          workspaces: [
            {
              id: 'default',
              name: 'default',
              createdAt: 1000,
              updatedAt: 1000,
              sizeBytes: 0,
              fileCount: 0,
              isActive: true,
            },
          ],
        }),
      ),
      listWorkspaceFiles: jest.fn().mockResolvedValue([
        { name: 'index.js', path: 'index.js', isDirectory: false, size: 22, modifiedAt: 1000 },
      ]),
      readWorkspaceFile: jest.fn().mockResolvedValue('console.log(1 + 1);'),
      writeWorkspaceFile: jest.fn().mockResolvedValue({ ok: true, path: 'index.js', bytes: 19 }),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };
    NativeModules.JarvisSandbox = mockIosNative;

    const status = await getSandboxStatus();
    expect(status.supported).toBe(true);
    expect(status.platform).toBe('ios');
    expect(status.primaryAbi).toBe('arm64');
    expect(status.pluginPackage).toBe('builtin:ios-sandbox-phase1');
    expect(status.pluginInstalled).toBe(true);
    expect(status.rootfsReady).toBe(true);
    expect(status.envConfig.runtimes?.node?.version).toBe('JSC (iOS Native)');
    expect(status.envConfig.runtimes?.python3?.version).toBe('pending-phase2');

    const pStatus = await getPluginStatus();
    expect(pStatus.nodeVersion).toBe('JSC (iOS Native)');
    expect(pStatus.pythonVersion).toBe('pending-phase2');

    const ws = await listWorkspaces();
    expect(ws.ok).toBe(true);
    expect(ws.workspaces[0]?.id).toBe('default');

    expect(await listWorkspaceFiles('')).toHaveLength(1);
    expect(await readWorkspaceFile('index.js')).toBe('console.log(1 + 1);');
    expect(await writeWorkspaceFile('index.js', 'console.log(1 + 1);')).toEqual({
      ok: true,
      path: 'index.js',
      bytes: 19,
    });

    const execRes = await execCommand('node -e "console.log(1+1)"', 'default');
    expect(execRes.status).toBe('ok');
    expect(execRes.stdout).toBe('2\n');

    const v2Res = await execCommandStream({
      requestId: 'req-ios-1',
      command: 'echo hello',
      workspaceId: 'default',
    });
    expect(v2Res.status).toBe('ok');
    expect(v2Res.stdout).toBe('hello\n');
    expect(await cancelCommand()).toBe(true);
  });

  it('delegates to NativeModules.JarvisSandbox on Android and handles plugin_not_installed', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const mockNative = {
      getSandboxStatus: jest.fn().mockResolvedValue({
        primaryAbi: 'x86_64',
        supportedAbis: ['x86_64', 'x86'],
        isEmulatorAbi: true,
        pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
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
      }),
      listWorkspaceFiles: jest.fn().mockResolvedValue([
        { name: 'hello.py', path: 'hello.py', isDirectory: false, size: 12, modifiedAt: 1000 },
      ]),
      readWorkspaceFile: jest.fn().mockResolvedValue('print("hi")'),
      writeWorkspaceFile: jest.fn().mockResolvedValue({ ok: true, path: 'hello.py', bytes: 11 }),
      execInPlugin: jest.fn().mockResolvedValue({
        status: 'plugin_not_installed',
        exitCode: -1,
        stdout: '',
        stderr: 'not installed',
        pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
        primaryAbi: 'x86_64',
        cwd: '/data/user/0/com.jarvisai.app/files/jarvis-sandbox/workspace',
      }),
      startAgentForegroundService: jest.fn().mockResolvedValue(true),
      stopAgentForegroundService: jest.fn().mockResolvedValue(true),
    };
    NativeModules.JarvisSandbox = mockNative;

    const status = await getSandboxStatus();
    expect(status.supported).toBe(true);
    expect(status.primaryAbi).toBe('x86_64');
    expect(status.isEmulatorAbi).toBe(true);
    expect(status.pluginInstalled).toBe(false);

    const files = await listWorkspaceFiles('');
    expect(files).toHaveLength(1);
    expect(await readWorkspaceFile('hello.py')).toBe('print("hi")');
    expect(await writeWorkspaceFile('hello.py', 'print("hi")')).toEqual({
      ok: true,
      path: 'hello.py',
      bytes: 11,
    });

    useSandboxStore.setState({ codingModeEnabled: false });
    await expect(
      executeLinuxFileOps(
        { action: 'read', path: 'hello.py' },
        { signal: new AbortController().signal, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(ToolExecutionError);

    useSandboxStore.setState({ codingModeEnabled: true });
    const execResult = await executeLinuxExec(
      { command: 'python3 hello.py' },
      { signal: new AbortController().signal, timeoutMs: 5000 },
    );
    expect(execResult.summary).toBe('Mini-Linux 插件未安装');
    expect(mockNative.startAgentForegroundService).toHaveBeenCalledTimes(1);
    expect(mockNative.stopAgentForegroundService).toHaveBeenCalledTimes(1);
  });
});
