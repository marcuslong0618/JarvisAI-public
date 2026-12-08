import type { UsageStats } from '@/services/providers/openAICompatibleAdapter';
import type { ChatMessage } from '@/types/chat';
import type { Persona } from '@/types/persona';
import type { VizSpec } from '@/components/viz/vizSchema';
import { useCcSwitchCostStore } from '@/stores/ccSwitchCostStore';
import { ToolExecutionError } from '@/types/tools';
import { redact } from '@/utils/redact';
import { assembleJaiContext } from './contextAssembler';
import { routeIntent } from './intentRouter';
import { shouldBypassPlanning } from './modelTierRouter';
import { generatePlan } from './planner';
import {
  jaiToolLabelFor,
  requiresUserApproval,
  type JaiToolRegistry,
} from './toolRegistry';
import {
  MAX_RETRIES_PER_STEP,
  MAX_STEPS,
  type JaiApprovalDecision,
  type JaiApprovalRequest,
  type JaiCompletionFn,
  type JaiCostBreakdownVisualData,
  type JaiExecutionTrace,
  type JaiMediaFileItem,
  type JaiPlanStep,
  type JaiVisualTrendPoint,
  type WebSearchMode,
} from './types';
import { selectDeepFetchUrls, verifyStepOutcome } from './verifier';

/**
 * JAI-01：Jarvis Agent Intelligence 总编排流水线。
 *
 * 职责：
 * 1. 意图分流（direct_chat 直出 / memory_qa / plan_and_act）；
 * 2. 有界规划（MAX_STEPS = 5）与有界自纠（MAX_RETRIES_PER_STEP = 2）；
 * 3. L2/L3 受控工具强制挂起等待人工审批，拒绝后绝不执行；
 * 4. 全程透传 AbortSignal，日志与 trace 自动脱敏。
 */

export interface JaiOrchestratorInput {
  userMessage: string;
  history: readonly ChatMessage[];
  baseSystemPrompt: string | null;
  persona: Persona | null;
  memoryContext: string | null;
  projectId?: string | null;
  contextWindowTokens: number;
  maxOutputTokens: number;
  primaryModelLabel: string;
  fastModelLabel: string | null;
  toolRegistry: JaiToolRegistry;
  webSearchMode?: WebSearchMode;
  complete: JaiCompletionFn;
  signal: AbortSignal;
  onDelta?: (chunk: string) => void;
  onTraceUpdate?: (trace: JaiExecutionTrace) => void;
  requestApproval?: (
    request: JaiApprovalRequest,
    signal: AbortSignal,
  ) => Promise<JaiApprovalDecision>;
}

export type JaiOrchestratorResult =
  | {
      handled: false;
      intent: 'direct_chat';
      trace: JaiExecutionTrace;
    }
  | {
      handled: true;
      content: string;
      usage: UsageStats;
      usageSource: 'provider' | 'estimated';
      costMicroCny: number;
      latencyMs: number;
      providerRequestId: string | null;
      finishReason: string | null;
      trace: JaiExecutionTrace;
    };

function cloneTrace(trace: JaiExecutionTrace): JaiExecutionTrace {
  return {
    ...trace,
    modelTierUsed: { ...trace.modelTierUsed },
    steps: trace.steps.map((step) => ({ ...step, args: { ...step.args } })),
    pendingApproval: trace.pendingApproval ? { ...trace.pendingApproval } : null,
    ...(trace.visualData === undefined
      ? {}
      : { visualData: trace.visualData }),
    ...(trace.vizSpecs === undefined
      ? {}
      : { vizSpecs: trace.vizSpecs }),
    ...(trace.mediaFiles === undefined
      ? {}
      : { mediaFiles: [...trace.mediaFiles] }),
  };
}

function buildCostVizSpecs(visual: JaiCostBreakdownVisualData): VizSpec[] {
  const specs: VizSpec[] = [
    {
      type: 'metric_grid',
      title: visual.title,
      items: [
        {
          label: '手机端（本地）',
          value: visual.mobile.costCny,
          subtext: `${visual.mobile.totalTokens.toLocaleString()} tok · ${visual.mobile.requests} 次`,
          tone: 'accent',
        },
        {
          label: '电脑端（CC Switch）',
          value: visual.desktop.connected
            ? `$${visual.desktop.todayUsd.toFixed(4)}`
            : '未连接',
          subtext: visual.desktop.connected
            ? `${visual.desktop.totalTokens.toLocaleString()} tok · 月 $${visual.desktop.monthUsd.toFixed(2)}`
            : '未配对或离线',
          tone: visual.desktop.connected ? 'good' : 'default',
        },
      ],
    },
    {
      type: 'breakdown_bar',
      title: '双端 Token 占比',
      segments: [
        { label: '手机端', value: visual.mobile.totalTokens, color: '#007AFF' },
        ...(visual.desktop.connected
          ? [{ label: '电脑端', value: visual.desktop.totalTokens, color: '#5856D6' }]
          : []),
      ],
    },
  ];
  if (visual.dailyTrend.length > 0) {
    specs.push({
      type: 'bar_chart',
      title: `近 ${visual.dailyTrend.length} 天趋势`,
      items: visual.dailyTrend.map((pt) => ({
        label: pt.label,
        value: pt.tokens,
        unit: 'tok',
      })),
    });
  }
  return specs;
}

function buildExtraToolVizSpecs(toolName: string, toolOutput: string): VizSpec[] {
  const inner = toolOutput
    .replace(/^<web-tool-result\b[^>]*>\n?/i, '')
    .replace(/\n?<\/web-tool-result>$/i, '')
    .trim();

  if (toolName === 'pc_bridge_status') {
    const lines = inner
      .replace(/^<pc-bridge-status>\n?/i, '')
      .replace(/\n?<\/pc-bridge-status>$/i, '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '))
      .slice(0, 8);
    if (lines.length === 0) return [];
    return [
      {
        type: 'key_value_card',
        title: '电脑工作台状态',
        rows: lines.map((line, idx) => {
          const parts = line.slice(2).split('|').map((p) => p.trim());
          return {
            label: parts[1] || parts[0] || `项目 ${idx + 1}`,
            value: parts.slice(2).join(' · ') || parts[0] || '正常',
          };
        }),
      },
    ];
  }

  try {
    const parsed = JSON.parse(inner) as Record<string, unknown>;
    if (toolName === 'market_quote' && typeof parsed.price === 'number') {
      const symbol = String(parsed.symbol ?? parsed.query ?? '行情');
      const currency = String(parsed.currency ?? 'USD');
      const changePct = typeof parsed.changePercent === 'number' ? parsed.changePercent : null;
      const trend = changePct === null ? 'neutral' : changePct >= 0 ? 'up' : 'down';
      const specs: VizSpec[] = [
        {
          type: 'metric_grid',
          title: `${symbol} 实时行情`,
          items: [
            {
              label: '最新价',
              value: `${parsed.price} ${currency}`,
              ...(changePct !== null
                ? { subtext: `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%` }
                : {}),
              tone: trend === 'up' ? 'good' : trend === 'down' ? 'danger' : 'accent',
            },
            ...(typeof parsed.dayHigh === 'number' && typeof parsed.dayLow === 'number'
              ? [
                  {
                    label: '日内高低',
                    value: `${parsed.dayLow} ~ ${parsed.dayHigh}`,
                    tone: 'default' as const,
                  },
                ]
              : []),
          ],
        },
      ];
      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        specs.push({
          type: 'line_chart',
          title: `${symbol} 收盘走势`,
          unit: currency,
          trend,
          points: (parsed.history as Array<{ date?: string; close?: number }>)
            .filter((h) => typeof h.date === 'string' && typeof h.close === 'number')
            .map((h) => ({ label: h.date!.slice(5), value: h.close! })),
        });
      }
      return specs;
    }

    if (toolName === 'weather_forecast' && typeof parsed.current === 'object' && parsed.current !== null) {
      const cur = parsed.current as {
        temperatureC?: number;
        apparentTemperatureC?: number | null;
        condition?: string;
        humidityPct?: number | null;
      };
      const city = String(parsed.city ?? '城市');
      const specs: VizSpec[] = [
        {
          type: 'metric_grid',
          title: `${city}实时天气`,
          items: [
            {
              label: '当前温度',
              value: `${cur.temperatureC ?? '--'}°C`,
              ...(cur.condition ? { subtext: cur.condition } : {}),
              tone: 'accent',
            },
            {
              label: '体感 / 湿度',
              value: `${cur.apparentTemperatureC ?? '--'}°C`,
              ...(cur.humidityPct !== null && cur.humidityPct !== undefined
                ? { subtext: `湿度 ${cur.humidityPct}%` }
                : {}),
              tone: 'default',
            },
          ],
        },
      ];
      if (Array.isArray(parsed.daily) && parsed.daily.length > 0) {
        const daily = parsed.daily as Array<{
          date?: string;
          condition?: string;
          maxC?: number;
          minC?: number;
        }>;
        specs.push({
          type: 'line_chart',
          title: `${city}未来 ${daily.length} 天最高温`,
          unit: '°C',
          trend: 'neutral',
          points: daily
            .filter((d) => typeof d.date === 'string' && typeof d.maxC === 'number')
            .map((d) => ({ label: d.date!.slice(5), value: d.maxC! })),
        });
      }
      return specs;
    }

    if (toolName === 'smart_calc' && Array.isArray(parsed.metrics)) {
      const specs: VizSpec[] = [
        {
          type: 'metric_grid',
          title: String(parsed.summary ?? '计算结果'),
          items: (parsed.metrics as Array<{ label: string; value: string }>).slice(0, 4).map((m, idx) => ({
            label: m.label,
            value: m.value,
            tone: idx === 0 ? ('accent' as const) : ('default' as const),
          })),
        },
      ];
      if (
        typeof parsed.table === 'object' &&
        parsed.table !== null &&
        Array.isArray((parsed.table as { headers?: unknown }).headers) &&
        Array.isArray((parsed.table as { rows?: unknown }).rows)
      ) {
        const tbl = parsed.table as { headers: string[]; rows: string[][] };
        specs.push({
          type: 'comparison_table',
          title: '方案明细对比',
          headers: tbl.headers,
          rows: tbl.rows,
        });
      }
      return specs;
    }
  } catch {
    return [];
  }
  return [];
}

function parseCostCnyNumber(label: string): number {
  const num = Number.parseFloat(label.replace(/[^\d.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function extractCostVisualData(toolOutput: string): JaiCostBreakdownVisualData | null {
  try {
    const inner = toolOutput
      .replace(/^<web-tool-result\b[^>]*>\n?/i, '')
      .replace(/\n?<\/web-tool-result>$/i, '')
      .trim();
    const parsed = JSON.parse(inner) as {
      mobile?: {
        requests?: number;
        costCny?: string;
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
        devBudget?: { used?: string; total?: string } | null;
      };
      desktop_cc_switch?: {
        connected?: boolean;
        todayUsd?: number;
        monthUsd?: number;
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
      };
    };
    if (parsed.mobile === undefined) {
      return null;
    }

    const mCostLabel = typeof parsed.mobile.costCny === 'string' ? parsed.mobile.costCny : '¥0.00';
    const mUsedLabel = parsed.mobile.devBudget?.used;
    const mTotalLabel = parsed.mobile.devBudget?.total;
    const mUsedNum = mUsedLabel ? parseCostCnyNumber(mUsedLabel) : 0;
    const mTotalNum = mTotalLabel ? parseCostCnyNumber(mTotalLabel) : 0;
    const budgetRatio = mTotalNum > 0 ? Math.min(1, Math.max(0, mUsedNum / mTotalNum)) : null;

    const dInput = parsed.desktop_cc_switch?.inputTokens ?? 0;
    const dOutput = parsed.desktop_cc_switch?.outputTokens ?? 0;
    const dTotal = parsed.desktop_cc_switch?.totalTokens ?? dInput + dOutput;
    const dCache = Math.max(0, dTotal - dInput - dOutput);

    let dailyTrend: JaiVisualTrendPoint[] = [];
    try {
      const ccSummary = useCcSwitchCostStore.getState().summary;
      if (ccSummary !== null && ccSummary.dailyTrend.length > 0) {
        dailyTrend = ccSummary.dailyTrend.slice(-7).map((pt) => ({
          date: pt.date,
          label: pt.date.slice(5),
          costLabel: `$${pt.totalCostUsd.toFixed(2)}`,
          tokens: pt.totalTokens ?? (pt.inputTokens ?? 0) + (pt.outputTokens ?? 0),
          value: pt.totalTokens ?? Math.round(pt.totalCostUsd * 10000),
        }));
      }
    } catch {
      dailyTrend = [];
    }

    return {
      type: 'cost_breakdown',
      title: '双端用量与成本概览',
      mobile: {
        requests: parsed.mobile.requests ?? 0,
        costCny: mCostLabel,
        costCnyNumber: parseCostCnyNumber(mCostLabel),
        inputTokens: parsed.mobile.inputTokens ?? 0,
        outputTokens: parsed.mobile.outputTokens ?? 0,
        totalTokens: parsed.mobile.totalTokens ?? 0,
        budgetRatio,
        ...(mUsedLabel === undefined ? {} : { budgetUsedLabel: mUsedLabel }),
        ...(mTotalLabel === undefined ? {} : { budgetTotalLabel: mTotalLabel }),
      },
      desktop: {
        connected: parsed.desktop_cc_switch?.connected === true,
        todayUsd: parsed.desktop_cc_switch?.todayUsd ?? 0,
        monthUsd: parsed.desktop_cc_switch?.monthUsd ?? 0,
        inputTokens: dInput,
        outputTokens: dOutput,
        cacheTokens: dCache,
        totalTokens: dTotal,
      },
      dailyTrend,
    };
  } catch {
    return null;
  }
}

function buildTraceSummary(steps: readonly JaiPlanStep[], aborted: boolean): string {
  if (aborted) {
    return '已停止执行';
  }
  if (steps.length === 0) {
    return '直接回答';
  }
  const succeeded = steps.filter((s) => s.status === 'succeeded').length;
  const labels = steps
    .slice(0, 3)
    .map((s) => s.title)
    .join(' · ');
  if (succeeded === steps.length) {
    return `已完成 ${steps.length} 步：${labels}`;
  }
  const failedOrRejected = steps.filter(
    (s) => s.status === 'failed' || s.status === 'rejected',
  ).length;
  return `已执行 ${steps.length} 步（成功 ${succeeded}，未完成 ${failedOrRejected}）：${labels}`;
}

export class JaiOrchestrator {
  async run(input: JaiOrchestratorInput): Promise<JaiOrchestratorResult> {
    const startedAt = Date.now();
    const aggregateUsage: UsageStats = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
    };
    let allUsageFromProvider = true;
    let totalCostMicroCny = 0;
    let totalLatencyMs = 0;
    let lastRequestId: string | null = null;
    let lastFinishReason: string | null = null;

    const trackedComplete: JaiCompletionFn = async (req) => {
      const res = await input.complete(req);
      if (res.usage !== null) {
        aggregateUsage.inputTokens += res.usage.inputTokens;
        aggregateUsage.outputTokens += res.usage.outputTokens;
        aggregateUsage.cachedInputTokens += res.usage.cachedInputTokens;
        aggregateUsage.reasoningTokens += res.usage.reasoningTokens;
      } else {
        allUsageFromProvider = false;
      }
      if (res.usageSource === 'estimated') {
        allUsageFromProvider = false;
      }
      totalCostMicroCny += res.costMicroCny;
      totalLatencyMs += res.latencyMs;
      lastRequestId = res.providerRequestId ?? lastRequestId;
      lastFinishReason = res.finishReason ?? lastFinishReason;
      return res;
    };

    const emit = (trace: JaiExecutionTrace) => {
      trace.totalDurationMs = Date.now() - startedAt;
      input.onTraceUpdate?.(cloneTrace(trace));
    };

    // 1. 意图分流（携带最近对话上下文，识别「查金华的」等短追问）
    const recentHistory = input.history
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
      .slice(-4)
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));
    const webSearchMode: WebSearchMode = input.webSearchMode ?? 'auto';
    const intentRes = await routeIntent({
      userMessage: input.userMessage,
      recentHistory,
      webSearchMode,
      complete: trackedComplete,
      signal: input.signal,
    });

    const trace: JaiExecutionTrace = {
      intent: intentRes.intent,
      intentSource: intentRes.source,
      modelTierUsed: {
        fastModel: input.fastModelLabel,
        primaryModel: input.primaryModelLabel,
      },
      steps: [],
      pendingApproval: null,
      summary: '直接回答',
      totalDurationMs: 0,
    };

    if (shouldBypassPlanning(intentRes.intent) || input.signal.aborted) {
      trace.aborted = input.signal.aborted;
      trace.summary = input.signal.aborted ? '已停止执行' : '直接回答';
      trace.totalDurationMs = Date.now() - startedAt;
      return {
        handled: false,
        intent: 'direct_chat',
        trace: cloneTrace(trace),
      };
    }

    // 2. 构建步骤列表
    let planTruncated = false;
    if (intentRes.intent === 'memory_qa') {
      trace.steps = [
        {
          id: 'step_1',
          title: '搜索长期记忆',
          toolName: 'memory_search',
          args: { query: input.userMessage, limit: 5 },
          riskLevel: input.toolRegistry.getRiskLevel('memory_search'),
          status: 'pending',
          retries: 0,
        },
      ];
    } else {
      const availableTools =
        webSearchMode === 'off'
          ? input.toolRegistry
              .list()
              .filter((t) => t.name !== 'web_search' && t.name !== 'web_fetch')
          : input.toolRegistry.list();
      const plan = await generatePlan({
        userMessage: input.userMessage,
        tools: availableTools,
        toolRegistry: input.toolRegistry,
        complete: trackedComplete,
        signal: input.signal,
        projectId: input.projectId,
        memoryContext: input.memoryContext,
        recentHistory,
      });
      if (!plan.ok) {
        if (intentRes.autoWebSearch === true && webSearchMode !== 'off') {
          const urlMatch = /https?:\/\/[^\s]+/i.exec(input.userMessage);
          if (urlMatch !== null && input.toolRegistry.has('web_fetch')) {
            const args = { url: urlMatch[0] };
            trace.steps = [
              {
                id: 'step_1',
                title: '已自主联网检索',
                toolName: 'web_fetch',
                args,
                riskLevel: input.toolRegistry.getRiskLevel('web_fetch', args),
                status: 'pending',
                retries: 0,
                autoWebSearch: true,
              },
            ];
          } else if (input.toolRegistry.has('web_search')) {
            const args = { query: input.userMessage };
            trace.steps = [
              {
                id: 'step_1',
                title: '已自主联网检索',
                toolName: 'web_search',
                args,
                riskLevel: input.toolRegistry.getRiskLevel('web_search', args),
                status: 'pending',
                retries: 0,
                autoWebSearch: true,
              },
            ];
          }
        }
        if (trace.steps.length === 0) {
          trace.degradedToDirectChat = true;
          trace.summary = '直接回答';
          trace.totalDurationMs = Date.now() - startedAt;
          return {
            handled: false,
            intent: 'direct_chat',
            trace: cloneTrace(trace),
          };
        }
      } else {
        trace.steps = plan.steps
          .filter(
            (step) =>
              webSearchMode !== 'off' ||
              (step.toolName !== 'web_search' && step.toolName !== 'web_fetch'),
          )
          .map((step) =>
            intentRes.autoWebSearch === true &&
            (step.toolName === 'web_search' || step.toolName === 'web_fetch')
              ? { ...step, autoWebSearch: true }
              : step,
          );
        if (trace.steps.length === 0) {
          trace.degradedToDirectChat = true;
          trace.summary = '直接回答';
          trace.totalDurationMs = Date.now() - startedAt;
          return {
            handled: false,
            intent: 'direct_chat',
            trace: cloneTrace(trace),
          };
        }
        planTruncated = plan.truncated;
      }
    }

    trace.summary = `准备执行 ${trace.steps.length} 步`;
    emit(trace);

    // 3. 逐步执行（含 L2/L3 审批闸门与有界自纠）
    const stepFindings: string[] = [];

    for (let stepIndex = 0; stepIndex < trace.steps.length && stepIndex < MAX_STEPS; stepIndex += 1) {
      const step = trace.steps[stepIndex]!;
      if (input.signal.aborted) {
        step.status = 'aborted';
        step.error = '用户已停止执行。';
        continue;
      }

      if (step.toolName === null) {
        step.status = 'skipped';
        continue;
      }

      // 再次从代码侧注册表读取权威风险等级（绝不信任步骤对象自身或模型输出）
      const authoritativeRisk = input.toolRegistry.getRiskLevel(step.toolName, step.args);
      step.riskLevel = authoritativeRisk;

      if (requiresUserApproval(authoritativeRisk)) {
        const approvalReq: JaiApprovalRequest = {
          requestId: `req_${step.id}_${Date.now()}`,
          stepId: step.id,
          toolName: step.toolName,
          toolLabel: jaiToolLabelFor(step.toolName),
          riskLevel: authoritativeRisk as 'L2' | 'L3',
          argsSummary: input.toolRegistry.summarizeArgs(step.toolName, step.args),
          reason: `该步骤将执行受控操作「${jaiToolLabelFor(step.toolName)}」，需要您的明确批准。`,
          createdAt: Date.now(),
        };
        step.status = 'awaiting_approval';
        trace.pendingApproval = approvalReq;
        trace.summary = `等待批准：${approvalReq.toolLabel}`;
        emit(trace);

        let decision: JaiApprovalDecision = 'reject';
        if (input.requestApproval !== undefined) {
          try {
            decision = await input.requestApproval(approvalReq, input.signal);
          } catch {
            decision = 'reject';
          }
        }
        trace.pendingApproval = null;

        if (input.signal.aborted) {
          step.status = 'aborted';
          step.error = '用户已停止执行。';
          emit(trace);
          break;
        }

        if (decision !== 'approve') {
          step.status = 'rejected';
          step.error = '用户拒绝执行该受控操作。';
          step.summary = '已拒绝';
          stepFindings.push(`步骤「${step.title}」(${step.toolName})：用户已拒绝执行，未调用该工具。`);
          emit(trace);
          continue;
        }
        step.status = 'approved';
      }

      step.status = 'running';
      step.startedAt = Date.now();
      trace.summary = `正在执行：${step.title}`;
      emit(trace);

      let currentArgs: Record<string, unknown> = { ...step.args };
      const hasTemplatePlaceholder = Object.values(currentArgs).some(
        (v) => typeof v === 'string' && /\{\{[^}]+\}\}/.test(v),
      );
      if (hasTemplatePlaceholder && (stepFindings.length > 0 || (input.memoryContext ?? '').trim().length > 0)) {
        try {
          const resolveRes = await trackedComplete({
            tier: 'fast',
            maxOutputTokens: 160,
            temperature: 0,
            signal: input.signal,
            messages: [
              {
                role: 'system',
                content:
                  '请根据前面步骤的结果和已知记忆，将工具参数中的 {{...}} 占位符替换为真实具体值，只输出严格 JSON 对象（与原参数结构一致，不要解释）。',
              },
              {
                role: 'user',
                content: [
                  `工具：${step.toolName}`,
                  `原参数：${JSON.stringify(currentArgs)}`,
                  input.memoryContext ? `已知记忆：${input.memoryContext.slice(0, 500)}` : '',
                  stepFindings.length > 0 ? `前置步骤结果：\n${stepFindings.join('\n').slice(0, 1200)}` : '',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
          });
          const cleanedJson = resolveRes.content
            .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
            .replace(/```(?:json)?\s*([\s\S]*?)```/gi, '$1')
            .trim();
          const first = cleanedJson.indexOf('{');
          const last = cleanedJson.lastIndexOf('}');
          if (first >= 0 && last > first) {
            const parsed = JSON.parse(cleanedJson.slice(first, last + 1)) as unknown;
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
              currentArgs = parsed as Record<string, unknown>;
            }
          }
        } catch {
          // 保留原参数交由后续验证处理
        }
      }
      let stepPassed = false;
      let lastReason = '';

      for (let attempt = 0; attempt <= MAX_RETRIES_PER_STEP; attempt += 1) {
        if (input.signal.aborted) {
          step.status = 'aborted';
          step.error = '用户已停止执行。';
          break;
        }

        let toolOutput: string | null = null;
        let toolSummary: string | undefined;
        let toolSources: readonly { title: string; url: string }[] | undefined;
        let toolError: string | null = null;
        let toolErrorCode: string | null = null;

        try {
          const res = await input.toolRegistry.execute(step.toolName, currentArgs, {
            signal: input.signal,
            timeoutMs: 10_000,
          });
          toolOutput = res.content;
          toolSummary = res.summary;
          toolSources = res.sources;
        } catch (error) {
          if (error instanceof ToolExecutionError) {
            toolError = error.message;
            toolErrorCode = error.code;
          } else {
            toolError = error instanceof Error ? redact(error.message) : '工具执行异常';
            toolErrorCode = 'upstream_error';
          }
        }

        const verdict = await verifyStepOutcome({
          step,
          toolOutput,
          toolError,
          toolErrorCode,
          complete: trackedComplete,
          signal: input.signal,
        });

        if (verdict.passed && toolOutput !== null) {
          step.status = 'succeeded';
          step.durationMs = Date.now() - (step.startedAt ?? Date.now());
          step.summary = step.autoWebSearch
            ? `已自主联网检索${toolSummary ? ` · ${toolSummary}` : ''}`
            : (toolSummary ?? '已完成');
          if (toolSources !== undefined && toolSources.length > 0) {
            step.sources = toolSources;
          }
          step.outputPreview = redact(toolOutput.slice(0, 180));
          stepFindings.push(`步骤「${step.title}」(${step.toolName}) 成功：\n${toolOutput}`);
          if (step.toolName === 'cost_summary') {
            const visual = extractCostVisualData(toolOutput);
            if (visual !== null) {
              trace.visualData = visual;
              trace.vizSpecs = buildCostVizSpecs(visual);
            }
          } else if (step.toolName === 'file_search') {
            const files = extractMediaFilesFromToolOutput(toolOutput);
            if (files.length > 0) {
              trace.mediaFiles = [...(trace.mediaFiles ?? []), ...files];
            }
          } else {
            const extraSpecs = buildExtraToolVizSpecs(step.toolName, toolOutput);
            if (extraSpecs.length > 0) {
              trace.vizSpecs = [...(trace.vizSpecs ?? []), ...extraSpecs];
            }
          }

          // JAI-02：web_search 完成后若摘要较简短且存在来源 URL，在步数预算内自动接力 web_fetch 深读 Top 1~2 网页
          if (
            step.toolName === 'web_search' &&
            webSearchMode !== 'off' &&
            input.toolRegistry.has('web_fetch') &&
            !trace.steps.some((s) => s.toolName === 'web_fetch') &&
            trace.steps.length < MAX_STEPS
          ) {
            const urls = selectDeepFetchUrls({
              userMessage: input.userMessage,
              searchOutput: toolOutput,
              sources: toolSources,
              maxUrls: Math.min(2, MAX_STEPS - trace.steps.length),
            });
            for (const url of urls) {
              if (trace.steps.length >= MAX_STEPS) break;
              const fetchArgs = { url };
              trace.steps.push({
                id: `step_${trace.steps.length + 1}`,
                title: '自动深读网页详情',
                toolName: 'web_fetch',
                args: fetchArgs,
                riskLevel: input.toolRegistry.getRiskLevel('web_fetch', fetchArgs),
                status: 'pending',
                retries: 0,
                autoWebSearch: true,
              });
            }
          }

          stepPassed = true;
          break;
        }

        lastReason = verdict.reason;
        if (verdict.retryable && attempt < MAX_RETRIES_PER_STEP) {
          step.retries = attempt + 1;
          if (verdict.revisedArgs !== undefined) {
            currentArgs = { ...currentArgs, ...verdict.revisedArgs };
          }
          continue;
        }
        break;
      }

      if (!stepPassed && step.status !== 'aborted') {
        step.status = 'failed';
        step.durationMs = Date.now() - (step.startedAt ?? Date.now());
        step.error = redact(lastReason || '步骤执行失败');
        step.summary = '失败';
        stepFindings.push(
          `步骤「${step.title}」(${step.toolName}) 失败（已重试 ${step.retries} 次）：${step.error}`,
        );
      }

      emit(trace);
    }

    // 4. 最终综合回答（使用主力模型）
    const hasFailures = trace.steps.some(
      (s) => s.status === 'failed' || s.status === 'rejected' || s.status === 'aborted',
    );
    const honestyNotes: string[] = [];
    if (hasFailures) {
      honestyNotes.push(
        '部分步骤失败、被拒绝或被中止。请严格基于成功步骤的结果如实回答，并诚实说明未完成步骤的卡点与原因，严禁编造成功结果。',
      );
    }
    if (planTruncated) {
      honestyNotes.push('本次规划已触发最多 5 步的上限截断，请在回答中如实提示。');
    }

    const assembled = assembleJaiContext({
      intent: intentRes.intent,
      baseSystemPrompt: input.baseSystemPrompt,
      persona: input.persona,
      memoryContext: input.memoryContext,
      projectId: input.projectId,
      tools: input.toolRegistry.list(),
      stepFindings,
      honestyInstruction: honestyNotes.length > 0 ? honestyNotes.join('\n') : null,
      contextWindowTokens: input.contextWindowTokens,
      maxOutputTokens: input.maxOutputTokens,
      history: input.history,
    });

    const finalRes = await trackedComplete({
      tier: 'primary',
      messages: assembled.messages.map((m) => ({
        role: m.role,
        content: typeof m.content === 'string' ? m.content : '',
      })),
      maxOutputTokens: input.maxOutputTokens,
      signal: input.signal,
      ...(input.onDelta === undefined ? {} : { onDelta: input.onDelta }),
    });

    trace.aborted = input.signal.aborted;
    trace.summary = buildTraceSummary(trace.steps, input.signal.aborted);
    emit(trace);

    const sanitizedContent = finalRes.content
      .replace(/<tool_?call\b[^>]*>[\s\S]*?<\/tool_?call>/gi, '')
      .trim();

    return {
      handled: true,
      content:
        sanitizedContent.length > 0
          ? sanitizedContent
          : '刚才这步没能拿到完整结果，你再发一次试试。',
      usage: aggregateUsage,
      usageSource: allUsageFromProvider ? 'provider' : 'estimated',
      costMicroCny: totalCostMicroCny,
      latencyMs: totalLatencyMs,
      providerRequestId: lastRequestId,
      finishReason: lastFinishReason,
      trace: cloneTrace(trace),
    };
  }
}

function extractMediaFilesFromToolOutput(toolOutput: string): JaiMediaFileItem[] {
  const inner = toolOutput
    .replace(/^<web-tool-result\b[^>]*>\n?/i, '')
    .replace(/\n?<\/web-tool-result>$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(inner) as {
      deviceName?: unknown;
      items?: unknown;
    };
    if (!Array.isArray(parsed.items)) return [];
    const deviceName = typeof parsed.deviceName === 'string' ? parsed.deviceName : undefined;
    const out: JaiMediaFileItem[] = [];
    for (const raw of parsed.items) {
      if (typeof raw !== 'object' || raw === null) continue;
      const item = raw as Record<string, unknown>;
      const fileId = typeof item.fileId === 'string' ? item.fileId : typeof item.file_id === 'string' ? item.file_id : '';
      const name = typeof item.name === 'string' ? item.name : '';
      if (!fileId || !name) continue;
      const rawKind = String(item.kind ?? 'doc');
      const kind: JaiMediaFileItem['kind'] =
        rawKind === 'video' || rawKind === 'audio' || rawKind === 'image' ? rawKind : 'doc';
      out.push({
        fileId,
        name,
        kind,
        mimeType: typeof item.mimeType === 'string' ? item.mimeType : typeof item.mime_type === 'string' ? item.mime_type : 'application/octet-stream',
        sizeBytes: Number(item.sizeBytes ?? item.size_bytes ?? 0) || 0,
        rootLabel: typeof item.rootLabel === 'string' ? item.rootLabel : typeof item.root_label === 'string' ? item.root_label : '电脑',
        ...(deviceName ? { deviceName } : {}),
        canDirectPlay: Boolean(item.canDirectPlay ?? item.can_direct_play ?? false),
        needsTranscode: Boolean(item.needsTranscode ?? item.needs_transcode ?? false),
        ...(typeof item.readable === 'boolean' ? { readable: item.readable } : {}),
        streamUrl: typeof item.streamUrl === 'string' ? item.streamUrl : typeof item.stream_url === 'string' ? item.stream_url : null,
        hlsUrl: typeof item.hlsUrl === 'string' ? item.hlsUrl : typeof item.hls_url === 'string' ? item.hls_url : null,
        previewUrl: typeof item.previewUrl === 'string' ? item.previewUrl : typeof item.preview_url === 'string' ? item.preview_url : null,
        expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : typeof item.expires_at === 'string' ? item.expires_at : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}
