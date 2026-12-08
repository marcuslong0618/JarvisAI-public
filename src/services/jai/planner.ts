import type { RecentTurnMessage } from './intentRouter';
import {
  jaiToolLabelFor,
  type JaiToolDefinition,
  type JaiToolRegistry,
} from './toolRegistry';
import {
  MAX_STEPS,
  type JaiCompletionFn,
  type JaiPlanStep,
} from './types';

/**
 * JAI-01：结构化 JSON 步骤规划器。
 *
 * - 硬上限：MAX_STEPS = 5（超出部分截断）；
 * - 风险等级完全忽略模型输出，强制由 toolRegistry.getRiskLevel() 绑定；
 * - 解析失败时优雅降级为 direct_chat，绝不阻断对话。
 */

export type PlanResult =
  | {
      ok: true;
      steps: JaiPlanStep[];
      truncated: boolean;
      usageCostMicroCny: number;
    }
  | {
      ok: false;
      fallbackToDirectChat: true;
      reason: string;
      usageCostMicroCny: number;
    };

export interface GeneratePlanParams {
  userMessage: string;
  tools: readonly JaiToolDefinition[];
  toolRegistry: JaiToolRegistry;
  complete: JaiCompletionFn;
  signal: AbortSignal;
  projectId?: string | null;
  memoryContext?: string | null;
  recentHistory?: readonly RecentTurnMessage[];
}

interface RawPlanStep {
  title?: unknown;
  toolName?: unknown;
  args?: unknown;
}

const COST_USAGE_FALLBACK_PATTERN =
  /(token|用量|消耗|账单|花了多少|用了多少|成本|费用|预算|cost\s*summary|spending|budget\s*status)/i;
const PC_BRIDGE_FALLBACK_PATTERN =
  /(电脑|桌面|工作台).*(状态|进度|运行|项目|分支)|pc\s*bridge/i;
const MARKET_FALLBACK_PATTERN =
  /(股价|股票|市值|汇率|金价|黄金|比特币|btc|以太坊|eth|solana|纳斯达克|标普500|恒生指数|上证指数|苹果|英伟达|特斯拉|腾讯|茅台)/i;
const WEATHER_FALLBACK_PATTERN = /(天气|气温|预报|下雨|降雪)/i;
const CALC_FALLBACK_PATTERN =
  /(房贷|等额本息|月供|复利|定投|年化收益|换算|^\s*计算\s*[\d(])/i;
const FILE_SEARCH_FALLBACK_PATTERN =
  /((电脑|mac|桌面).*(找|搜|查|列|看|播放|打开|读).*(文件|视频|电影|音频|音乐|图片|照片|文档|pdf|资料|目录))|((找|搜|查|查找|列出|列出来|查看|看看|读取|播放|打开).*(电脑|mac|桌面).*(文件|视频|电影|音频|音乐|图片|照片|文档|pdf|资料|目录))|(在线看|在线播放|流式播放)|(找一下.*(视频|电影|文件))/i;
const CLEANUP_SCAN_FALLBACK_PATTERN =
  /(扫描|清理|清一下).*(电脑|mac)?.*(垃圾|缓存|安装包|临时文件)/i;
const DOWNLOAD_FALLBACK_PATTERN = /https?:\/\/[^\s]+/i;
const INSTALL_FALLBACK_PATTERN =
  /(在\s*(mac|电脑)\s*上?(?:安装|装一下|装)\s*([a-z0-9@._+-]{1,64}))|(brew\s+install\s+([a-z0-9@._+-]{1,64}))/i;

function stripThinkingAndFences(raw: string): string {
  // 1. 剥离 <think>...</think> 思考块（含多个或大小写变体）
  const withoutThink = raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .trim();
  // 2. 剥离 Markdown 代码围栏 ```json ... ```
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(withoutThink);
  const unfenced = (fenceMatch?.[1] ?? withoutThink)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  // 3. 提取首尾 { ... } 区间
  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return unfenced.slice(firstBrace, lastBrace + 1);
  }
  return unfenced;
}

function parsePlanSteps(raw: string): RawPlanStep[] | null {
  const cleaned = stripThinkingAndFences(raw);
  try {
    const parsed = JSON.parse(cleaned) as { steps?: unknown };
    if (Array.isArray(parsed.steps)) {
      return parsed.steps as RawPlanStep[];
    }
  } catch {
    const match = /\{[\s\S]*"steps"\s*:\s*\[[\s\S]*\][\s\S]*\}/.exec(cleaned);
    if (match !== null) {
      try {
        const parsed = JSON.parse(match[0]) as { steps?: unknown };
        if (Array.isArray(parsed.steps)) {
          return parsed.steps as RawPlanStep[];
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractFollowupSubject(userMessage: string): string {
  return userMessage
    .trim()
    .replace(/^(?:请帮我|帮我|麻烦|请|那|再)?(?:查一下|查下|查一查|查|看看|看下|看|换成|换|改成|改|问一下|问)\s*/i, '')
    .replace(/(?:的|呢|吗|吧|啊|呀|天气|气温|预报|行情|股价)+$/i, '')
    .trim();
}

function isPreviousWeatherContext(recentHistory?: readonly RecentTurnMessage[]): boolean {
  if (!recentHistory || recentHistory.length === 0) return false;
  const lastUser = [...recentHistory].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastAssistant = [...recentHistory].reverse().find((m) => m.role === 'assistant')?.content ?? '';
  return (
    WEATHER_FALLBACK_PATTERN.test(lastUser) ||
    /实时天气|未来\s*7\s*天|天气预报|体感\s*\/\s*湿度/.test(lastAssistant)
  );
}

function isPreviousMarketContext(recentHistory?: readonly RecentTurnMessage[]): boolean {
  if (!recentHistory || recentHistory.length === 0) return false;
  const lastUser = [...recentHistory].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastAssistant = [...recentHistory].reverse().find((m) => m.role === 'assistant')?.content ?? '';
  return (
    MARKET_FALLBACK_PATTERN.test(lastUser) ||
    /实时行情|涨跌幅|开盘|收盘/.test(lastAssistant)
  );
}

function buildDeterministicFallbackPlan(
  userMessage: string,
  toolRegistry: JaiToolRegistry,
  recentHistory?: readonly RecentTurnMessage[],
): JaiPlanStep[] | null {
  if (COST_USAGE_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('cost_summary')) {
    const range: 'today' | 'month' | 'all' = /(本月|这个月|当月|月度|month)/i.test(userMessage)
      ? 'month'
      : /(全部|累计|总共|所有|历史|all)/i.test(userMessage)
        ? 'all'
        : 'today';
    const args = { range };
    return [
      {
        id: 'step_1',
        title: '查询成本与用量',
        toolName: 'cost_summary',
        args,
        riskLevel: toolRegistry.getRiskLevel('cost_summary', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (PC_BRIDGE_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('pc_bridge_status')) {
    const args = {};
    return [
      {
        id: 'step_1',
        title: '查询电脑工作台状态',
        toolName: 'pc_bridge_status',
        args,
        riskLevel: toolRegistry.getRiskLevel('pc_bridge_status', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (FILE_SEARCH_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('file_search')) {
    const kind = /(视频|电影|片|mp4|mov)/i.test(userMessage)
      ? 'video'
      : /(音频|音乐|歌|mp3|m4a)/i.test(userMessage)
        ? 'audio'
        : /(图片|照片|截图|png|jpg)/i.test(userMessage)
          ? 'image'
          : /(文档|pdf|代码|markdown|txt)/i.test(userMessage)
            ? 'doc'
            : 'all';
    const cleanedQuery = userMessage
      .replace(/^(?:帮我在|在|帮我|请)?(?:电脑|mac|桌面)(?:上|里|端)?(?:找一下|找|搜一下|搜|查一下|查找|查|列出|列出来|在线看|播放|打开)\s*/i, '')
      .replace(/(?:这个|那个)?(?:视频|电影|文件|音频|图片|文档)$/i, '')
      .trim();
    const isBroadListRequest =
      cleanedQuery.length === 0 ||
      /(测试|列出|列出来|功能|全部|所有|大文件|MB|GB|有哪些|看看有什么)/i.test(cleanedQuery) ||
      (cleanedQuery.length > 16 && !/[A-Za-z0-9._-]{2,}/.test(cleanedQuery));
    const args = { query: isBroadListRequest ? '' : cleanedQuery, kind, limit: 10 };
    return [
      {
        id: 'step_1',
        title: '检索电脑文件与流媒体',
        toolName: 'file_search',
        args,
        riskLevel: toolRegistry.getRiskLevel('file_search', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (CLEANUP_SCAN_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('cleanup_scan')) {
    const args = { minAgeDays: 30 };
    return [
      {
        id: 'step_1',
        title: '扫描电脑可清理文件',
        toolName: 'cleanup_scan',
        args,
        riskLevel: toolRegistry.getRiskLevel('cleanup_scan', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (/下载/i.test(userMessage) && DOWNLOAD_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('download_file')) {
    const urlMatch = DOWNLOAD_FALLBACK_PATTERN.exec(userMessage);
    if (urlMatch?.[0]) {
      const args = { url: urlMatch[0] };
      return [
        {
          id: 'step_1',
          title: '下载文件到电脑',
          toolName: 'download_file',
          args,
          riskLevel: toolRegistry.getRiskLevel('download_file', args),
          status: 'pending',
          retries: 0,
        },
      ];
    }
  }

  if (INSTALL_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('install_software')) {
    const m = INSTALL_FALLBACK_PATTERN.exec(userMessage);
    const pkg = (m?.[2] ?? m?.[4] ?? '').trim().toLowerCase();
    if (pkg) {
      const args = { package: pkg };
      return [
        {
          id: 'step_1',
          title: `安装软件 (brew install ${pkg})`,
          toolName: 'install_software',
          args,
          riskLevel: toolRegistry.getRiskLevel('install_software', args),
          status: 'pending',
          retries: 0,
        },
      ];
    }
  }

  if (MARKET_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('market_quote')) {
    const range = /(月|30天|1mo|近期走势)/i.test(userMessage) ? '1mo' : '5d';
    const args = { query: userMessage.trim(), range };
    return [
      {
        id: 'step_1',
        title: '查询实时行情',
        toolName: 'market_quote',
        args,
        riskLevel: toolRegistry.getRiskLevel('market_quote', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (
    (WEATHER_FALLBACK_PATTERN.test(userMessage) || isPreviousWeatherContext(recentHistory)) &&
    toolRegistry.has('weather_forecast')
  ) {
    const cityMatch = /([\u4e00-\u9fa5]{2,8}|[A-Za-z]{2,20})(?:的)?(?:今天|今日|明天|未来|最近)?(?:天气|气温|预报)/.exec(
      userMessage,
    );
    const rawCity =
      cityMatch?.[1]?.replace(/^(今天|今日|明天|现在|查询|查一下|查下|查)/, '').trim() ||
      extractFollowupSubject(userMessage);
    const city = rawCity && rawCity.length > 0 ? rawCity : '北京';
    const args = { city };
    return [
      {
        id: 'step_1',
        title: `查询${city}天气预报`,
        toolName: 'weather_forecast',
        args,
        riskLevel: toolRegistry.getRiskLevel('weather_forecast', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (isPreviousMarketContext(recentHistory) && toolRegistry.has('market_quote')) {
    const query = extractFollowupSubject(userMessage) || userMessage.trim();
    const range = /(月|30天|1mo|近期走势)/i.test(userMessage) ? '1mo' : '5d';
    const args = { query, range };
    return [
      {
        id: 'step_1',
        title: '查询实时行情',
        toolName: 'market_quote',
        args,
        riskLevel: toolRegistry.getRiskLevel('market_quote', args),
        status: 'pending',
        retries: 0,
      },
    ];
  }

  if (CALC_FALLBACK_PATTERN.test(userMessage) && toolRegistry.has('smart_calc')) {
    const exprMatch = /([\d\s+\-*/%^().]{3,})/.exec(userMessage);
    if (/房贷|等额本息|月供/.test(userMessage)) {
      const wanMatch = /(\d+(?:\.\d+)?)\s*万/.exec(userMessage);
      const rateMatch = /(\d+(?:\.\d+)?)\s*%/.exec(userMessage);
      const yearMatch = /(\d+)\s*年/.exec(userMessage);
      const args = {
        mode: 'mortgage',
        principalWan: wanMatch ? Number(wanMatch[1]) : 100,
        annualRatePct: rateMatch ? Number(rateMatch[1]) : 3.5,
        years: yearMatch ? Number(yearMatch[1]) : 30,
      };
      return [
        {
          id: 'step_1',
          title: '房贷月供与期限对比计算',
          toolName: 'smart_calc',
          args,
          riskLevel: toolRegistry.getRiskLevel('smart_calc', args),
          status: 'pending',
          retries: 0,
        },
      ];
    }
    if (exprMatch !== null && /[\d]/.test(exprMatch[1] ?? '')) {
      const args = { mode: 'expression', expression: exprMatch[1]!.trim() };
      return [
        {
          id: 'step_1',
          title: '本地精确计算',
          toolName: 'smart_calc',
          args,
          riskLevel: toolRegistry.getRiskLevel('smart_calc', args),
          status: 'pending',
          retries: 0,
        },
      ];
    }
  }

  return null;
}

export async function generatePlan(
  params: GeneratePlanParams,
): Promise<PlanResult> {
  if (params.signal.aborted) {
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '规划已取消。',
      usageCostMicroCny: 0,
    };
  }

  const toolCatalog = params.tools
    .map(
      (tool) =>
        `- ${tool.name}（${tool.label}，参数白名单：[${tool.allowedArgKeys.join(', ')}]，必填：[${tool.requiredArgKeys.join(', ')}]）：${tool.description}`,
    )
    .join('\n');

  const systemPrompt = [
    '你是 Jarvis 任务规划器。请根据用户需求输出最多 5 步的 JSON 执行计划，不要输出解释文字。',
    '输出格式：{"steps":[{"title":"简短中文步骤名","toolName":"工具名","args":{...}}]}',
    '可用工具：',
    toolCatalog,
    params.projectId
      ? `当前绑定项目 ID：${params.projectId}（如需派发远程任务可作为 projectId）。`
      : '',
    params.memoryContext && params.memoryContext.trim().length > 0
      ? `已知用户记忆上下文（可直接用于参数，禁止在 args 中写 {{...}} 占位符）：\n${params.memoryContext.trim().slice(0, 600)}`
      : '',
    '规则：只使用上述工具名与白名单参数，所有参数值必须是具体值，严禁输出 {{...}} 等占位符；如果不需要工具，返回 {"steps":[]}。',
  ]
    .filter((line) => line.length > 0)
    .join('\n');

  const contextMessages = (params.recentHistory ?? [])
    .slice(-4)
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 240),
    }));

  let response;
  try {
    response = await params.complete({
      tier: 'primary',
      maxOutputTokens: 512,
      temperature: 0.1,
      signal: params.signal,
      messages: [
        { role: 'system', content: systemPrompt },
        ...contextMessages,
        { role: 'user', content: params.userMessage },
      ],
    });
  } catch (error) {
    const fallbackSteps = buildDeterministicFallbackPlan(
      params.userMessage,
      params.toolRegistry,
      params.recentHistory,
    );
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: 0,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: error instanceof Error ? error.message : '规划请求失败',
      usageCostMicroCny: 0,
    };
  }

  const rawSteps = parsePlanSteps(response.content);
  if (rawSteps === null || rawSteps.length === 0) {
    const fallbackSteps = buildDeterministicFallbackPlan(
      params.userMessage,
      params.toolRegistry,
      params.recentHistory,
    );
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: response.costMicroCny,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '未生成有效的结构化执行步骤，已降级为直接对话。',
      usageCostMicroCny: response.costMicroCny,
    };
  }

  const validRaw = rawSteps.filter((item) => {
    if (typeof item !== 'object' || item === null) return false;
    return typeof item.toolName === 'string' && params.toolRegistry.has(item.toolName.trim());
  });

  if (validRaw.length === 0) {
    const fallbackSteps = buildDeterministicFallbackPlan(
      params.userMessage,
      params.toolRegistry,
      params.recentHistory,
    );
    if (fallbackSteps !== null) {
      return {
        ok: true,
        steps: fallbackSteps,
        truncated: false,
        usageCostMicroCny: response.costMicroCny,
      };
    }
    return {
      ok: false,
      fallbackToDirectChat: true,
      reason: '规划步骤未命中可用工具，已降级为直接对话。',
      usageCostMicroCny: response.costMicroCny,
    };
  }

  const truncated = validRaw.length > MAX_STEPS;
  const bounded = validRaw.slice(0, MAX_STEPS);

  const steps: JaiPlanStep[] = bounded.map((item, index) => {
    const toolName = String(item.toolName).trim();
    const args =
      typeof item.args === 'object' && item.args !== null && !Array.isArray(item.args)
        ? (item.args as Record<string, unknown>)
        : {};
    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim()
        : jaiToolLabelFor(toolName);

    // 红线：风险等级强制由代码侧 toolRegistry 绑定，忽略模型可能伪造的任何字段。
    const riskLevel = params.toolRegistry.getRiskLevel(toolName, args);

    return {
      id: `step_${index + 1}`,
      title,
      toolName,
      args,
      riskLevel,
      status: 'pending',
      retries: 0,
    };
  });

  return {
    ok: true,
    steps,
    truncated,
    usageCostMicroCny: response.costMicroCny,
  };
}
