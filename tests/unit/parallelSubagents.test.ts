import { describe, expect, it, jest } from '@jest/globals';
import {
  MAX_CONCURRENT_SUBAGENTS,
  MAX_PARALLEL_RESULT_CONTENT_CHARS,
  PARALLEL_SUBAGENTS_TOOL_NAME,
  PARALLEL_TOOL_TIMEOUT_MS,
  SUBAGENT_DEFAULT_TIMEOUT_MS,
  assertScopedSubagentWritePath,
  createParallelSubagentsTool,
  executeParallelSubagents,
  filterSubagentTools,
  normalizeSubagentTasks,
  resolveLightweightSubagentModel,
  type CandidateModelInfo,
} from '@/services/ai/parallelSubagents';
import { ToolExecutionError, type AgentTool, type SubagentTraceItem } from '@/types/tools';

function makeDummyTool(
  name: string,
  executeImpl?: AgentTool['execute'],
): AgentTool {
  return {
    name,
    description: `mock ${name}`,
    parameters: { type: 'object', properties: {} },
    execute:
      executeImpl ??
      (async (args) => ({
        content: JSON.stringify({ tool: name, args }),
      })),
  };
}

describe('parallelSubagents core', () => {
  it('enforces concurrency hard cap of 3 and returns truncation notice', () => {
    const rawTasks = [
      { role: '调研 A', task: 'task 1' },
      { role: '调研 B', task: 'task 2' },
      { role: '调研 C', task: 'task 3' },
      { role: '调研 D', task: 'task 4' },
      { role: '调研 E', task: 'task 5' },
    ];

    const normalized = normalizeSubagentTasks(rawTasks);
    expect(MAX_CONCURRENT_SUBAGENTS).toBe(3);
    expect(normalized.totalRequested).toBe(5);
    expect(normalized.tasks).toHaveLength(3);
    expect(normalized.truncatedCount).toBe(2);
    expect(normalized.notice).toContain('3');
    expect(normalized.notice).toContain('2');
  });

  it('strips run_parallel_subagents from child tools to prevent nested spawning', () => {
    const tools = [
      makeDummyTool(PARALLEL_SUBAGENTS_TOOL_NAME),
      makeDummyTool('spawn_subagent'),
      makeDummyTool('read_file'),
      makeDummyTool('search_files'),
      makeDummyTool('web_search'),
    ];

    const childTools = filterSubagentTools(tools, {
      taskId: 'sub_1_research',
      allowSandboxWrite: true,
    });
    const names = childTools.map((t) => t.name);

    expect(names).not.toContain(PARALLEL_SUBAGENTS_TOOL_NAME);
    expect(names).not.toContain('spawn_subagent');
    expect(names).toEqual(['read_file', 'search_files', 'web_search']);
  });

  it('routes lightweight model by keyword priority and falls back to primary model', () => {
    const primary = { modelId: 'gpt-6.2-sol', apiModelId: 'gpt-6.2-sol' };

    const withFlash: CandidateModelInfo[] = [
      { id: 'gpt-6.2-sol', apiModelId: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol', enabled: true },
      { id: 'claude-haiku-4', apiModelId: 'claude-haiku-4', displayName: 'Claude Haiku 4', enabled: true },
      { id: 'gemini-flash-2', apiModelId: 'gemini-flash-2', displayName: 'Gemini Flash 2', enabled: true },
    ];
    const routedFlash = resolveLightweightSubagentModel(withFlash, primary);
    expect(routedFlash.modelId).toBe('gemini-flash-2');
    expect(routedFlash.matchedLightweight).toBe(true);
    expect(routedFlash.reason).toBe('matched:flash');

    const withDisabledFlash: CandidateModelInfo[] = [
      { id: 'gemini-flash-2', apiModelId: 'gemini-flash-2', enabled: false },
      { id: 'gemini-hydrogen', apiModelId: 'gemini-hydrogen', enabled: true },
    ];
    const routedHydrogen = resolveLightweightSubagentModel(withDisabledFlash, primary);
    expect(routedHydrogen.modelId).toBe('gemini-hydrogen');
    expect(routedHydrogen.matchedLightweight).toBe(true);
    expect(routedHydrogen.reason).toBe('matched:hydrogen');

    const onlyHeavy: CandidateModelInfo[] = [
      { id: 'gpt-6.2-sol', apiModelId: 'gpt-6.2-sol', enabled: true },
      { id: 'claude-opus-4', apiModelId: 'claude-opus-4', enabled: true },
    ];
    const fallback = resolveLightweightSubagentModel(onlyHeavy, primary);
    expect(fallback.modelId).toBe(primary.modelId);
    expect(fallback.matchedLightweight).toBe(false);
    expect(fallback.reason).toBe('fallback:primary');

    // 速度优先级：gemini > gpt mini/nano > claude/haiku > deepseek flash 兜底
    const withDeepseekFirst: CandidateModelInfo[] = [
      { id: 'deepseek-v4.1-flash', apiModelId: 'deepseek-v4.1-flash', enabled: true },
      { id: 'claude-haiku-4', apiModelId: 'claude-haiku-4', enabled: true },
      { id: 'gpt-5-mini', apiModelId: 'gpt-5-mini', enabled: true },
      { id: 'gemini-2.5-flash', apiModelId: 'gemini-2.5-flash', enabled: true },
    ];
    expect(resolveLightweightSubagentModel(withDeepseekFirst, primary).modelId).toBe(
      'gemini-2.5-flash',
    );
    expect(
      resolveLightweightSubagentModel(withDeepseekFirst.slice(0, 3), primary).modelId,
    ).toBe('gpt-5-mini');
    expect(
      resolveLightweightSubagentModel(withDeepseekFirst.slice(0, 2), primary).modelId,
    ).toBe('claude-haiku-4');
    expect(
      resolveLightweightSubagentModel(withDeepseekFirst.slice(0, 1), primary).modelId,
    ).toBe('deepseek-v4.1-flash');
  });

  it('blocks destructive sandbox tools and confines scoped writes to .subagents/<taskId>/', async () => {
    const writeSpy = jest.fn<AgentTool['execute']>(async (args) => ({
      content: `wrote ${String(args.path)}`,
    }));
    const available = [
      makeDummyTool('read_file'),
      makeDummyTool('git_status'),
      makeDummyTool('git_push'),
      makeDummyTool('git_commit'),
      makeDummyTool('run_command'),
      makeDummyTool('run_local_sandbox'),
      makeDummyTool('create_workspace'),
      makeDummyTool('delete_workspace'),
      makeDummyTool('write_file', writeSpy),
    ];

    // 默认只读：不包含任何写工具或破坏性工具
    const readOnly = filterSubagentTools(available, { taskId: 'lane_a' });
    expect(readOnly.map((t) => t.name)).toEqual(['read_file', 'git_status']);

    // 开启隔离写：仍拦截 git_push / run_command / delete_workspace 等，且写路径强校验
    const scoped = filterSubagentTools(available, {
      taskId: 'lane_a',
      allowSandboxWrite: true,
    });
    expect(scoped.map((t) => t.name)).toEqual(['read_file', 'git_status', 'write_file']);

    const guardedWrite = scoped.find((t) => t.name === 'write_file')!;
    const ctx = { signal: new AbortController().signal, timeoutMs: 5_000 };

    await expect(guardedWrite.execute({ path: 'src/index.ts' }, ctx)).rejects.toThrow(
      ToolExecutionError,
    );
    await expect(
      guardedWrite.execute({ path: '.subagents/lane_a/../../secret.env' }, ctx),
    ).rejects.toThrow(ToolExecutionError);
    await expect(
      guardedWrite.execute({ path: '/etc/passwd' }, ctx),
    ).rejects.toThrow(ToolExecutionError);

    const okRes = await guardedWrite.execute(
      { path: './.subagents/lane_a/notes.md' },
      ctx,
    );
    expect(okRes.content).toBe('wrote .subagents/lane_a/notes.md');
    expect(writeSpy).toHaveBeenCalledWith(
      expect.objectContaining({ path: '.subagents/lane_a/notes.md' }),
      ctx,
    );
    expect(assertScopedSubagentWritePath('.subagents/lane_a/sub/out.json', 'lane_a')).toBe(
      '.subagents/lane_a/sub/out.json',
    );
  });

  it('isolates single-lane failures with Promise.allSettled and summarizes all lanes', async () => {
    const snapshots: Array<readonly SubagentTraceItem[]> = [];
    const summary = await executeParallelSubagents({
      rawTasks: [
        { role: '接口梳理', task: 'check api' },
        { role: '异常探测', task: 'boom' },
        { role: '文档总结', task: 'summarize docs' },
      ],
      candidateModels: [{ id: 'gpt-mini', apiModelId: 'gpt-mini', enabled: true }],
      primaryModel: { modelId: 'gpt-pro', apiModelId: 'gpt-pro' },
      availableTools: [makeDummyTool('read_file'), makeDummyTool(PARALLEL_SUBAGENTS_TOOL_NAME)],
      parentSignal: new AbortController().signal,
      onSubagentsUpdate: (snap) => {
        snapshots.push(snap);
      },
      runSubagent: async ({ task, tools, model }) => {
        expect(tools.map((t) => t.name)).toEqual(['read_file']);
        expect(model.modelId).toBe('gpt-mini');
        if (task.task === 'boom') {
          throw new Error('上游速率受限');
        }
        return `${task.role} 完成`;
      },
    });

    expect(summary.executedCount).toBe(3);
    expect(summary.succeeded).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.aborted).toBe(0);
    expect(summary.results[0]?.status).toBe('success');
    expect(summary.results[1]?.status).toBe('error');
    expect(summary.results[1]?.errorMessage).toBe('上游速率受限');
    expect(summary.results[2]?.status).toBe('success');
    expect(snapshots.length).toBeGreaterThanOrEqual(4);
  });

  it('aborts all active child AbortControllers immediately when parent stops', async () => {
    const parentController = new AbortController();
    const childSignals: AbortSignal[] = [];

    const tool = createParallelSubagentsTool({
      getCandidateModels: () => [{ id: 'gemini-lite', apiModelId: 'gemini-lite', enabled: true }],
      primaryModel: { modelId: 'main-model', apiModelId: 'main-model' },
      getAvailableTools: () => [makeDummyTool('read_file')],
      perTaskTimeoutMs: 10_000,
      runSubagent: async ({ signal }) => {
        childSignals.push(signal);
        return new Promise<string>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new ToolExecutionError('已停止', 'aborted')),
            { once: true },
          );
        });
      },
    });

    const runPromise = tool.execute(
      {
        tasks: [
          { role: 'A', task: 'long A' },
          { role: 'B', task: 'long B' },
          { role: 'C', task: 'long C' },
        ],
      },
      { signal: parentController.signal, timeoutMs: 30_000 },
    );

    // 等待三路子任务启动并挂接 abort 监听
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(childSignals).toHaveLength(3);
    expect(childSignals.every((s) => !s.aborted)).toBe(true);

    parentController.abort();
    const result = await runPromise;

    expect(childSignals.every((s) => s.aborted)).toBe(true);
    const payload = JSON.parse(result.content) as {
      succeeded: number;
      failed: number;
      aborted: number;
      results: Array<{ status: string }>;
    };
    expect(payload.aborted).toBe(3);
    expect(payload.succeeded).toBe(0);
    expect(payload.failed).toBe(0);
    expect(result.summary).toBe('已停止 · 0/3 路');
    expect(result.subagents?.every((s) => s.status === 'aborted')).toBe(true);
  });

  it('uses 90s subagent timeout, strips L2/L3 approval tools, and caps tool payload size', async () => {
    expect(SUBAGENT_DEFAULT_TIMEOUT_MS).toBe(90_000);
    expect(PARALLEL_TOOL_TIMEOUT_MS).toBe(120_000);

    const l3Tool = {
      ...makeDummyTool('custom_dangerous_tool'),
      riskLevel: 'L3',
    } as AgentTool & { riskLevel: string };
    const filtered = filterSubagentTools(
      [
        makeDummyTool('read_file'),
        makeDummyTool('linux_exec'),
        makeDummyTool('linux_file_ops'),
        makeDummyTool('remote_agent_dispatch'),
        l3Tool,
      ],
      { taskId: 'lane_safe', allowSandboxWrite: false },
    );
    expect(filtered.map((t) => t.name)).toEqual(['read_file']);

    const tool = createParallelSubagentsTool({
      getCandidateModels: () => [{ id: 'gemini-flash', apiModelId: 'gemini-flash', enabled: true }],
      primaryModel: { modelId: 'gpt-6.2-sol', apiModelId: 'gpt-6.2-sol' },
      getAvailableTools: () => [makeDummyTool('read_file')],
      runSubagent: async ({ task }) => `${task.role}:${'X'.repeat(1500)}`,
    });
    const res = await tool.execute(
      {
        tasks: [
          { role: 'R1', task: 'T1' },
          { role: 'R2', task: 'T2' },
          { role: 'R3', task: 'T3' },
        ],
      },
      { signal: new AbortController().signal, timeoutMs: PARALLEL_TOOL_TIMEOUT_MS },
    );
    expect(res.content.length).toBeLessThanOrEqual(MAX_PARALLEL_RESULT_CONTENT_CHARS);
  });
});
