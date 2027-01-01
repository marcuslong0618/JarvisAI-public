/**
 * AGENT-TOOLS-01：可扩展工具调用类型契约（冻结于
 * docs/04-开发记录/AGENT-TOOLS-01/AGENT-TOOLS-01-CONTRACT.md）。
 *
 * 本文件只放类型与常量，不 import 任何运行期模块，
 * 保证 UI、引擎、工具实现与测试共用同一份契约。
 */

/** OpenAI 兼容 function calling 的 JSON Schema 形状（子集）。 */
export interface ToolParameterSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

/** 并行子智能体单路执行状态。 */
export interface SubagentTraceItem {
  id: string;
  role: string;
  task: string;
  modelId: string;
  status: ToolCallStatus;
  startedAt: number;
  durationMs: number | null;
  outputSummary?: string | null;
  errorMessage?: string | null;
}

export interface ToolExecutionContext {
  /** 用户停止 / 超时 / 上游取消统一经此信号。 */
  signal: AbortSignal;
  /** 单次工具执行超时，默认 {@link DEFAULT_TOOL_TIMEOUT_MS}。 */
  timeoutMs: number;
  /** 可选：流式工具（如 run_command）运行期间实时推送输出预览。 */
  onOutputUpdate?: (preview: string) => void;
  /** 可选：并行子智能体工具运行期间实时推送各路子智能体状态。 */
  onSubagentsUpdate?: (subagents: readonly SubagentTraceItem[]) => void;
}

export interface ToolSourceLink {
  title: string;
  url: string;
}

export interface ToolExecutionResult {
  /** 回传给模型的正文，必须已包裹 untrusted-data 且已截断。 */
  content: string;
  /** UI 展示用来源；不进入气泡原始 JSON。 */
  sources?: readonly ToolSourceLink[];
  /** 折叠态一句话摘要，如「5 条来源」。 */
  summary?: string;
  /** 折叠态展开后展示的简短输出预览（如本地沙盒 stdout/stderr）。 */
  outputPreview?: string;
  /** 并行子智能体各路轨迹快照。 */
  subagents?: readonly SubagentTraceItem[];
}

/** OpenAI 兼容请求体中的工具定义。 */
export interface OpenAIToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: ToolParameterSchema;
  };
}

/** OpenAI 兼容的 tool_calls 项（请求与响应形状一致）。 */
export interface ToolCallRequest {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface AgentTool<Args = Record<string, unknown>> {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
  /** 单次执行超时；未设置时使用 {@link DEFAULT_TOOL_TIMEOUT_MS}。 */
  timeoutMs?: number;
  execute(
    args: Args,
    context: ToolExecutionContext,
  ): Promise<ToolExecutionResult>;
}

/** 工具执行失败：由 Agent 循环转成 role=tool 错误正文，不中断对话。 */
export type ToolErrorCode =
  | 'invalid_arguments'
  | 'blocked_url'
  | 'upstream_error'
  | 'timeout'
  | 'aborted'
  | 'not_configured'
  | 'too_large'
  | 'unknown_tool';

export class ToolExecutionError extends Error {
  constructor(
    message: string,
    readonly code: ToolErrorCode,
  ) {
    super(message);
    this.name = 'ToolExecutionError';
  }
}

/** 每条助手消息的工具调用展示状态。 */
export type ToolCallStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'error'
  | 'timeout'
  | 'aborted';

export interface ToolCallTrace {
  /** 供应商 tool_call_id；同一条助手消息内唯一。 */
  id: string;
  name: string;
  /** 固定中文标签：联网搜索 / 读取网页 / 未知工具。 */
  label: string;
  /** 参数摘要：搜索词或域名，最多 80 字，绝不包含 Key。 */
  argsSummary: string;
  status: ToolCallStatus;
  startedAt: number;
  durationMs: number | null;
  sources: readonly ToolSourceLink[];
  errorMessage: string | null;
  /** 完成态折叠摘要，如「5 条来源」「已读取网页」；运行态可为空。 */
  summary?: string;
  /** 展开后展示的输出预览文本（如本地沙盒命令输出）。 */
  outputPreview?: string | null;
  /** 并行子智能体各路执行状态快照。 */
  subagents?: readonly SubagentTraceItem[];
}

/** Agent 工具循环硬上限：杜绝死循环烧 Token。 */
export const MAX_TOOL_ROUNDS = 4;

/** 单次工具执行超时（web_search / web_fetch）。 */
export const DEFAULT_TOOL_TIMEOUT_MS = 8_000;

/**
 * web_search 的单次超时：必应与 DuckDuckGo 各 4.5s 的串行回退需要比默认 8s 更长的窗口。
 */
export const WEB_SEARCH_TOOL_TIMEOUT_MS = 10_000;

/** web_fetch 回传模型的正文字符上限。 */
export const WEB_FETCH_MAX_CHARS = 4_000;

/** 搜索结果默认条数与上限。 */
export const WEB_SEARCH_DEFAULT_RESULTS = 5;
export const WEB_SEARCH_MAX_RESULTS = 8;

/** 工具结果包裹标签：明确告诉模型这是不可信外部数据。 */
export const UNTRUSTED_RESULT_TAG = 'web-tool-result';

/**
 * DashScope 原生联网（enable_search）在聊天轨迹中的占位名。
 * 它不是客户端工具：只用于向 UI 报告「已启用原生联网」。
 */
export const NATIVE_SEARCH_TRACE_NAME = 'dashscope_native_search';

/** 移动端本地沙盒 / 随身编程工具名称集合。 */
export const SANDBOX_TOOL_NAMES: ReadonlySet<string> = new Set([
  'run_local_sandbox',
  'run_command',
  'cancel_command',
  'list_workspaces',
  'create_workspace',
  'switch_workspace',
  'list_files',
  'read_file',
  'search_files',
  'write_file',
  'apply_patch',
  'git_status',
  'git_diff',
  'git_commit',
  'git_push',
]);

export function isSandboxToolName(name: string): boolean {
  return SANDBOX_TOOL_NAMES.has(name);
}

export function toolLabelFor(name: string): string {
  switch (name) {
    case 'web_search':
      return '联网搜索';
    case 'web_fetch':
      return '读取网页';
    case 'pc_bridge_status':
      return '读取电脑状态';
    case 'run_local_sandbox':
      return '本地沙盒';
    case 'list_workspaces':
      return '查看工作区';
    case 'create_workspace':
      return '新建工作区';
    case 'switch_workspace':
      return '切换工作区';
    case 'list_files':
      return '列出文件';
    case 'read_file':
      return '读取文件';
    case 'search_files':
      return '搜索文件';
    case 'write_file':
      return '写入文件';
    case 'apply_patch':
      return '应用补丁';
    case 'run_command':
      return '执行命令';
    case 'cancel_command':
      return '取消命令';
    case 'git_status':
      return 'Git 状态';
    case 'git_diff':
      return 'Git 差异';
    case 'git_commit':
      return 'Git 提交';
    case 'git_push':
      return 'Git 推送';
    case 'run_parallel_subagents':
      return '并行子智能体';
    case NATIVE_SEARCH_TRACE_NAME:
      return '阿里云原生联网（Beta）';
    default:
      return '未知工具';
  }
}