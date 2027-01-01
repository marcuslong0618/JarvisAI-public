import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ToolCallTraceBar } from '@/components/chat/ToolCallTraceBar';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import {
  createRunLocalSandboxTool,
  isDangerousSandboxCommand,
  resolveLocalSandboxTools,
  SANDBOX_OUTPUT_MAX_CHARS,
  validateRelativeWorkspaceName,
} from '@/services/sandbox/sandboxTools';
import { ToolExecutionError, type ToolCallTrace } from '@/types/tools';

describe('run_local_sandbox tool & chat bubble card', () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    jest.restoreAllMocks();
  });

  it('registers run_local_sandbox on Android and iOS when rootfsReady === true, and skips web', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const spyStatus = jest.spyOn(sandboxBridge, 'getPluginStatus').mockResolvedValue({
      installed: true,
      bound: true,
      rootfsReady: true,
      pythonVersion: 'Python 3.12.9',
      nodeVersion: 'v22.14.0',
      gitVersion: 'git version 2.47.2',
    });

    expect(await resolveLocalSandboxTools()).toEqual([]);
    expect(spyStatus).not.toHaveBeenCalled();

    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    spyStatus.mockResolvedValueOnce({
      installed: true,
      bound: true,
      rootfsReady: true,
      pythonVersion: 'pending-phase2',
      nodeVersion: 'JSC (iOS Native)',
      gitVersion: 'pending-phase2',
    });
    const iosTools = await resolveLocalSandboxTools();
    expect(iosTools).toHaveLength(1);
    expect(iosTools[0]?.name).toBe('run_local_sandbox');
    expect(iosTools[0]?.description).toContain('JavaScriptCore');

    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    spyStatus.mockResolvedValueOnce({
      installed: true,
      bound: true,
      rootfsReady: false,
      pythonVersion: null,
      nodeVersion: null,
      gitVersion: null,
    });
    expect(await resolveLocalSandboxTools()).toEqual([]);

    spyStatus.mockResolvedValueOnce({
      installed: true,
      bound: true,
      rootfsReady: true,
      pythonVersion: 'Python 3.12.9',
      nodeVersion: 'v22.14.0',
      gitVersion: 'git version 2.47.2',
    });
    const tools = await resolveLocalSandboxTools();
    expect(tools).toHaveLength(1);
    expect(tools[0]?.name).toBe('run_local_sandbox');
    expect(tools[0]?.parameters.required).toEqual(['command']);
  });

  it('validates workspace relative path and blocks high-risk destructive commands', async () => {
    expect(validateRelativeWorkspaceName(undefined)).toBe('default');
    expect(validateRelativeWorkspaceName('my-proj')).toBe('my-proj');
    expect(() => validateRelativeWorkspaceName('/etc')).toThrow(ToolExecutionError);
    expect(() => validateRelativeWorkspaceName('../escape')).toThrow(ToolExecutionError);
    expect(() => validateRelativeWorkspaceName('a/../b')).toThrow(ToolExecutionError);

    expect(isDangerousSandboxCommand('rm -rf /')).toBe(true);
    expect(isDangerousSandboxCommand('mkfs.ext4 /dev/sda1')).toBe(true);
    expect(isDangerousSandboxCommand('python3 -c "print(1+1)"')).toBe(false);

    const tool = createRunLocalSandboxTool();
    const execSpy = jest.spyOn(sandboxBridge, 'execCommand');

    await expect(
      tool.execute(
        { command: 'rm -rf /' },
        { signal: new AbortController().signal, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(ToolExecutionError);
    expect(execSpy).not.toHaveBeenCalled();

    await expect(
      tool.execute(
        { command: 'ls', workspace: '../../secret' },
        { signal: new AbortController().signal, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(ToolExecutionError);
    expect(execSpy).not.toHaveBeenCalled();
  });

  it('executes command, truncates output, and calls cancelCommand on abort', async () => {
    const longOutput = 'a'.repeat(SANDBOX_OUTPUT_MAX_CHARS + 500);
    jest.spyOn(sandboxBridge, 'execCommand').mockResolvedValueOnce({
      status: 'ok',
      exitCode: 0,
      stdout: longOutput,
      stderr: '',
      pluginPackage: sandboxBridge.MINI_LINUX_PLUGIN_PACKAGE,
      primaryAbi: 'arm64-v8a',
      cwd: 'demo',
    });

    const tool = createRunLocalSandboxTool();
    const res = await tool.execute(
      { command: 'python3 gen.py', workspace: 'demo', summary: '运行计算脚本' },
      { signal: new AbortController().signal, timeoutMs: 5000 },
    );
    expect(res.summary).toBe('本地执行完成');
    expect(res.content).toContain('[已截断 500 字符]');
    expect(res.outputPreview).toBeTruthy();

    const cancelSpy = jest.spyOn(sandboxBridge, 'cancelCommand').mockResolvedValue(true);
    jest.spyOn(sandboxBridge, 'execCommand').mockImplementationOnce(
      () => new Promise(() => undefined),
    );
    const controller = new AbortController();
    const pending = tool.execute(
      { command: 'sleep 30' },
      { signal: controller.signal, timeoutMs: 5000 },
    );
    controller.abort();
    await expect(pending).rejects.toThrow(ToolExecutionError);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('renders collapsible local sandbox capsule in ToolCallTraceBar', async () => {
    const runningTrace: ToolCallTrace = {
      id: 'call_1',
      name: 'run_local_sandbox',
      label: '本地沙盒',
      argsSummary: '运行 Python 斐波那契测试',
      status: 'running',
      startedAt: 1000,
      durationMs: null,
      sources: [],
      errorMessage: null,
    };

    const { rerender } = await render(<ToolCallTraceBar traces={[runningTrace]} />);
    expect(screen.getByText('正在本地运行：运行 Python 斐波那契测试')).toBeTruthy();

    const doneTrace: ToolCallTrace = {
      ...runningTrace,
      status: 'success',
      durationMs: 1200,
      summary: '本地执行完成',
      outputPreview: '55',
    };
    await rerender(<ToolCallTraceBar traces={[doneTrace]} />);

    expect(screen.getByText('本地执行完成')).toBeTruthy();
    expect(screen.getByText('1.2s')).toBeTruthy();
    expect(screen.queryByTestId('tool-trace-output-call_1')).toBeNull();

    await fireEvent.press(screen.getByTestId('tool-trace-call_1'));
    expect(screen.getByTestId('tool-trace-output-call_1')).toBeTruthy();
    expect(screen.getByText('55')).toBeTruthy();
  });
});
