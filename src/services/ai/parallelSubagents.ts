import {
  ToolExecutionError,
  type AgentTool,
  type SubagentTraceItem,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';

/**
 * 3.2 Phase 2：移动端多智能体并行（Parallel Subagents）核心调度器。
 *
 * 安全与稳定性边界：
 * - 单轮并发硬上限 MAX_CONCURRENT_SUBAGENTS = 3；超出部分截断并显式告知主 Agent。
 * - 严禁嵌套派生：子 Agent 工具白名单彻底剔除 run_parallel_subagents（及任何含 subagent 的工具）。
 * - 沙盒隔离：子 Agent 默认仅允许只读查询类工具；显式 allowSandboxWrite 时仅放行写入
 *   .subagents/<taskId>/ 临时子目录，禁止 git_push、删除工作区、执行命令等破坏性操作。
 * - 轻量模型路由：优先匹配 flash / mini / haiku / hydrogen / lite / nano / fast，
 *   无匹配时平滑回退到当前会话主模型。
 * - 独立 AbortController + 一键全停：每路独立 AbortController 并统一联动父回合信号，
 *   finally 中确保清理定时器与事件监听，无悬空 Promise 或内存泄漏。
 */

export const PARALLEL_SUBAGENTS_TOOL_NAME = 'run_parallel_subagents';
export const MAX_CONCURRENT_SUBAGENTS = 3;
export const SUBAGENT_DEFAULT_TIMEOUT_MS = 90_000;
export const PARALLEL_TOOL_TIMEOUT_MS = 120_000;
export const MAX_SUBAGENT_SUMMARY_CHARS = 600;
export const MAX_PARALLEL_RESULT_CONTENT_CHARS = 2_400;

export const LIGHTWEIGHT_MODEL_KEYWORDS = [
  'flash',
  'mini',
  'haiku',
  'hydrogen',
  'lite',
  'nano',
  'fast',
] as const;

export const SUBAGENT_READONLY_TOOL_NAMES: ReadonlySet<string> = new Set([
  'web_search',
  'web_fetch',
  'pc_bridge_status',
  'list_workspaces',
  'list_files',
  'read_file',
  'search_files',
  'git_status',
  'git_diff',
]);

export const SUBAGENT_SCOPED_WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'write_file',
  'apply_patch',
]);

export const SUBAGENT_FORBIDDEN_TOOL_NAMES: ReadonlySet<string> = new Set([
  PARALLEL_SUBAGENTS_TOOL_NAME,
  'git_push',
  'git_commit',
  'create_workspace',
  'switch_workspace',
  'delete_workspace',
  'run_command',
  'run_local_sandbox',
  'cancel_command',
  'linux_exec',
  'linux_file_ops',
  'remote_agent_dispatch',
  'cleanup_execute',
  'download_file',
  'install_software',
]);

export interface CandidateModelInfo {
  id: string;
  apiModelId: string;
  displayName?: string;
  enabled?: boolean;
}

export interface PrimaryModelRef {
  modelId: string;
  apiModelId: string;
}

export interface ResolvedSubagentModel {
  modelId: string;
  apiModelId: string;
  matchedLightweight: boolean;
  reason: string;
}

export interface SubagentTaskInput {
  id: string;
  role: string;
  task: string;
  allowSandboxWrite: boolean;
}

export interface NormalizedSubagentTasks {
  tasks: readonly SubagentTaskInput[];
  totalRequested: number;
  truncatedCount: number;
  notice: string | null;
}

export interface SubagentLaneResult {
  id: string;
  role: string;
  task: string;
  modelId: string;
  status: 'success' | 'error' | 'timeout' | 'aborted';
  durationMs: number;
  outputSummary: string | null;
  errorMessage: string | null;
}

export interface ParallelSubagentsExecutionSummary {
  totalRequested: number;
  executedCount: number;
  truncatedCount: number;
  notice: string | null;
  succeeded: number;
  failed: number;
  aborted: number;
  results: readonly SubagentLaneResult[];
  subagents: readonly SubagentTraceItem[];
}

export type SubagentRunnerFn = (params: {
  task: SubagentTaskInput;
  model: ResolvedSubagentModel;
  tools: readonly AgentTool[];
  signal: AbortSignal;
}) => Promise<string>;

function sanitizeTaskSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return slug.length > 0 ? slug : 'task';
}

function clampSummaryText(text: string, maxChars = MAX_SUBAGENT_SUMMARY_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

/**
 * 规范化任务列表并强制实施 MAX_CONCURRENT_SUBAGENTS = 3 硬上限。
 */
export function normalizeSubagentTasks(rawTasks: unknown): NormalizedSubagentTasks {
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
    throw new ToolExecutionError(
      'tasks 必须为非空数组。',
      'invalid_arguments',
    );
  }

  const parsed: SubagentTaskInput[] = [];
  for (let i = 0; i < rawTasks.length; i += 1) {
    const item = rawTasks[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new ToolExecutionError(
        `tasks[${i}] 必须为对象。`,
        'invalid_arguments',
      );
    }
    const rec = item as Record<string, unknown>;
    const taskText = typeof rec.task === 'string' ? rec.task.trim() : '';
    if (taskText.length === 0) {
      throw new ToolExecutionError(
        `tasks[${i}].task 不能为空。`,
        'invalid_arguments',
      );
    }
    const roleText =
      typeof rec.role === 'string' && rec.role.trim().length > 0
        ? rec.role.trim().slice(0, 40)
        : `子智能体 ${i + 1}`;
    const rawId =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : roleText;
    const safeId = `sub_${i + 1}_${sanitizeTaskSlug(rawId)}`;
    parsed.push({
      id: safeId,
      role: roleText,
      task: taskText,
      allowSandboxWrite: rec.allowSandboxWrite === true,
    });
  }

  const totalRequested = parsed.length;
  const tasks = parsed.slice(0, MAX_CONCURRENT_SUBAGENTS);
  const truncatedCount = Math.max(0, totalRequested - tasks.length);
  const notice =
    truncatedCount > 0
      ? `已达到单轮并行上限（最多 ${MAX_CONCURRENT_SUBAGENTS} 路），已截断超出部分的 ${truncatedCount} 个任务。`
      : null;

  return {
    tasks,
    totalRequested,
    truncatedCount,
    notice,
  };
}

/**
 * 轻量模型速度与稳定性优先级：
 * 0: gemini（flash / hydrogen / lite 等，上游响应最快）
 * 1: gpt（mini / nano 等）
 * 2: claude / haiku
 * 3: 其他轻量模型
 * 4: deepseek（实测单轮 25s+，仅作最后兜底）
 */
function lightweightProviderRank(haystack: string): number {
  const lowered = haystack.toLowerCase();
  if (lowered.includes('gemini')) {
    return 0;
  }
  if (lowered.includes('gpt')) {
    return 1;
  }
  if (lowered.includes('claude') || lowered.includes('haiku')) {
    return 2;
  }
  if (lowered.includes('deepseek')) {
    return 4;
  }
  return 3;
}

/**
 * 默认省钱轻量模型路由：
 * 优先按速度阶梯排序匹配启用中的轻量/快速模型（gemini > gpt > claude/haiku > 其他 > deepseek）；
 * 同阶梯内按 LIGHTWEIGHT_MODEL_KEYWORDS 顺序优先；无匹配时平滑回退到当前会话主模型。
 */
export function resolveLightweightSubagentModel(
  candidates: readonly CandidateModelInfo[],
  primaryModel: PrimaryModelRef,
): ResolvedSubagentModel {
  const activeCandidates = candidates.filter((c) => c.enabled !== false);
  const matchedEntries: Array<{
    candidate: CandidateModelInfo;
    keyword: string;
    keywordIndex: number;
    providerRank: number;
    originalIndex: number;
  }> = [];

  for (let i = 0; i < activeCandidates.length; i += 1) {
    const candidate = activeCandidates[i]!;
    const haystack = [
      candidate.id,
      candidate.apiModelId,
      candidate.displayName ?? '',
    ].join(' ');

    for (let kwIdx = 0; kwIdx < LIGHTWEIGHT_MODEL_KEYWORDS.length; kwIdx += 1) {
      const keyword = LIGHTWEIGHT_MODEL_KEYWORDS[kwIdx]!;
      const pattern = new RegExp(`(?:^|[^a-z0-9])${keyword}(?:$|[^a-z0-9])`, 'i');
      if (pattern.test(haystack)) {
        matchedEntries.push({
          candidate,
          keyword,
          keywordIndex: kwIdx,
          providerRank: lightweightProviderRank(haystack),
          originalIndex: i,
        });
        break;
      }
    }
  }

  if (matchedEntries.length > 0) {
    matchedEntries.sort((a, b) => {
      if (a.providerRank !== b.providerRank) {
        return a.providerRank - b.providerRank;
      }
      if (a.keywordIndex !== b.keywordIndex) {
        return a.keywordIndex - b.keywordIndex;
      }
      return a.originalIndex - b.originalIndex;
    });
    const best = matchedEntries[0]!;
    return {
      modelId: best.candidate.id,
      apiModelId: best.candidate.apiModelId,
      matchedLightweight: true,
      reason: `matched:${best.keyword}`,
    };
  }

  return {
    modelId: primaryModel.modelId,
    apiModelId: primaryModel.apiModelId,
    matchedLightweight: false,
    reason: 'fallback:primary',
  };
}

/**
 * 规范化并校验子 Agent 沙盒写入路径，严格限定在 `.subagents/<safeTaskId>/` 临时目录内。
 */
export function assertScopedSubagentWritePath(
  rawPath: unknown,
  taskId: string,
): string {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    throw new ToolExecutionError(
      '子智能体写操作必须指定有效的相对路径 path。',
      'invalid_arguments',
    );
  }
  const safeTaskId = sanitizeTaskSlug(taskId);
  const normalized = rawPath.trim().replace(/\\/g, '/');
  if (normalized.includes('\0')) {
    throw new ToolExecutionError(
      '路径包含非法空字节，已拒绝写入。',
      'invalid_arguments',
    );
  }
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new ToolExecutionError(
      '子智能体禁止使用绝对路径写入。',
      'invalid_arguments',
    );
  }

  const stripped = normalized.replace(/^(\.\/)+/, '');
  const segments = stripped.split('/').filter((s) => s.length > 0 && s !== '.');
  if (segments.some((s) => s === '..')) {
    throw new ToolExecutionError(
      '子智能体路径禁止包含 .. 越狱跳转。',
      'invalid_arguments',
    );
  }
  const canonical = segments.join('/');
  const requiredPrefix = `.subagents/${safeTaskId}/`;
  if (!canonical.startsWith(requiredPrefix) || canonical.length <= requiredPrefix.length) {
    throw new ToolExecutionError(
      `子智能体写操作仅允许限定在 ${requiredPrefix} 目录内，已拦截：${rawPath}`,
      'invalid_arguments',
    );
  }
  return canonical;
}

function isForbiddenSubagentTool(tool: AgentTool): boolean {
  const lowered = tool.name.toLowerCase();
  if (SUBAGENT_FORBIDDEN_TOOL_NAMES.has(tool.name)) {
    return true;
  }
  if (lowered === PARALLEL_SUBAGENTS_TOOL_NAME || lowered.includes('subagent')) {
    return true;
  }
  // L2/L3 高风险工具在 JAI 中需挂起等待人工审批，子智能体严禁调用以免死等。
  const risk = (tool as { riskLevel?: string }).riskLevel;
  if (
    (risk === 'L2' || risk === 'L3') &&
    !SUBAGENT_SCOPED_WRITE_TOOL_NAMES.has(tool.name)
  ) {
    return true;
  }
  return false;
}

/**
 * 构建子 Agent 工具白名单：
 * 1. 无条件剔除 run_parallel_subagents 与破坏性/执行类/L2-L3 需审批工具；
 * 2. 默认仅保留只读查询工具；
 * 3. 若 allowSandboxWrite === true，仅放行被路径围栏包裹的 write_file / apply_patch。
 */
export function filterSubagentTools(
  availableTools: readonly AgentTool[],
  options: { taskId: string; allowSandboxWrite?: boolean },
): AgentTool[] {
  const allowWrite = options.allowSandboxWrite === true;
  const safeTaskId = sanitizeTaskSlug(options.taskId);
  const filtered: AgentTool[] = [];

  for (const tool of availableTools) {
    if (isForbiddenSubagentTool(tool)) {
      continue;
    }
    if (SUBAGENT_READONLY_TOOL_NAMES.has(tool.name)) {
      filtered.push(tool);
      continue;
    }
    if (allowWrite && SUBAGENT_SCOPED_WRITE_TOOL_NAMES.has(tool.name)) {
      const guardedTool: AgentTool = {
        ...tool,
        execute: async (args, context) => {
          const safePath = assertScopedSubagentWritePath(args.path, safeTaskId);
          return tool.execute({ ...args, path: safePath }, context);
        },
      };
      filtered.push(guardedTool);
    }
  }

  return filtered;
}

/**
 * 并发调度最多 3 个子 Agent：
 * - 每路独立 AbortController，统一联动父 AbortSignal；
 * - Promise.allSettled 并发汇总，单路失败不影响其余路；
 * - 实时回调 onSubagentsUpdate 驱动 UI 胶囊与清单卡刷新。
 */
export async function executeParallelSubagents(params: {
  rawTasks: unknown;
  candidateModels: readonly CandidateModelInfo[];
  primaryModel: PrimaryModelRef;
  availableTools: readonly AgentTool[];
  runSubagent: SubagentRunnerFn;
  parentSignal: AbortSignal;
  perTaskTimeoutMs?: number;
  onSubagentsUpdate?: (subagents: readonly SubagentTraceItem[]) => void;
}): Promise<ParallelSubagentsExecutionSummary> {
  const normalized = normalizeSubagentTasks(params.rawTasks);
  const resolvedModel = resolveLightweightSubagentModel(
    params.candidateModels,
    params.primaryModel,
  );
  const perTaskTimeoutMs = params.perTaskTimeoutMs ?? SUBAGENT_DEFAULT_TIMEOUT_MS;

  const queuedAt = Date.now();
  const state: SubagentTraceItem[] = normalized.tasks.map((task) => ({
    id: task.id,
    role: task.role,
    task: task.task,
    modelId: resolvedModel.modelId,
    status: 'pending',
    startedAt: queuedAt,
    durationMs: null,
    outputSummary: null,
    errorMessage: null,
  }));

  const emitSnapshot = () => {
    params.onSubagentsUpdate?.(state.map((item) => ({ ...item })));
  };

  const childControllers: AbortController[] = normalized.tasks.map(
    () => new AbortController(),
  );
  const abortAllChildren = () => {
    for (const controller of childControllers) {
      if (!controller.signal.aborted) {
        controller.abort();
      }
    }
  };

  if (params.parentSignal.aborted) {
    abortAllChildren();
  } else {
    params.parentSignal.addEventListener('abort', abortAllChildren);
  }

  emitSnapshot();

  const lanePromises = normalized.tasks.map(async (task, index): Promise<SubagentLaneResult> => {
    const controller = childControllers[index]!;
    const startedAt = Date.now();

    if (params.parentSignal.aborted || controller.signal.aborted) {
      const durationMs = 0;
      state[index] = {
        ...state[index]!,
        status: 'aborted',
        startedAt,
        durationMs,
        errorMessage: '已停止',
      };
      emitSnapshot();
      return {
        id: task.id,
        role: task.role,
        task: task.task,
        modelId: resolvedModel.modelId,
        status: 'aborted',
        durationMs,
        outputSummary: null,
        errorMessage: '已停止',
      };
    }

    state[index] = {
      ...state[index]!,
      status: 'running',
      startedAt,
    };
    emitSnapshot();

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, perTaskTimeoutMs);

    const childTools = filterSubagentTools(params.availableTools, {
      taskId: task.id,
      allowSandboxWrite: task.allowSandboxWrite,
    });

    try {
      const rawOutput = await new Promise<string>((resolve, reject) => {
        const onAbort = () => {
          reject(new ToolExecutionError(timedOut ? '执行超时' : '已停止', timedOut ? 'timeout' : 'aborted'));
        };
        if (controller.signal.aborted) {
          onAbort();
          return;
        }
        controller.signal.addEventListener('abort', onAbort, { once: true });

        Promise.resolve(
          params.runSubagent({
            task,
            model: resolvedModel,
            tools: childTools,
            signal: controller.signal,
          }),
        )
          .then(
            (val) => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve(val);
            },
            (err) => {
              controller.signal.removeEventListener('abort', onAbort);
              reject(err);
            },
          );
      });

      const durationMs = Date.now() - startedAt;
      const summaryText = clampSummaryText(rawOutput || '（无输出内容）');
      state[index] = {
        ...state[index]!,
        status: 'success',
        durationMs,
        outputSummary: summaryText,
        errorMessage: null,
      };
      emitSnapshot();
      return {
        id: task.id,
        role: task.role,
        task: task.task,
        modelId: resolvedModel.modelId,
        status: 'success',
        durationMs,
        outputSummary: summaryText,
        errorMessage: null,
      };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const isTimeout =
        timedOut || (error instanceof ToolExecutionError && error.code === 'timeout');
      const isAborted =
        !isTimeout &&
        (params.parentSignal.aborted ||
          controller.signal.aborted ||
          (error instanceof ToolExecutionError && error.code === 'aborted'));
      const status: SubagentLaneResult['status'] = isTimeout
        ? 'timeout'
        : isAborted
          ? 'aborted'
          : 'error';
      const errorMessage = isTimeout
        ? `子任务超时（${perTaskTimeoutMs}ms）`
        : isAborted
          ? '已停止'
          : error instanceof Error && error.message.trim().length > 0
            ? error.message.trim().slice(0, 200)
            : '子任务执行失败';

      state[index] = {
        ...state[index]!,
        status,
        durationMs,
        errorMessage,
      };
      emitSnapshot();
      return {
        id: task.id,
        role: task.role,
        task: task.task,
        modelId: resolvedModel.modelId,
        status,
        durationMs,
        outputSummary: null,
        errorMessage,
      };
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) {
        controller.abort();
      }
    }
  });

  let settled: PromiseSettledResult<SubagentLaneResult>[];
  try {
    settled = await Promise.allSettled(lanePromises);
  } finally {
    params.parentSignal.removeEventListener('abort', abortAllChildren);
    abortAllChildren();
  }

  const results: SubagentLaneResult[] = settled.map((item, idx) => {
    if (item.status === 'fulfilled') {
      return item.value;
    }
    const task = normalized.tasks[idx]!;
    return {
      id: task.id,
      role: task.role,
      task: task.task,
      modelId: resolvedModel.modelId,
      status: 'error',
      durationMs: Math.max(0, Date.now() - queuedAt),
      outputSummary: null,
      errorMessage:
        item.reason instanceof Error ? item.reason.message : '子任务异常终止',
    };
  });

  const succeeded = results.filter((r) => r.status === 'success').length;
  const aborted = results.filter((r) => r.status === 'aborted').length;
  const failed = results.filter((r) => r.status === 'error' || r.status === 'timeout').length;

  return {
    totalRequested: normalized.totalRequested,
    executedCount: results.length,
    truncatedCount: normalized.truncatedCount,
    notice: normalized.notice,
    succeeded,
    failed,
    aborted,
    results,
    subagents: state.map((item) => ({ ...item })),
  };
}

function formatSummaryPreview(summary: ParallelSubagentsExecutionSummary): string {
  const lines: string[] = [];
  if (summary.notice) {
    lines.push(`[提示] ${summary.notice}`);
  }
  for (const lane of summary.results) {
    const tag =
      lane.status === 'success'
        ? '成功'
        : lane.status === 'aborted'
          ? '已停止'
          : lane.status === 'timeout'
            ? '超时'
            : '失败';
    const detail = lane.outputSummary ?? lane.errorMessage ?? '';
    lines.push(`- ${lane.role} [${lane.modelId}] (${tag}, ${lane.durationMs}ms): ${detail}`);
  }
  return lines.join('\n');
}

export function createParallelSubagentsTool(deps: {
  getCandidateModels: () => readonly CandidateModelInfo[];
  primaryModel: PrimaryModelRef;
  getAvailableTools: () => readonly AgentTool[];
  runSubagent: SubagentRunnerFn;
  perTaskTimeoutMs?: number;
}): AgentTool {
  return {
    name: PARALLEL_SUBAGENTS_TOOL_NAME,
    description:
      '并行派生最多 3 个只读/隔离子智能体执行独立调研或分析任务（禁止嵌套派生、默认路由至轻量省钱模型）。',
    timeoutMs: PARALLEL_TOOL_TIMEOUT_MS,
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: '并行任务列表（最多 3 路，超出将被截断）。',
          items: {
            type: 'object',
            properties: {
              role: { type: 'string', description: '子智能体简短角色名。' },
              task: { type: 'string', description: '子任务具体说明。' },
              allowSandboxWrite: {
                type: 'boolean',
                description: '是否允许在独立临时目录 .subagents/<taskId>/ 内写入草稿（默认 false 只读）。',
              },
            },
            required: ['task'],
            additionalProperties: false,
          },
        },
      },
      required: ['tasks'],
      additionalProperties: false,
    },
    execute: async (
      args: Record<string, unknown>,
      context: ToolExecutionContext,
    ): Promise<ToolExecutionResult> => {
      const execSummary = await executeParallelSubagents({
        rawTasks: args.tasks,
        candidateModels: deps.getCandidateModels(),
        primaryModel: deps.primaryModel,
        availableTools: deps.getAvailableTools(),
        runSubagent: deps.runSubagent,
        parentSignal: context.signal,
        ...(deps.perTaskTimeoutMs === undefined
          ? {}
          : { perTaskTimeoutMs: deps.perTaskTimeoutMs }),
        ...(context.onSubagentsUpdate === undefined
          ? {}
          : { onSubagentsUpdate: context.onSubagentsUpdate }),
      });

      const summaryLabel =
        execSummary.aborted > 0
          ? `已停止 · ${execSummary.succeeded}/${execSummary.executedCount} 路`
          : execSummary.failed > 0
            ? `部分失败 · ${execSummary.succeeded}/${execSummary.executedCount} 路`
            : `并行完成 · ${execSummary.executedCount} 路`;

      const compactResults = execSummary.results.map((lane) => ({
        id: lane.id,
        role: lane.role,
        task: clampSummaryText(lane.task, 120),
        modelId: lane.modelId,
        status: lane.status,
        durationMs: lane.durationMs,
        outputSummary:
          lane.outputSummary === null
            ? null
            : clampSummaryText(lane.outputSummary, MAX_SUBAGENT_SUMMARY_CHARS),
        errorMessage: lane.errorMessage,
      }));

      let serializedContent = JSON.stringify({
        totalRequested: execSummary.totalRequested,
        executedCount: execSummary.executedCount,
        truncatedCount: execSummary.truncatedCount,
        notice: execSummary.notice,
        succeeded: execSummary.succeeded,
        failed: execSummary.failed,
        aborted: execSummary.aborted,
        results: compactResults,
      });

      if (serializedContent.length > MAX_PARALLEL_RESULT_CONTENT_CHARS) {
        const tightResults = compactResults.map((lane) => ({
          ...lane,
          outputSummary:
            lane.outputSummary === null
              ? null
              : clampSummaryText(lane.outputSummary, 240),
        }));
        serializedContent = JSON.stringify({
          totalRequested: execSummary.totalRequested,
          executedCount: execSummary.executedCount,
          truncatedCount: execSummary.truncatedCount,
          notice: execSummary.notice,
          succeeded: execSummary.succeeded,
          failed: execSummary.failed,
          aborted: execSummary.aborted,
          results: tightResults,
        });
      }

      return {
        content: serializedContent,
        summary: summaryLabel,
        outputPreview: formatSummaryPreview(execSummary),
        subagents: execSummary.subagents,
      };
    },
  };
}
