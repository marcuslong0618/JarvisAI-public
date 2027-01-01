import { applySandboxPatch, type PatchFileIO } from '@/services/sandbox/patchApplier';
import {
  createCodexSandboxTools,
  SANDBOX_CODEX_TOOL_NAMES,
} from '@/services/sandbox/sandboxTools';
import { createDefaultJaiToolRegistry, TOOL_RISK_LEVELS } from '@/services/jai/toolRegistry';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import { useSandboxStore } from '@/stores/sandboxStore';
import { ToolExecutionError } from '@/types/tools';

describe('Codex-aligned 14 sandbox tools & patchApplier', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    useSandboxStore.setState({
      codingModeEnabled: false,
      activeWorkspaceId: 'default',
      activeWorkspaceName: 'default',
      health: null,
    });
  });

  it('exposes all 14 Codex-aligned tools and registers them in JaiToolRegistry with enforced risk levels', () => {
    const tools = createCodexSandboxTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual([...SANDBOX_CODEX_TOOL_NAMES]);
    expect(names).toHaveLength(14);
    expect(names).toEqual([
      'list_workspaces',
      'create_workspace',
      'switch_workspace',
      'list_files',
      'read_file',
      'search_files',
      'write_file',
      'apply_patch',
      'run_command',
      'cancel_command',
      'git_status',
      'git_diff',
      'git_commit',
      'git_push',
    ]);

    const jai = createDefaultJaiToolRegistry();
    for (const name of SANDBOX_CODEX_TOOL_NAMES) {
      expect(jai.has(name)).toBe(true);
      expect(TOOL_RISK_LEVELS[name]).toBeDefined();
    }
    expect(TOOL_RISK_LEVELS.list_files).toBe('L0');
    expect(TOOL_RISK_LEVELS.write_file).toBe('L2');
    expect(TOOL_RISK_LEVELS.apply_patch).toBe('L2');
    expect(TOOL_RISK_LEVELS.run_command).toBe('L3');
    expect(TOOL_RISK_LEVELS.git_push).toBe('L3');
    expect(TOOL_RISK_LEVELS.cancel_command).toBe('L0');
  });

  it('applies Codex V4A patches and standard unified diffs atomically, blocking traversal', async () => {
    const fs = new Map<string, string>([
      ['src/demo.py', 'def greet():\n    return "old"\n'],
    ]);
    const io: PatchFileIO = {
      readFile: async (p) => {
        const v = fs.get(p);
        if (v === undefined) throw new Error(`missing ${p}`);
        return v;
      },
      writeFile: async (p, content) => {
        fs.set(p, content);
      },
      deleteFile: async (p) => {
        fs.delete(p);
      },
    };

    const v4a = [
      '*** Begin Patch',
      '*** Update File: src/demo.py',
      '@@',
      ' def greet():',
      '-    return "old"',
      '+    return "new"',
      '*** Add File: src/extra.txt',
      '+hello',
      '*** End Patch',
    ].join('\n');

    const res = await applySandboxPatch({ patch: v4a }, io);
    expect(res.modifiedFiles).toEqual(['src/demo.py']);
    expect(res.addedFiles).toEqual(['src/extra.txt']);
    expect(fs.get('src/demo.py')).toBe('def greet():\n    return "new"\n');
    expect(fs.get('src/extra.txt')).toBe('hello');

    // Unified diff on single file
    const unified = [
      '--- a/src/demo.py',
      '+++ b/src/demo.py',
      '@@ -1,2 +1,2 @@',
      ' def greet():',
      '-    return "new"',
      '+    return "v3"',
    ].join('\n');
    const res2 = await applySandboxPatch({ patch: unified }, io);
    expect(res2.modifiedFiles).toEqual(['src/demo.py']);
    expect(fs.get('src/demo.py')).toBe('def greet():\n    return "v3"\n');

    // Path traversal blocked
    const evil = [
      '*** Begin Patch',
      '*** Add File: ../escape.txt',
      '+evil',
      '*** End Patch',
    ].join('\n');
    await expect(applySandboxPatch({ patch: evil }, io)).rejects.toThrow(ToolExecutionError);
  });

  it('streams run_command output chunks, blocks execution in SAFE_MODE, and routes cancel_command', async () => {
    const tools = createCodexSandboxTools();
    const runTool = tools.find((t) => t.name === 'run_command')!;
    const cancelTool = tools.find((t) => t.name === 'cancel_command')!;

    // SAFE_MODE blocks execution
    useSandboxStore.setState({
      health: {
        schemaVersion: 1,
        runtimeState: 'SAFE_MODE',
        consecutiveCrashes: 2,
        currentBootStartedAt: 1000,
        stabilityWindowMs: 120_000,
        isCurrentBootStable: false,
        lastKnownGood: null,
        lastFailureReason: 'crash',
        lastFailureAt: 2000,
      },
    });
    await expect(
      runTool.execute(
        { command: 'python3 -V' },
        { signal: new AbortController().signal, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(/安全模式|Safe Mode/i);

    // Normal mode streams chunks via onOutputUpdate
    useSandboxStore.setState({ health: null });
    jest.spyOn(sandboxBridge, 'startAgentForegroundService').mockResolvedValue(true);
    jest.spyOn(sandboxBridge, 'stopAgentForegroundService').mockResolvedValue(true);
    jest.spyOn(sandboxBridge, 'execCommandStream').mockImplementation(async (opts, onChunk) => {
      onChunk?.({ requestId: opts.requestId ?? 'r1', stream: 'stdout', chunk: 'line1\n' });
      onChunk?.({ requestId: opts.requestId ?? 'r1', stream: 'stdout', chunk: 'line2\n' });
      return {
        status: 'ok',
        exitCode: 0,
        stdout: 'line1\nline2\n',
        stderr: '',
        pluginPackage: sandboxBridge.MINI_LINUX_PLUGIN_PACKAGE,
        primaryAbi: 'arm64-v8a',
        cwd: 'default',
        durationMs: 42,
      };
    });

    const liveUpdates: string[] = [];
    const runRes = await runTool.execute(
      { command: 'echo hi' },
      {
        signal: new AbortController().signal,
        timeoutMs: 5000,
        onOutputUpdate: (p) => liveUpdates.push(p),
      },
    );
    expect(liveUpdates.length).toBeGreaterThanOrEqual(2);
    expect(liveUpdates[liveUpdates.length - 1]).toContain('line2');
    expect(runRes.content).toContain('"exitCode": 0');

    const cancelSpy = jest.spyOn(sandboxBridge, 'cancelCommandById').mockResolvedValue(true);
    const cancelRes = await cancelTool.execute(
      { request_id: 'cmd-123' },
      { signal: new AbortController().signal, timeoutMs: 5000 },
    );
    expect(cancelSpy).toHaveBeenCalledWith('cmd-123');
    expect(cancelRes.content).toContain('"cancelled": true');
  });

  it('blocks git_push ref flag injection', async () => {
    const tools = createCodexSandboxTools();
    const pushTool = tools.find((t) => t.name === 'git_push')!;
    await expect(
      pushTool.execute(
        { remote: '--upload-pack=evil' },
        { signal: new AbortController().signal, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(ToolExecutionError);
  });
});
