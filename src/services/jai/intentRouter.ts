import type { IntentCategory, JaiCompletionFn, WebSearchMode } from './types';

/**
 * JAI-01：三类意图分流器（规则优先 + 轻量模型兜底）。
 *
 * 规则命中的简单闲聊/问答直接返回 `direct_chat`（confident: true），
 * 零额外模型调用、零额外 Token 消耗。
 */

export interface RuleClassification {
  intent: IntentCategory;
  confident: boolean;
  autoWebSearch?: boolean;
}

const COST_PATTERN =
  /(token|用量|消耗|账单|花了多少|用了多少|成本|费用|预算|cost\s*summary|spending|budget\s*status)/i;

const CALC_PATTERN =
  /(房贷|等额本息|月供|复利|定投|年化收益|换算|多少(公里|英里|磅|公斤|华氏|摄氏|GB|MB)|^\s*计算\s*[\d(])/i;
const MARKET_PATTERN =
  /(股价|股票|市值|汇率|金价|黄金|比特币|btc|以太坊|eth|solana|纳斯达克|标普500|恒生指数|上证指数|苹果|英伟达|特斯拉|腾讯|茅台)/i;
const WEATHER_PATTERN = /(天气|气温|预报|下雨|降雪|穿衣)/i;

const FILE_MEDIA_PATTERN =
  /((电脑|mac|桌面).*(找|搜|查|列|看|播放|打开|读).*(文件|视频|电影|音频|音乐|图片|照片|文档|pdf|资料|目录))|((找|搜|查|查找|列出|列出来|查看|看看|读取|播放|打开).*(电脑|mac|桌面).*(文件|视频|电影|音频|音乐|图片|照片|文档|pdf|资料|目录))|(在线看|在线播放|流式播放)|(找一下.*(视频|电影|文件))/i;
const CLEANUP_PATTERN =
  /(扫描|清理|清一下|删掉).*(电脑|mac)?.*(垃圾|缓存|安装包|临时文件)/i;
const DOWNLOAD_TO_MAC_PATTERN =
  /((让|帮我用)?(电脑|mac)?.*下载\s*https?:\/\/)|(下载这个(文件|链接|包)\s*https?:\/\/)/i;
const INSTALL_MAC_PATTERN =
  /(在\s*(mac|电脑)\s*上?(安装|装一下|装)|(用|通过)\s*brew\s*(安装|装))/i;

const NON_WEB_PLAN_PATTERNS: readonly RegExp[] = [
  COST_PATTERN,
  CALC_PATTERN,
  FILE_MEDIA_PATTERN,
  CLEANUP_PATTERN,
  DOWNLOAD_TO_MAC_PATTERN,
  INSTALL_MAC_PATTERN,
  /(电脑|桌面|工作台).*(状态|进度|运行|项目|分支)/i,
  /pc\s*bridge/i,
  /(远程|派发|让电脑).*(执行|运行|处理|跑)/i,
  /先.{1,25}(再|然后).{1,25}/,
];

const AUTO_WEB_SEARCH_PATTERNS: readonly RegExp[] = [
  /(今天|今日|昨天|最新|今年|刚刚|刚发布|新闻|热点|天气|气温|股价|股票|市值|汇率|油价|金价|价格|行情|比分|赛程|排名|发布会|最近(发生|有什么|新闻|动态|消息))/i,
  /\b(latest|today|news|weather|stock|price)\b/i,
  /(联网|上网)(搜|查|找)/i,
  /(搜一下|搜索一下|查一下最新|最新消息|实时)/i,
  /(读取|打开|抓取|总结)(这个|以下)?网页/i,
  /https?:\/\/[^\s]+/i,
];

const MEMORY_QA_PATTERNS: readonly RegExp[] = [
  /(你|还)?记得(我|之前|上次|那件事|吗)/i,
  /我之前(说过|提过|告诉过)/i,
  /(查|搜|找)(一下)?(我的)?记忆/i,
  /(帮我|请)?记住(这个|一下|：|:)/i,
  /(写入|保存|记录)到?记忆/i,
  /\b(remember\s+that|what\s+did\s+i\s+say|search\s+memor)/i,
];

const SIMPLE_DIRECT_CHAT_PATTERNS: readonly RegExp[] = [
  /^(你好|您好|嗨|哈喽|早上好|晚上好|谢谢|感谢|再见|拜拜|hi|hello|hey|thanks|ok|好的)[！!。.,，?\s]*$/i,
  /^(什么是|解释一下|翻译|写一个|写段|帮我改写|总结一下这段话)/i,
];

const AMBIGUOUS_ACTION_HINTS =
  /(帮我|请|能否|可以|分析|对比|规划|调查|检查|核实|汇总|整理)/;

const SHORT_FOLLOWUP_PATTERN =
  /(电脑|手机|分别|具体|详细|展开|对比|还有|呢|多少|哪个|哪些)|^(查|看|看看|换|换成|改|改成|搜|问|算|那|再)|[的呢吗]$/;

export interface RecentTurnMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ClassifyIntentOptions {
  previousTurnUsedTools?: boolean;
  recentHistory?: readonly RecentTurnMessage[];
  webSearchMode?: WebSearchMode;
}

function inferRecentToolContext(recentHistory?: readonly RecentTurnMessage[]): {
  usedTools: boolean;
  toolHint: ReturnType<typeof suggestDeterministicTool>;
} {
  if (!recentHistory || recentHistory.length === 0) {
    return { usedTools: false, toolHint: null };
  }
  const lastUser = [...recentHistory].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastAssistant = [...recentHistory].reverse().find((m) => m.role === 'assistant')?.content ?? '';
  const fromUser = lastUser ? suggestDeterministicTool(lastUser) : null;
  if (fromUser !== null) {
    return { usedTools: true, toolHint: fromUser };
  }
  if (/实时天气|未来\s*7\s*天|天气预报|体感\s*\/\s*湿度/.test(lastAssistant)) {
    return { usedTools: true, toolHint: 'weather_forecast' };
  }
  if (/实时行情|涨跌幅|开盘|收盘/.test(lastAssistant)) {
    return { usedTools: true, toolHint: 'market_quote' };
  }
  if (/已自主联网检索|来源：https?:\/\//.test(lastAssistant)) {
    return { usedTools: true, toolHint: 'web_search' };
  }
  return { usedTools: false, toolHint: null };
}

export function needsAutoWebSearch(userMessage: string): boolean {
  const text = userMessage.trim();
  if (text.length === 0) return false;
  if (COST_PATTERN.test(text)) return false;
  if (MEMORY_QA_PATTERNS.some((p) => p.test(text))) return false;
  return AUTO_WEB_SEARCH_PATTERNS.some((p) => p.test(text));
}

export function suggestDeterministicTool(
  userMessage: string,
):
  | 'market_quote'
  | 'weather_forecast'
  | 'smart_calc'
  | 'cost_summary'
  | 'pc_bridge_status'
  | 'file_search'
  | 'cleanup_scan'
  | 'download_file'
  | 'install_software'
  | 'web_search'
  | null {
  const text = userMessage.trim();
  if (text.length === 0) return null;
  if (COST_PATTERN.test(text)) return 'cost_summary';
  if (CALC_PATTERN.test(text)) return 'smart_calc';
  if (FILE_MEDIA_PATTERN.test(text)) return 'file_search';
  if (CLEANUP_PATTERN.test(text)) return 'cleanup_scan';
  if (DOWNLOAD_TO_MAC_PATTERN.test(text)) return 'download_file';
  if (INSTALL_MAC_PATTERN.test(text)) return 'install_software';
  if (MARKET_PATTERN.test(text)) return 'market_quote';
  if (WEATHER_PATTERN.test(text)) return 'weather_forecast';
  if (/(电脑|桌面|工作台).*(状态|进度|运行|项目|分支)|pc\s*bridge/i.test(text)) {
    return 'pc_bridge_status';
  }
  if (needsAutoWebSearch(text)) return 'web_search';
  return null;
}

export function classifyIntentByRules(
  userMessage: string,
  options?: ClassifyIntentOptions,
): RuleClassification {
  const text = userMessage.trim();
  if (text.length === 0) {
    return { intent: 'direct_chat', confident: true };
  }

  const mode: WebSearchMode = options?.webSearchMode ?? 'auto';
  if (mode === 'on') {
    return { intent: 'plan_and_act', confident: true, autoWebSearch: true };
  }

  for (const pattern of NON_WEB_PLAN_PATTERNS) {
    if (pattern.test(text)) {
      return { intent: 'plan_and_act', confident: true };
    }
  }

  for (const pattern of MEMORY_QA_PATTERNS) {
    if (pattern.test(text)) {
      return { intent: 'memory_qa', confident: true };
    }
  }

  if (mode === 'auto' && needsAutoWebSearch(text)) {
    return { intent: 'plan_and_act', confident: true, autoWebSearch: true };
  }

  if (mode === 'off' && needsAutoWebSearch(text)) {
    return { intent: 'direct_chat', confident: true };
  }

  // 短追问承接上下文：上一轮刚执行过工具时，避免追问「电脑呢」「查金华的」「详细呢」退回 direct_chat。
  const recentCtx = inferRecentToolContext(options?.recentHistory);
  const hasToolContext = options?.previousTurnUsedTools === true || recentCtx.usedTools;
  const isSimpleDirectChat = SIMPLE_DIRECT_CHAT_PATTERNS.some((p) => p.test(text));
  if (
    hasToolContext &&
    !isSimpleDirectChat &&
    text.length <= 24 &&
    SHORT_FOLLOWUP_PATTERN.test(text)
  ) {
    const needsWeb =
      mode === 'auto' &&
      (recentCtx.toolHint === 'weather_forecast' ||
        recentCtx.toolHint === 'market_quote' ||
        recentCtx.toolHint === 'web_search');
    return {
      intent: 'plan_and_act',
      confident: true,
      ...(needsWeb ? { autoWebSearch: true } : {}),
    };
  }

  for (const pattern of SIMPLE_DIRECT_CHAT_PATTERNS) {
    if (pattern.test(text)) {
      return { intent: 'direct_chat', confident: true };
    }
  }

  // 短句且没有任何动作/工具提示，直接按 direct_chat 放行，节省快模型调用。
  if (text.length <= 24 && !AMBIGUOUS_ACTION_HINTS.test(text)) {
    return { intent: 'direct_chat', confident: true };
  }

  // 长/模糊请求若不含工具/动作词，也直接放行；含动作提示词则交给轻量模型判别。
  if (!AMBIGUOUS_ACTION_HINTS.test(text)) {
    return { intent: 'direct_chat', confident: true };
  }

  return { intent: 'direct_chat', confident: false };
}

export interface RouteIntentParams {
  userMessage: string;
  previousTurnUsedTools?: boolean;
  recentHistory?: readonly RecentTurnMessage[];
  webSearchMode?: WebSearchMode;
  complete?: JaiCompletionFn;
  signal: AbortSignal;
}

export interface RouteIntentResult {
  intent: IntentCategory;
  source: 'rule' | 'fast_model' | 'fallback';
  autoWebSearch?: boolean;
}

const VALID_INTENTS: ReadonlySet<string> = new Set([
  'direct_chat',
  'memory_qa',
  'plan_and_act',
]);

function parseIntentJson(raw: string): IntentCategory | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as { intent?: unknown };
    if (typeof parsed.intent === 'string' && VALID_INTENTS.has(parsed.intent)) {
      return parsed.intent as IntentCategory;
    }
  } catch {
    // 正则兜底提取 JSON 对象
    const match = /\{[\s\S]*?"intent"\s*:\s*"(direct_chat|memory_qa|plan_and_act)"[\s\S]*?\}/.exec(
      cleaned,
    );
    if (match?.[1] !== undefined && VALID_INTENTS.has(match[1])) {
      return match[1] as IntentCategory;
    }
  }
  return null;
}

export async function routeIntent(
  params: RouteIntentParams,
): Promise<RouteIntentResult> {
  if (params.signal.aborted) {
    return { intent: 'direct_chat', source: 'fallback' };
  }

  const rule = classifyIntentByRules(params.userMessage, {
    previousTurnUsedTools: params.previousTurnUsedTools,
    recentHistory: params.recentHistory,
    webSearchMode: params.webSearchMode,
  });
  if (rule.confident) {
    return {
      intent: rule.intent,
      source: 'rule',
      ...(rule.autoWebSearch ? { autoWebSearch: true } : {}),
    };
  }

  if (params.complete === undefined) {
    return { intent: 'direct_chat', source: 'fallback' };
  }

  const contextMessages = (params.recentHistory ?? [])
    .slice(-4)
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 240),
    }));

  try {
    const response = await params.complete({
      tier: 'fast',
      maxOutputTokens: 64,
      temperature: 0,
      signal: params.signal,
      messages: [
        {
          role: 'system',
          content: [
            '你是意图路由器，只输出严格 JSON：{"intent":"direct_chat"|"memory_qa"|"plan_and_act"}。',
            '- direct_chat：普通问答、闲聊、翻译、写作、代码解释，无需调用工具或查记忆。',
            '- memory_qa：需要检索或写入用户长期记忆。',
            '- plan_and_act：需要联网搜索、查天气/行情、读网页、查成本、查电脑工作台状态或派发远程任务（含结合上文的短追问，如切换城市/股票/追问详情）。',
          ].join('\n'),
        },
        ...contextMessages,
        {
          role: 'user',
          content: params.userMessage,
        },
      ],
    });
    const parsed = parseIntentJson(response.content);
    if (parsed !== null) {
      return { intent: parsed, source: 'fast_model' };
    }
    return { intent: 'direct_chat', source: 'fallback' };
  } catch {
    return { intent: 'direct_chat', source: 'fallback' };
  }
}
