import { NativeModules, Platform } from 'react-native';
import {
  execInPlugin,
  getSandboxStatus,
  listWorkspaceFiles,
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

  it('returns unsupported status safely when not running on Android native build', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    const status = await getSandboxStatus();
    expect(status.supported).toBe(false);
    expect(status.pluginPackage).toBe(MINI_LINUX_PLUGIN_PACKAGE);

    const execRes = await execInPlugin('python3 --version');
    expect(execRes.status).toBe('unsupported_platform');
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
