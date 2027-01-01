import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import {
  SandboxTaskChecklistCard,
  formatElapsedTimer,
  truncatePreviewOutput,
} from '@/components/chat/SandboxTaskChecklistCard';
import { MessageBubble } from '@/components/chat/MessageBubble';
import type { ChatMessage } from '@/types/chat';
import type { ToolCallTrace } from '@/types/tools';

function makeTrace(overrides: Partial<ToolCallTrace> = {}): ToolCallTrace {
  return {
    id: 'call_1',
    name: 'run_command',
    label: '执行命令',
    argsSummary: 'npm test',
    status: 'running',
    startedAt: 1_000_000,
    durationMs: null,
    sources: [],
    errorMessage: null,
    ...overrides,
  };
}

describe('SandboxTaskChecklistCard', () => {
  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('defaults to collapsed capsule, expands checklist card on press, and collapses again', async () => {
    const traces: ToolCallTrace[] = [
      makeTrace({ id: 't1', name: 'read_file', label: '读取文件', argsSummary: 'src/index.ts', status: 'success', durationMs: 420 }),
      makeTrace({ id: 't2', name: 'run_command', label: '执行命令', argsSummary: 'npm test', status: 'pending', durationMs: null }),
    ];

    const view = await render(
      <SandboxTaskChecklistCard traces={traces} workspaceName="jarvis-app" />,
    );

    expect(view.getByTestId('sandbox-capsule-row')).toBeTruthy();
    expect(view.getByTestId('sandbox-capsule-toggle').props.accessibilityState).toEqual({
      expanded: false,
    });
    expect(view.queryByTestId('sandbox-checklist-card')).toBeNull();

    await fireEvent.press(view.getByTestId('sandbox-capsule-toggle'));
    expect(view.getByTestId('sandbox-capsule-toggle').props.accessibilityState).toEqual({
      expanded: true,
    });
    expect(view.getByTestId('sandbox-checklist-card')).toBeTruthy();
    expect(view.getByText('工作区 · jarvis-app')).toBeTruthy();
    expect(view.getByText('读取文件')).toBeTruthy();
    expect(view.getByText('src/index.ts')).toBeTruthy();
    expect(view.getByText('执行命令')).toBeTruthy();
    expect(view.getByText('npm test')).toBeTruthy();

    await fireEvent.press(view.getByTestId('sandbox-capsule-toggle'));
    expect(view.queryByTestId('sandbox-checklist-card')).toBeNull();
  });

  it('ticks live timer while running and freezes elapsed time once completed', async () => {
    jest.useFakeTimers();
    const startMs = new Date('2026-12-31T12:00:00.000Z').getTime();
    jest.setSystemTime(startMs);

    const runningTraces: ToolCallTrace[] = [
      makeTrace({ id: 't1', status: 'running', startedAt: startMs, durationMs: null }),
    ];

    const view = await render(<SandboxTaskChecklistCard traces={runningTraces} />);
    expect(view.getByTestId('sandbox-capsule-timer').props.children).toBe('00:00');

    await act(async () => {
      jest.advanceTimersByTime(14_000);
    });
    expect(view.getByTestId('sandbox-capsule-timer').props.children).toBe('00:14');

    const doneTraces: ToolCallTrace[] = [
      makeTrace({
        id: 't1',
        status: 'success',
        startedAt: startMs,
        durationMs: 14_000,
      }),
    ];
    await view.rerender(<SandboxTaskChecklistCard traces={doneTraces} />);
    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('已完成 · 1 步');
    expect(view.getByTestId('sandbox-capsule-timer').props.children).toBe('00:14');

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(view.getByTestId('sandbox-capsule-timer').props.children).toBe('00:14');
  });

  it('reflects step status transitions (pending -> running -> success / error) with error highlight', async () => {
    const startMs = 1_000_000;
    const step1Pending = makeTrace({
      id: 's1',
      name: 'list_files',
      label: '列出文件',
      argsSummary: 'src/',
      status: 'pending',
      startedAt: startMs,
      durationMs: null,
    });
    const step2Pending = makeTrace({
      id: 's2',
      name: 'apply_patch',
      label: '应用补丁',
      argsSummary: 'app.ts',
      status: 'pending',
      startedAt: startMs,
      durationMs: null,
    });

    const view = await render(
      <SandboxTaskChecklistCard
        defaultExpanded
        traces={[step1Pending, step2Pending]}
      />,
    );

    expect(view.getByTestId('sandbox-step-status-s1').props.accessibilityLabel).toBe('待执行');
    expect(view.getByTestId('sandbox-step-status-s2').props.accessibilityLabel).toBe('待执行');
    expect(view.getByTestId('sandbox-step-duration-s1').props.children).toBe('待执行');
    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('执行中 · 1/2 · 列出文件');

    await view.rerender(
      <SandboxTaskChecklistCard
        defaultExpanded
        traces={[
          { ...step1Pending, status: 'running', startedAt: startMs },
          step2Pending,
        ]}
      />,
    );
    expect(view.getByTestId('sandbox-step-status-s1').props.accessibilityLabel).toBe('进行中');
    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('执行中 · 1/2 · 列出文件');

    await view.rerender(
      <SandboxTaskChecklistCard
        defaultExpanded
        traces={[
          { ...step1Pending, status: 'success', durationMs: 320 },
          {
            ...step2Pending,
            status: 'error',
            durationMs: 1_500,
            errorMessage: '补丁上下文不匹配',
          },
        ]}
      />,
    );

    expect(view.getByTestId('sandbox-step-status-s1').props.accessibilityLabel).toBe('已完成');
    expect(view.getByTestId('sandbox-step-duration-s1').props.children).toBe('320ms');
    expect(view.getByTestId('sandbox-step-status-s2').props.accessibilityLabel).toBe('失败');
    expect(view.getByTestId('sandbox-step-duration-s2').props.children).toBe('1.5s');
    expect(view.getByTestId('sandbox-step-error-s2').props.children).toBe('补丁上下文不匹配');
    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('执行失败 · 2/2 步');
  });

  it('expands/collapses streaming output preview per step and truncates overly long output', async () => {
    const longOutput = `${'A'.repeat(500)}${'B'.repeat(8_100)}`;
    const truncated = truncatePreviewOutput(longOutput);
    expect(truncated.startsWith('… (前置输出已截断)\n')).toBe(true);
    expect(truncated.length).toBeLessThan(longOutput.length);
    expect(truncated.endsWith('B'.repeat(20))).toBe(true);

    const traces: ToolCallTrace[] = [
      makeTrace({
        id: 'cmd1',
        name: 'run_command',
        label: '执行命令',
        argsSummary: 'echo hi',
        status: 'running',
        outputPreview: longOutput,
      }),
    ];

    const view = await render(
      <SandboxTaskChecklistCard defaultExpanded traces={traces} />,
    );

    expect(view.queryByTestId('sandbox-step-output-cmd1')).toBeNull();

    await fireEvent.press(view.getByTestId('sandbox-step-cmd1'));
    expect(view.getByTestId('sandbox-step-output-cmd1')).toBeTruthy();
    const previewText = view.getByTestId('sandbox-step-output-text-cmd1').props.children as string;
    expect(previewText.startsWith('… (前置输出已截断)\n')).toBe(true);
    expect(previewText.endsWith('B'.repeat(20))).toBe(true);

    await fireEvent.press(view.getByTestId('sandbox-step-cmd1'));
    expect(view.queryByTestId('sandbox-step-output-cmd1')).toBeNull();
  });

  it('triggers onStop without toggling expansion when running and hides stop when finished', async () => {
    const onStop = jest.fn();
    const runningTraces: ToolCallTrace[] = [
      makeTrace({ id: 'r1', status: 'running' }),
    ];

    const view = await render(
      <SandboxTaskChecklistCard onStop={onStop} traces={runningTraces} />,
    );

    expect(view.getByTestId('sandbox-capsule-stop')).toBeTruthy();
    expect(view.queryByTestId('sandbox-checklist-card')).toBeNull();

    await fireEvent.press(view.getByTestId('sandbox-capsule-stop'));
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('sandbox-checklist-card')).toBeNull();

    await view.rerender(
      <SandboxTaskChecklistCard
        onStop={onStop}
        traces={[makeTrace({ id: 'r1', status: 'aborted', durationMs: 2_300, errorMessage: '已取消' })]}
      />,
    );
    expect(view.queryByTestId('sandbox-capsule-stop')).toBeNull();
    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('已停止 · 1/1 步');
  });

  it('formats elapsed timer including hours', () => {
    expect(formatElapsedTimer(0)).toBe('00:00');
    expect(formatElapsedTimer(14_900)).toBe('00:14');
    expect(formatElapsedTimer(3_665_000)).toBe('01:01:05');
  });
});

describe('MessageBubble sandbox checklist integration', () => {
  afterEach(() => {
    cleanup();
  });

  const message: ChatMessage = {
    id: 'msg_sb1',
    conversationId: 'conv_sb1',
    role: 'assistant',
    content: '已运行完成。',
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };

  it('renders SandboxTaskChecklistCard for sandbox tool traces and keeps message content visible', async () => {
    const view = await render(
      <MessageBubble
        message={message}
        onLongPress={() => undefined}
        sandboxWorkspaceName="demo"
        toolTraces={[
          makeTrace({ id: 'sb_call', name: 'run_command', status: 'success', durationMs: 800 }),
        ]}
      />,
    );

    expect(view.getByTestId('sandbox-task-checklist')).toBeTruthy();
    expect(view.queryByTestId('tool-trace-bar')).toBeNull();
    expect(view.getByText('已完成 · 1 步')).toBeTruthy();
    expect(view.getByText('已运行完成。')).toBeTruthy();
  });

  it('renders parallel 3-step workflow card, independent lane cards, lightweight pill, stop-all, and auto-collapse on completion', async () => {
    const onStop = jest.fn();
    const parallelTrace: ToolCallTrace = makeTrace({
      id: 'par_1',
      name: 'run_parallel_subagents',
      label: '并行子智能体',
      argsSummary: '并行 3 路子任务',
      status: 'running',
      subagents: [
        {
          id: 'sub_1_api',
          role: '接口检查',
          task: '扫描 API 路由',
          modelId: 'gemini-flash-2.5',
          status: 'success',
          startedAt: 1_000_000,
          durationMs: 900,
          outputSummary: '发现 4 个活跃端点',
          errorMessage: null,
        },
        {
          id: 'sub_2_sec',
          role: '安全审计',
          task: '核查鉴权中间件',
          modelId: 'gemini-flash-2.5',
          status: 'running',
          startedAt: 1_000_000,
          durationMs: null,
          outputSummary: null,
          errorMessage: null,
        },
        {
          id: 'sub_3_doc',
          role: '文档比对',
          task: '比对 README 说明',
          modelId: 'gemini-flash-2.5',
          status: 'pending',
          startedAt: 1_000_000,
          durationMs: null,
          outputSummary: null,
          errorMessage: null,
        },
      ],
    });

    const view = await render(
      <SandboxTaskChecklistCard onStop={onStop} traces={[parallelTrace]} />,
    );

    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('并行中 · 1/3');
    expect(view.getByTestId('sandbox-capsule-stop')).toBeTruthy();

    await fireEvent.press(view.getByTestId('sandbox-capsule-toggle'));

    // 1) 三步主流程卡
    expect(view.getByTestId('sandbox-parallel-workflow-card')).toBeTruthy();
    expect(view.getByText('主 Agent 拆解任务并分配独立工作区')).toBeTruthy();
    expect(view.getByText('并行调度 3 个轻量路由子 Agent（禁嵌套派生）')).toBeTruthy();
    expect(view.getByText('主 Agent 汇总 3 路结果并生成结论')).toBeTruthy();
    expect(view.getByTestId('sandbox-workflow-status-1').props.accessibilityLabel).toBe('已完成');
    expect(view.getByTestId('sandbox-workflow-status-2').props.accessibilityLabel).toBe('进行中');
    expect(view.getByTestId('sandbox-workflow-status-3').props.accessibilityLabel).toBe('待执行');

    // 2) 并行标题栏与「全部停止」按钮（展开态仅保留这一处停止按钮，不重复显示顶部停止）
    expect(view.queryByTestId('sandbox-capsule-stop')).toBeNull();
    expect(view.getByTestId('sandbox-parallel-header-title').props.children).toBe(
      '并行子智能体 · 1/3 路执行中',
    );
    expect(view.getByTestId('sandbox-parallel-stop-all')).toBeTruthy();

    // 3) 独立圆角子任务卡片行 + 「轻量路由」胶囊（主行不塞完整模型名）
    expect(view.getByTestId('sandbox-subagent-card-sub_1_api')).toBeTruthy();
    expect(view.getByTestId('sandbox-subagent-card-sub_2_sec')).toBeTruthy();
    expect(view.getByTestId('sandbox-subagent-card-sub_3_doc')).toBeTruthy();
    expect(view.getByTestId('sandbox-subagent-route-tag-sub_1_api')).toBeTruthy();
    expect(view.queryByTestId('sandbox-subagent-detail-sub_1_api')).toBeNull();
    expect(view.queryByTestId('sandbox-subagent-model-sub_1_api')).toBeNull();

    // 点击展开详情查看模型名与日志
    await fireEvent.press(view.getByTestId('sandbox-subagent-sub_1_api'));
    expect(view.getByTestId('sandbox-subagent-model-sub_1_api').props.children).toBe(
      '模型 · gemini-flash-2.5',
    );
    expect(view.getByTestId('sandbox-subagent-output-text-sub_1_api').props.children).toBe(
      '发现 4 个活跃端点',
    );

    // 头部「全部停止」按钮触发 onStop
    await fireEvent.press(view.getByTestId('sandbox-parallel-stop-all'));
    expect(onStop).toHaveBeenCalledTimes(1);

    // 全部完成后自动折叠单路详情、隐藏「全部停止」、三步主流程全部勾选完成
    const completedTrace: ToolCallTrace = {
      ...parallelTrace,
      status: 'success',
      durationMs: 4_100,
      subagents: parallelTrace.subagents!.map((item) => ({
        ...item,
        status: 'success',
        durationMs: 4_100,
        outputSummary: item.outputSummary ?? '已完成',
      })),
    };
    await view.rerender(
      <SandboxTaskChecklistCard onStop={onStop} traces={[completedTrace]} />,
    );

    expect(view.queryByTestId('sandbox-parallel-stop-all')).toBeNull();
    expect(view.queryByTestId('sandbox-subagent-detail-sub_1_api')).toBeNull();
    expect(view.getByTestId('sandbox-parallel-header-title').props.children).toBe(
      '并行子智能体 · 3/3 路已完成',
    );
    expect(view.getByTestId('sandbox-workflow-status-2').props.accessibilityLabel).toBe('已完成');
    expect(view.getByTestId('sandbox-workflow-status-3').props.accessibilityLabel).toBe('已完成');
  });

  it('freezes running/pending steps into 已停止 state and hides stop buttons when isTerminated is true', async () => {
    const onStop = jest.fn();
    const traceWithPending: ToolCallTrace = makeTrace({
      id: 'par_term',
      name: 'run_parallel_subagents',
      label: '并行子智能体',
      status: 'running',
      subagents: [
        {
          id: 't_ok',
          role: '检索',
          task: '查文档',
          modelId: 'gemini-2.5-flash',
          status: 'success',
          startedAt: 1_000_000,
          durationMs: 1_200,
          outputSummary: 'ok',
          errorMessage: null,
        },
        {
          id: 't_run',
          role: '分析',
          task: '写报告',
          modelId: 'gemini-2.5-flash',
          status: 'running',
          startedAt: 1_000_000,
          durationMs: null,
          outputSummary: null,
          errorMessage: null,
        },
      ],
    });

    const view = await render(
      <SandboxTaskChecklistCard
        defaultExpanded
        isTerminated
        onStop={onStop}
        traces={[traceWithPending]}
      />,
    );

    expect(view.getByTestId('sandbox-capsule-status').props.children).toBe('已停止 · 1/2 路');
    expect(view.getByTestId('sandbox-parallel-header-title').props.children).toBe(
      '并行子智能体 · 1/2 路已停止',
    );
    expect(view.getByTestId('sandbox-subagent-status-t_run').props.accessibilityLabel).toBe(
      '已停止',
    );
    expect(view.queryByTestId('sandbox-capsule-stop')).toBeNull();
    expect(view.queryByTestId('sandbox-parallel-stop-all')).toBeNull();
  });
});
