import { readCostCenterSnapshot } from '@/services/cost/costCenterProvider';
import { formatCnyAmount } from '@/services/cost/costCenterMath';
import { useCcSwitchCostStore } from '@/stores/ccSwitchCostStore';
import type { UnifiedJmeService } from '@/services/memory/unifiedJmeService';
import { wrapUntrustedResult } from '@/services/tools/htmlText';
import type { ToolRegistry as LegacyToolRegistry } from '@/services/tools/registry';
import { createMarketQuoteTool } from '@/services/tools/marketQuoteTool';
import { createWeatherTool } from '@/services/tools/weatherTool';
import { createSmartCalcTool } from '@/services/tools/smartCalcTool';
import type { FetchLike } from '@/services/tools/webFetchTool';
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  ToolExecutionError,
  UNTRUSTED_RESULT_TAG,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';
import { redact } from '@/utils/redact';
import {
  createSandboxJaiToolDefinitions,
  executeLinuxExec,
  executeLinuxFileOps,
} from '@/services/sandbox/sandboxTools';
import type { RiskLevel } from './types';

/**
 * JAI-01：统一工具注册表与强制权限分级。
 *
 * 红线：
 * 1. 工具风险等级由本文件代码侧硬编码绑定，绝不由大模型输出决定；
 * 2. L2/L3 工具在未获用户明确批准前严禁执行；
 * 3. 参数白名单校验拒绝未知字段；
 * 4. 所有工具输出经 WT-1（wrapUntrustedResult）中和并脱敏。
 */

export const TOOL_RISK_LEVELS: Readonly<Record<string, RiskLevel>> = {
  memory_search: 'L0',
  web_search: 'L0',
  web_fetch: 'L0',
  cost_summary: 'L0',
  pc_bridge_status: 'L0',
  market_quote: 'L0',
  weather_forecast: 'L0',
  smart_calc: 'L0',
  file_search: 'L0',
  cleanup_scan: 'L0',
  memory_write: 'L1',
  remote_agent_dispatch: 'L2',
  download_file: 'L2',
  cleanup_execute: 'L3',
  install_software: 'L3',
  linux_file_ops: 'L2',
  linux_exec: 'L3',
  list_workspaces: 'L0',
  create_workspace: 'L1',
  switch_workspace: 'L1',
  list_files: 'L0',
  read_file: 'L0',
  search_files: 'L0',
  write_file: 'L2',
  apply_patch: 'L2',
  run_command: 'L3',
  cancel_command: 'L0',
  git_status: 'L0',
  git_diff: 'L0',
  git_commit: 'L2',
  git_push: 'L3',
};

const DESTRUCTIVE_TASK_PATTERN =
  /\b(rm\s+-rf|delete|drop\s+table|force[\s-]push|reset\s+--hard|format|destroy|purge)\b|(删除|清空|强制推送|销毁|重置)/i;

const OUTER_ENVELOPE_PATTERN = new RegExp(
  `^<${UNTRUSTED_RESULT_TAG}\\b[^>]*>\\n?([\\s\\S]*?)\\n?<\\/${UNTRUSTED_RESULT_TAG}>$`,
  'i',
);

export function requiresUserApproval(riskLevel: RiskLevel): boolean {
  return riskLevel === 'L2' || riskLevel === 'L3';
}

/**
 * WT-1：统一不可信输出包装与标签逃逸中和。
 * 若底层工具已返回外层 `<web-tool-result>` 包裹，先剥离最外层再重新包装，
 * 确保内部任何恶意 `</web-tool-result>` 闭合标签都被中和为 `&lt;/web-tool-result`。
 */
export function sanitizeUntrustedToolOutput(raw: string): string {
  const trimmed = raw.trim();
  const match = OUTER_ENVELOPE_PATTERN.exec(trimmed);
  const inner = match?.[1] ?? trimmed;
  return wrapUntrustedResult(redact(inner));
}

export interface JaiToolDefinition {
  name: string;
  label: string;
  description: string;
  riskLevel: RiskLevel;
  allowedArgKeys: readonly string[];
  requiredArgKeys: readonly string[];
  timeoutMs?: number;
  execute(
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ): Promise<ToolExecutionResult>;
}

const TOOL_LABELS: Readonly<Record<string, string>> = {
  memory_search: '搜索记忆',
  memory_write: '写入记忆',
  web_search: '联网搜索',
  web_fetch: '读取网页',
  cost_summary: '查询成本',
  pc_bridge_status: '电脑状态',
  market_quote: '实时行情',
  weather_forecast: '天气预报',
  smart_calc: '本地计算',
  remote_agent_dispatch: '远程派发任务',
  file_search: '检索电脑文件',
  cleanup_scan: '扫描电脑垃圾',
  cleanup_execute: '清理电脑垃圾',
  download_file: '电脑下载文件',
  install_software: '安装电脑软件',
  linux_file_ops: '沙盒文件操作',
  linux_exec: '沙盒命令执行',
  list_workspaces: '查看工作区',
  create_workspace: '新建工作区',
  switch_workspace: '切换工作区',
  list_files: '列出文件',
  read_file: '读取文件',
  search_files: '搜索文件',
  write_file: '写入文件',
  apply_patch: '应用补丁',
  run_command: '执行命令',
  cancel_command: '取消命令',
  git_status: 'Git 状态',
  git_diff: 'Git 差异',
  git_commit: 'Git 提交',
  git_push: 'Git 推送',
};

export function jaiToolLabelFor(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

export class JaiToolRegistry {
  private readonly tools = new Map<string, JaiToolDefinition>();

  register(tool: JaiToolDefinition): this {
    const name = tool.name.trim();
    if (name.length === 0) {
      throw new Error('工具名不能为空。');
    }
    // 强制绑定硬编码风险等级，不允许注册时降级已知受控工具。
    const enforcedRisk = TOOL_RISK_LEVELS[name] ?? tool.riskLevel ?? 'L3';
    this.tools.set(name, {
      ...tool,
      name,
      riskLevel: enforcedRisk,
    });
    return this;
  }

  get(name: string): JaiToolDefinition | null {
    return this.tools.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): readonly JaiToolDefinition[] {
    return [...this.tools.values()];
  }

  /**
   * 返回代码侧权威风险等级。未知工具 fail-closed 返回 L3。
   * remote_agent_dispatch 若包含破坏性指令关键词则自动升级为 L3。
   */
  getRiskLevel(name: string, args?: Record<string, unknown>): RiskLevel {
    const hardcoded = TOOL_RISK_LEVELS[name];
    if (hardcoded !== undefined) {
      if (name === 'remote_agent_dispatch' && args !== undefined) {
        const serialized = JSON.stringify(args);
        if (DESTRUCTIVE_TASK_PATTERN.test(serialized)) {
          return 'L3';
        }
      }
      return hardcoded;
    }
    const registered = this.tools.get(name);
    if (registered !== undefined) {
      return registered.riskLevel;
    }
    return 'L3';
  }

  validateArgs(name: string, args: Record<string, unknown>): void {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      throw new ToolExecutionError(`未知工具：${name}`, 'unknown_tool');
    }
    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
      throw new ToolExecutionError('工具参数必须是对象。', 'invalid_arguments');
    }
    const allowed = new Set(tool.allowedArgKeys);
    for (const key of Object.keys(args)) {
      if (!allowed.has(key)) {
        throw new ToolExecutionError(
          `工具「${tool.label}」不支持参数「${key}」。`,
          'invalid_arguments',
        );
      }
    }
    for (const required of tool.requiredArgKeys) {
      const val = args[required];
      if (val === undefined || val === null || (typeof val === 'string' && val.trim().length === 0)) {
        throw new ToolExecutionError(
          `工具「${tool.label}」缺少必填参数「${required}」。`,
          'invalid_arguments',
        );
      }
    }
  }

  summarizeArgs(name: string, args: Record<string, unknown>): string {
    const entries = Object.entries(args)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => {
        const str = typeof value === 'string' ? value : JSON.stringify(value);
        return `${key}=${redact(str)}`;
      });
    const joined = entries.join(', ').replace(/\s+/g, ' ').trim();
    if (joined.length === 0) {
      return `${jaiToolLabelFor(name)}（无参数）`;
    }
    return joined.length > 120 ? `${joined.slice(0, 120)}…` : joined;
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    if (context.signal.aborted) {
      throw new ToolExecutionError('工具执行已取消。', 'aborted');
    }
    const tool = this.tools.get(name);
    if (tool === undefined) {
      throw new ToolExecutionError(`未知工具：${name}`, 'unknown_tool');
    }
    this.validateArgs(name, args);

    const controller = new AbortController();
    const timeoutMs = tool.timeoutMs ?? context.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const forwardAbort = () => controller.abort();
    context.signal.addEventListener('abort', forwardAbort);

    try {
      const result = await tool.execute(args, {
        signal: controller.signal,
        timeoutMs,
      });
      return {
        ...result,
        content: sanitizeUntrustedToolOutput(result.content),
        ...(result.summary === undefined ? {} : { summary: redact(result.summary) }),
      };
    } catch (error) {
      if (timedOut) {
        throw new ToolExecutionError(`工具「${tool.label}」执行超时（${timeoutMs}ms）。`, 'timeout');
      }
      if (context.signal.aborted) {
        throw new ToolExecutionError('工具执行已取消。', 'aborted');
      }
      if (error instanceof ToolExecutionError) {
        throw new ToolExecutionError(redact(error.message), error.code);
      }
      const msg = error instanceof Error ? redact(error.message) : '工具执行失败';
      throw new ToolExecutionError(msg, 'upstream_error');
    } finally {
      clearTimeout(timer);
      context.signal.removeEventListener('abort', forwardAbort);
    }
  }
}

export interface DesktopCcSwitchCostInfo {
  connected: boolean;
  source?: string;
  days?: number;
  asOf?: string | null;
  todayUsd?: number;
  monthUsd?: number;
  rangeUsd?: number;
  requestCount?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  todayPoint?: {
    date: string;
    requestCount: number;
    totalCostUsd: number;
    totalTokens?: number;
  } | null;
  reason?: string;
}

export interface DefaultJaiToolRegistryDeps {
  legacyToolRegistry?: LegacyToolRegistry;
  fetchImpl?: FetchLike;
  getUnifiedJmeService?: () => Promise<UnifiedJmeService | null>;
  readCostSummary?: (range: 'today' | 'month' | 'all') => Promise<string>;
  readDesktopCostSummary?: () => Promise<DesktopCcSwitchCostInfo>;
  readPcBridgeStatus?: (context: ToolExecutionContext) => Promise<ToolExecutionResult>;
  dispatchRemoteAgent?: (
    args: { projectId: string; message: string; sessionId?: string },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
  searchDesktopFiles?: (
    args: { query: string; kind?: 'all' | 'video' | 'audio' | 'image' | 'doc'; limit?: number },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
  scanDesktopCleanup?: (
    args: { minAgeDays?: number },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
  executeDesktopCleanup?: (
    args: { confirmToken: string; itemIds: string[] },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
  startDesktopDownload?: (
    args: { url: string; filename?: string },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
  installDesktopSoftware?: (
    args: { package: string },
    context: ToolExecutionContext,
  ) => Promise<ToolExecutionResult>;
}

export function createDefaultJaiToolRegistry(
  deps: DefaultJaiToolRegistryDeps = {},
): JaiToolRegistry {
  const registry = new JaiToolRegistry();

  // 1. memory_search (L0) — 唯一权威途径：UnifiedJmeService
  registry.register({
    name: 'memory_search',
    label: '搜索记忆',
    description: '从统一记忆引擎（JME）检索与当前问题相关的长期记忆。',
    riskLevel: 'L0',
    allowedArgKeys: ['query', 'limit'],
    requiredArgKeys: ['query'],
    async execute(args) {
      const query = String(args.query ?? '').trim();
      const rawLimit = typeof args.limit === 'number' ? args.limit : 5;
      const limit = Math.min(Math.max(1, Math.floor(rawLimit)), 20);
      const service = deps.getUnifiedJmeService
        ? await deps.getUnifiedJmeService()
        : null;
      if (service === null) {
        return {
          content: '记忆服务当前未连接或不可用（未找到相关记忆）。',
          summary: '记忆服务不可用',
        };
      }
      const page = await service.searchMemories(query, { limit });
      if (page.items.length === 0) {
        return {
          content: `查询「${query}」没有匹配到记忆（后端：${page.backend}）。`,
          summary: '0 条匹配记忆',
        };
      }
      const lines = page.items.map(
        (item, idx) =>
          `${idx + 1}. [${item.memoryType}] ${item.content} (更新于 ${item.updatedAt})`,
      );
      return {
        content: `后端：${page.backend}\n共命中 ${page.items.length} 条记忆：\n${lines.join('\n')}`,
        summary: `命中 ${page.items.length} 条记忆`,
      };
    },
  });

  // 2. memory_write (L1) — 唯一权威途径：UnifiedJmeService，写入前脱敏
  registry.register({
    name: 'memory_write',
    label: '写入记忆',
    description: '将用户明确要求记住的事实/偏好写入统一记忆引擎（JME）。',
    riskLevel: 'L1',
    allowedArgKeys: ['content', 'summary', 'memoryType'],
    requiredArgKeys: ['content'],
    async execute(args) {
      const rawContent = String(args.content ?? '').trim();
      const safeContent = redact(rawContent);
      const summary =
        typeof args.summary === 'string' && args.summary.trim().length > 0
          ? redact(args.summary.trim())
          : null;
      const memoryType =
        typeof args.memoryType === 'string' && args.memoryType.trim().length > 0
          ? args.memoryType.trim()
          : 'fact';
      const service = deps.getUnifiedJmeService
        ? await deps.getUnifiedJmeService()
        : null;
      if (service === null) {
        throw new ToolExecutionError('统一记忆服务未就绪，无法写入记忆。', 'not_configured');
      }
      const created = await service.createMemory({
        content: safeContent,
        summary,
        memoryType,
      });
      return {
        content: `已保存记忆（ID: ${created.id}，类型: ${created.memoryType}）：${created.content}`,
        summary: '已保存 1 条记忆',
      };
    },
  });

  // 3. web_search (L0) — 复用现有 webSearchTool
  registry.register({
    name: 'web_search',
    label: '联网搜索',
    description: '使用公网搜索引擎查询实时信息或网页链接。',
    riskLevel: 'L0',
    allowedArgKeys: ['query', 'maxResults'],
    requiredArgKeys: ['query'],
    timeoutMs: 10_000,
    async execute(args, context) {
      const tool = deps.legacyToolRegistry?.get('web_search');
      if (tool === null || tool === undefined) {
        throw new ToolExecutionError('联网搜索工具未配置。', 'not_configured');
      }
      return tool.execute(args, context);
    },
  });

  // 4. web_fetch (L0) — 复用现有 webFetchTool（含 WT-1 / WT-2 SSRF 守卫）
  registry.register({
    name: 'web_fetch',
    label: '读取网页',
    description: '读取指定公网 http(s) 网页正文（受 SSRF 守卫保护）。',
    riskLevel: 'L0',
    allowedArgKeys: ['url'],
    requiredArgKeys: ['url'],
    async execute(args, context) {
      const tool = deps.legacyToolRegistry?.get('web_fetch');
      if (tool === null || tool === undefined) {
        throw new ToolExecutionError('网页读取工具未配置。', 'not_configured');
      }
      return tool.execute(args, context);
    },
  });

  // 5. cost_summary (L0) — 同时返回手机端本地 SQLite 与桌面端 CC Switch 真实数据
  registry.register({
    name: 'cost_summary',
    label: '查询成本',
    description:
      '查询手机端本地 AI 调用成本/Token 用量与已配对桌面端 CC Switch 统计（真实本地/桌面数据）。',
    riskLevel: 'L0',
    allowedArgKeys: ['range'],
    requiredArgKeys: [],
    async execute(args) {
      const rawRange = args.range;
      const range: 'today' | 'month' | 'all' =
        rawRange === 'today' || rawRange === 'month' || rawRange === 'all'
          ? rawRange
          : 'today';
      if (deps.readCostSummary !== undefined) {
        const text = await deps.readCostSummary(range);
        return { content: text, summary: `已查询${range}成本` };
      }

      const snapshot = await readCostCenterSnapshot({ range });
      const totals =
        range === 'today'
          ? snapshot.today
          : range === 'month'
            ? snapshot.month
            : snapshot.total;
      const dev = snapshot.budget.dev;
      const mobile = {
        source: '手机端本地 SQLite 账本（真实统计）',
        range,
        requests: totals.requests,
        costCny: formatCnyAmount(totals.costMicroCny),
        inputTokens: totals.inputTokens,
        outputTokens: totals.outputTokens,
        totalTokens: totals.inputTokens + totals.outputTokens,
        devBudget: dev.configured
          ? {
              used: formatCnyAmount(dev.usedMicroCny ?? 0),
              total: formatCnyAmount(dev.totalMicroCny ?? 0),
              remaining: formatCnyAmount(dev.remainingMicroCny ?? 0),
            }
          : null,
      };

      const desktop_cc_switch = deps.readDesktopCostSummary
        ? await deps.readDesktopCostSummary()
        : await readDefaultDesktopCcSwitchCost();

      const payload = {
        dataSource: 'Jarvis 真实本地 SQLite 账本与桌面端 CC Switch 统计',
        mobile,
        desktop_cc_switch,
      };
      const desktopBadge = desktop_cc_switch.connected
        ? ` · 电脑端 $${(desktop_cc_switch.todayUsd ?? 0).toFixed(4)}`
        : ' · 电脑端未连接';
      return {
        content: JSON.stringify(payload, null, 2),
        summary: `手机 ${totals.requests} 次 (${formatCnyAmount(totals.costMicroCny)})${desktopBadge}`,
      };
    },
  });

  // 6. pc_bridge_status (L0) — 复用现有 pc_bridge_status 工具
  registry.register({
    name: 'pc_bridge_status',
    label: '电脑状态',
    description: '只读查询电脑工作台白名单项目、分支与最近运行状态。',
    riskLevel: 'L0',
    allowedArgKeys: [],
    requiredArgKeys: [],
    async execute(args, context) {
      if (deps.readPcBridgeStatus !== undefined) {
        return deps.readPcBridgeStatus(context);
      }
      const tool = deps.legacyToolRegistry?.get('pc_bridge_status');
      if (tool === null || tool === undefined) {
        throw new ToolExecutionError(
          '电脑工作台尚未配对或未配置，无法读取状态。',
          'not_configured',
        );
      }
      return tool.execute(args, context);
    },
  });

  // 7. remote_agent_dispatch (L2 / L3) — 强制挂起等待人工审批
  registry.register({
    name: 'remote_agent_dispatch',
    label: '远程派发任务',
    description: '向已配对的电脑端项目发送任务指令并启动远程 Agent 运行（受控操作，必须经用户审批）。',
    riskLevel: 'L2',
    allowedArgKeys: ['projectId', 'message', 'sessionId'],
    requiredArgKeys: ['projectId', 'message'],
    timeoutMs: 25_000,
    async execute(args, context) {
      if (deps.dispatchRemoteAgent === undefined) {
        throw new ToolExecutionError(
          '远程 Agent 客户端未配置或尚未配对电脑端。',
          'not_configured',
        );
      }
      const projectId = String(args.projectId ?? '').trim();
      const message = String(args.message ?? '').trim();
      const sessionId =
        typeof args.sessionId === 'string' && args.sessionId.trim().length > 0
          ? args.sessionId.trim()
          : undefined;
      return deps.dispatchRemoteAgent(
        sessionId === undefined ? { projectId, message } : { projectId, message, sessionId },
        context,
      );
    },
  });

  // 8. market_quote (L0) — 免 Key 实时行情
  const marketQuote = createMarketQuoteTool(deps.fetchImpl);
  registry.register({
    name: marketQuote.name,
    label: '实时行情',
    description: marketQuote.description,
    riskLevel: 'L0',
    allowedArgKeys: ['query', 'range'],
    requiredArgKeys: ['query'],
    timeoutMs: marketQuote.timeoutMs,
    execute: (args, context) =>
      marketQuote.execute(args as { query: string; range?: string }, context),
  });

  // 9. weather_forecast (L0) — 免 Key 天气预报
  const weather = createWeatherTool(deps.fetchImpl);
  registry.register({
    name: weather.name,
    label: '天气预报',
    description: weather.description,
    riskLevel: 'L0',
    allowedArgKeys: ['city'],
    requiredArgKeys: ['city'],
    timeoutMs: weather.timeoutMs,
    execute: (args, context) => weather.execute(args as { city: string }, context),
  });

  // 10. smart_calc (L0) — 纯本地安全计算
  const smartCalc = createSmartCalcTool();
  registry.register({
    name: smartCalc.name,
    label: '本地计算',
    description: smartCalc.description,
    riskLevel: 'L0',
    allowedArgKeys: [
      'mode',
      'expression',
      'principal',
      'monthlyContribution',
      'principalWan',
      'annualRatePct',
      'years',
      'value',
      'fromUnit',
      'toUnit',
    ],
    requiredArgKeys: ['mode'],
    timeoutMs: smartCalc.timeoutMs,
    execute: (args, context) => smartCalc.execute(args, context),
  });

  // 11. file_search (L0) — 电脑授权目录检索 + 前 3 个媒体自动签发流媒体令牌
  registry.register({
    name: 'file_search',
    label: '检索电脑文件',
    description:
      '支持按关键词或留空 query: "" 列出已配对电脑授权目录中的最新文件并返回流式播放地址（kind 可选 video/audio/image/doc/all）。',
    riskLevel: 'L0',
    allowedArgKeys: ['query', 'kind', 'limit'],
    requiredArgKeys: [],
    timeoutMs: 12_000,
    async execute(args, context) {
      if (deps.searchDesktopFiles === undefined) {
        throw new ToolExecutionError('尚未配对电脑端，无法检索电脑文件。', 'not_configured');
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      const rawKind = String(args.kind ?? 'all').trim().toLowerCase();
      const kind =
        rawKind === 'video' || rawKind === 'audio' || rawKind === 'image' || rawKind === 'doc'
          ? rawKind
          : 'all';
      const rawLimit = typeof args.limit === 'number' ? args.limit : 10;
      const limit = Math.min(Math.max(1, Math.floor(rawLimit)), 30);
      return deps.searchDesktopFiles({ query, kind, limit }, context);
    },
  });

  // 12. cleanup_scan (L0) — 只读扫描可清理垃圾文件
  registry.register({
    name: 'cleanup_scan',
    label: '扫描电脑垃圾',
    description: '只读扫描电脑授权目录中的过期安装包与临时文件，返回可释放空间与 confirmToken。',
    riskLevel: 'L0',
    allowedArgKeys: ['minAgeDays'],
    requiredArgKeys: [],
    timeoutMs: 12_000,
    async execute(args, context) {
      if (deps.scanDesktopCleanup === undefined) {
        throw new ToolExecutionError('尚未配对电脑端，无法扫描电脑垃圾。', 'not_configured');
      }
      const minAgeDays = typeof args.minAgeDays === 'number' ? args.minAgeDays : 30;
      return deps.scanDesktopCleanup({ minAgeDays }, context);
    },
  });

  // 13. cleanup_execute (L3) — 高危强制审批，仅移入系统废纸篓
  registry.register({
    name: 'cleanup_execute',
    label: '清理电脑垃圾',
    description: '将扫描确认的文件移入电脑废纸篓（高危操作，必须经人工批准）。',
    riskLevel: 'L3',
    allowedArgKeys: ['confirmToken', 'itemIds'],
    requiredArgKeys: ['confirmToken', 'itemIds'],
    timeoutMs: 20_000,
    async execute(args, context) {
      if (deps.executeDesktopCleanup === undefined) {
        throw new ToolExecutionError('尚未配对电脑端，无法清理电脑垃圾。', 'not_configured');
      }
      const confirmToken = String(args.confirmToken ?? '').trim();
      const itemIds = Array.isArray(args.itemIds)
        ? args.itemIds.map((x) => String(x)).filter((x) => x.length > 0)
        : [];
      return deps.executeDesktopCleanup({ confirmToken, itemIds }, context);
    },
  });

  // 14. download_file (L2) — 受控强制审批，SSRF 守卫落盘授权下载目录
  registry.register({
    name: 'download_file',
    label: '电脑下载文件',
    description: '让电脑端从公网 URL 下载文件到授权下载目录（受控操作，必须经人工批准）。',
    riskLevel: 'L2',
    allowedArgKeys: ['url', 'filename'],
    requiredArgKeys: ['url'],
    timeoutMs: 15_000,
    async execute(args, context) {
      if (deps.startDesktopDownload === undefined) {
        throw new ToolExecutionError('尚未配对电脑端，无法发起电脑下载。', 'not_configured');
      }
      const url = String(args.url ?? '').trim();
      const filename =
        typeof args.filename === 'string' && args.filename.trim().length > 0
          ? args.filename.trim()
          : undefined;
      return deps.startDesktopDownload(
        filename === undefined ? { url } : { url, filename },
        context,
      );
    },
  });

  // 15. install_software (L3) — 高危强制审批，严格参数化 brew install
  registry.register({
    name: 'install_software',
    label: '安装电脑软件',
    description: '在已配对 Mac 上执行 brew install <pkg> 安装软件（高危操作，必须经人工批准）。',
    riskLevel: 'L3',
    allowedArgKeys: ['package'],
    requiredArgKeys: ['package'],
    timeoutMs: 120_000,
    async execute(args, context) {
      if (deps.installDesktopSoftware === undefined) {
        throw new ToolExecutionError('尚未配对电脑端，无法安装软件。', 'not_configured');
      }
      const pkg = String(args.package ?? '').trim();
      return deps.installDesktopSoftware({ package: pkg }, context);
    },
  });

  // 16. linux_file_ops (L2) — 移动端私有持久化工作区 /workspace 文件读写（强制人工审批）
  registry.register({
    name: 'linux_file_ops',
    label: '沙盒文件操作',
    description: '读写或列出移动端沙盒私有持久化工作区（/workspace）文件（受控操作，必须经人工批准）。',
    riskLevel: 'L2',
    allowedArgKeys: ['action', 'path', 'content'],
    requiredArgKeys: ['action'],
    timeoutMs: 15_000,
    async execute(args, context) {
      const result = await executeLinuxFileOps(args, context);
      return {
        ...result,
        content: sanitizeUntrustedToolOutput(result.content),
      };
    },
  });

  // 17. linux_exec (L3) — 移动端 Mini-Linux 插件命令执行（高危强制人工审批）
  registry.register({
    name: 'linux_exec',
    label: '沙盒命令执行',
    description: '在移动端 Mini-Linux 沙盒插件中执行 Shell 命令（高危操作，必须经人工批准）。',
    riskLevel: 'L3',
    allowedArgKeys: ['command', 'cwd'],
    requiredArgKeys: ['command'],
    timeoutMs: 60_000,
    async execute(args, context) {
      const result = await executeLinuxExec(args, context);
      return {
        ...result,
        content: sanitizeUntrustedToolOutput(result.content),
      };
    },
  });

  // 18-31. Codex 对齐精细化沙盒工具集（工作区 / 文件 / 流式执行 / Git）
  for (const sandboxTool of createSandboxJaiToolDefinitions()) {
    registry.register({
      ...sandboxTool,
      async execute(args, context) {
        const result = await sandboxTool.execute(args, context);
        return {
          ...result,
          content: sanitizeUntrustedToolOutput(result.content),
        };
      },
    });
  }

  return registry;
}

function localDateIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function readDefaultDesktopCcSwitchCost(): Promise<DesktopCcSwitchCostInfo> {
  try {
    const initial = useCcSwitchCostStore.getState();
    if (initial.summary === null && initial.status === 'idle') {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 2_500);
      });
      try {
        await Promise.race([initial.sync(30), timeout]);
      } finally {
        if (timer !== null) {
          clearTimeout(timer);
        }
      }
    }

    const current = useCcSwitchCostStore.getState();
    const summary = current.summary;
    if (summary === null || !summary.available) {
      return {
        connected: false,
        reason: current.message ?? '未连接电脑端或 CC Switch 数据不可用',
      };
    }

    const todayKey = localDateIso();
    const matchedToday = summary.dailyTrend.find((pt) => pt.date === todayKey) ?? null;
    const totalTokens =
      summary.totals.totalTokens ??
      summary.totals.inputTokens +
        summary.totals.outputTokens +
        summary.totals.cacheReadTokens +
        summary.totals.cacheCreationTokens;

    return {
      connected: true,
      source: '桌面端 CC Switch 统计（真实数据）',
      days: summary.days,
      asOf: summary.asOf,
      todayUsd: summary.totals.todayUsd,
      monthUsd: summary.totals.monthUsd,
      rangeUsd: summary.totals.rangeUsd,
      requestCount: summary.totals.requestCount,
      inputTokens: summary.totals.inputTokens,
      outputTokens: summary.totals.outputTokens,
      totalTokens,
      todayPoint:
        matchedToday === null
          ? null
          : {
              date: matchedToday.date,
              requestCount: matchedToday.requestCount,
              totalCostUsd: matchedToday.totalCostUsd,
              ...(matchedToday.totalTokens === undefined
                ? {}
                : { totalTokens: matchedToday.totalTokens }),
            },
    };
  } catch {
    return {
      connected: false,
      reason: '读取桌面端 CC Switch 统计失败',
    };
  }
}
