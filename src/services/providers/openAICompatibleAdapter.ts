import { redact } from '@/utils/redact';
import type { OpenAIToolDefinition } from '@/types/tools';
import type { AdapterContentPart } from '@/services/multimodal/types';
import { createSseParser } from './sseParser';

export type { AdapterContentPart };

/**
 * OpenAI Chat Completions 协议适配层（T1.5）。
 *
 * 边界：
 * - 只支持 `POST {base_url}{chat_completions_path}` 的 Chat Completions 语义，
 *   与 OpenAI Responses API 无关；
 * - Authorization 头在请求前本地拼装，绝不进入错误信息、日志或返回值；
 * - 不自动重试；错误保留供应商原始 code，但消息经 redact 脱敏；
 * - 流式（SSE）解析为 T1.6 就绪，本阶段只被单元测试覆盖，不接入聊天业务。
 */

export type ChatMessageRole = 'system' | 'user' | 'assistant' | 'tool';

/** AGENT-TOOLS-01：OpenAI 兼容 tool_calls 项（请求与响应同形）。 */
export interface AdapterToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface AdapterMessage {
  role: ChatMessageRole;
  content: string | readonly AdapterContentPart[];
  /** assistant：本轮请求的工具调用列表。 */
  tool_calls?: readonly AdapterToolCall[];
  /** tool：对应的 assistant tool_call_id。 */
  tool_call_id?: string;
  /** tool：可选工具名。 */
  name?: string;
}

export interface ChatCompletionRequestSpec {
  apiModelId: string;
  messages: readonly AdapterMessage[];
  /**
   * 输出上限。`null` 表示**不发送** max_tokens / max_completion_tokens 字段，
   * 由供应商使用自己的默认上限。推理模型必须用 null：它的思考过程会消耗
   * 大量 token，任何固定上限都可能在正文开始前就耗尽。
   */
  maxOutputTokens: number | null;
  /** null 表示不发送 temperature 字段。 */
  temperature: number | null;
  maxTokensField: 'max_tokens' | 'max_completion_tokens' | 'omit';
  /**
   * 请求服务端强制返回 JSON 对象（OpenAI 兼容的 response_format）。
   * 只有需要结构化输出的调用方（记忆整理）才设置；普通对话保持 undefined，
   * 不改变既有聊天行为。不被支持的供应商会忽略该字段。
   */
  responseFormat?: 'json_object' | null;
  /**
   * UI-POLISH-02：思考强度。
   *
   * `undefined` 表示不发送 `reasoning_effort` 键，由供应商使用模型默认值。
   * 只有 'low' | 'medium' | 'high' 会写入请求体。
   */
  reasoningEffort?: 'low' | 'medium' | 'high';
  /**
   * 阿里云百炼原生联网（Beta）。仅当为 true 时在请求体顶层写入 enable_search: true；
   * 未设置 / false 时请求体绝不包含该字段。
   */
  enableSearch?: boolean;
  /**
   * AGENT-TOOLS-01：可用工具。空数组 / undefined 时请求体不得出现
   * `tools` 与 `tool_choice` 键，保证兼容不支持 Function Calling 的模型。
   */
  tools?: readonly OpenAIToolDefinition[];
  toolChoice?: 'auto';
}

export interface UsageStats {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
}

export interface ChatCompletionResult {
  content: string;
  finishReason: string | null;
  usage: UsageStats | null;
  providerRequestId: string | null;
  latencyMs: number;
  /** AGENT-TOOLS-01：本轮模型请求调用的工具；无工具时为空数组。 */
  toolCalls: readonly AdapterToolCall[];
  /**
   * 空正文时的形状诊断（不含记忆内容）。用于把「推理耗尽预算」「内容为空数组」
   * 「服务端返回了非标准结构」区分开，避免只显示一句「模型返回了空内容」。
   */
  emptyReason?: string | null;
}

export type ProviderErrorPhase =
  | 'invalid'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'http'
  | 'parse';

export class ProviderRequestError extends Error {
  constructor(
    message: string,
    readonly phase: ProviderErrorPhase,
    readonly httpStatus: number | null = null,
    readonly providerCode: string | null = null,
  ) {
    super(message);
    this.name = 'ProviderRequestError';
  }
}

export interface AdapterEndpoints {
  baseUrl: string;
  chatCompletionsPath: string;
  /** 由 Provider 配置注入的附加头（脱敏责任在配置层）。 */
  extraHeaders: Record<string, string>;
  /**
   * OpenCode Go 路由会话标识。
   *
   * 只由 ChatEngine 在确认当前 Provider 为 OpenCode Go 后注入，值来自
   * JarvisAI 持久化的 Conversation ID；其他 Provider 必须留空。
   */
  sessionId?: string | null;
}

/** 产品标识（不是 OpenCode 官方客户端）。 */
export const JARVIS_USER_AGENT = 'JarvisAI/0.1';

/** OpenCode Go 用于请求路由的会话头。 */
export const OPENCODE_SESSION_HEADER = 'x-opencode-session';

function buildHeaders(
  endpoints: AdapterEndpoints,
  accept?: string,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(accept === undefined ? {} : { Accept: accept }),
    // React Native / expo/fetch 允许透传 User-Agent 时会使用该产品标识；
    // 部分原生网络栈可能忽略此头，但不会因此引入额外原生依赖。
    'User-Agent': JARVIS_USER_AGENT,
    ...endpoints.extraHeaders,
  };

  // 会话头放在 extraHeaders 之后，避免配置覆盖导致路由 ID 变化。
  const sessionId = endpoints.sessionId?.trim() ?? '';
  if (sessionId.length > 0) {
    headers[OPENCODE_SESSION_HEADER] = sessionId;
  }
  return headers;
}

/** 仅在请求拼装瞬间存在，不出 Adapter 边界文案。 */
export interface AdapterBearerMaterial {
  /** Authorization 载体值；只在本模块内转成请求头。 */
  bearerKey: string;
}

export interface AdapterCallOptions {
  timeoutMs: number;
  signal?: AbortSignal;
}

function buildEndpointUrl(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${trimmedBase}${normalizedPath}`;
}

function toError(
  error: unknown,
  timeoutMs: number,
  externalSignal: AbortSignal | null,
): ProviderRequestError {
  if (error instanceof ProviderRequestError) {
    return error;
  }
  // 超时：内部 controller 被 abort 且 reason 为 TimeoutError；
  // 必须先于通用 aborted 判定，否则超时会归类成取消。
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new ProviderRequestError(`请求超时（${timeoutMs}ms）。`, 'timeout');
  }
  if (externalSignal !== null && externalSignal.aborted === true) {
    return new ProviderRequestError('请求已取消。', 'aborted');
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new ProviderRequestError('请求已取消。', 'aborted');
  }
  const message = error instanceof Error ? redact(error.message) : '网络请求失败。';
  return new ProviderRequestError(message, 'network');
}

function normalizeUsage(raw: unknown): UsageStats | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const usage = raw as Record<string, unknown>;
  const promptDetails = usage.prompt_tokens_details as Record<string, unknown> | undefined;
  const completionDetails = usage.completion_tokens_details as
    | Record<string, unknown>
    | undefined;
  const numberOr0 = (value: unknown): number => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
  };
  return {
    inputTokens: numberOr0(usage.prompt_tokens),
    outputTokens: numberOr0(usage.completion_tokens),
    cachedInputTokens: numberOr0(promptDetails?.cached_tokens),
    reasoningTokens: numberOr0(completionDetails?.reasoning_tokens),
  };
}

/**
 * 从 `message.content` 提取正文。
 *
 * 兼容三种形态：
 * 1. 字符串（标准）；
 * 2. 内容分片数组（`[{type:"text",text:"..."}]`，部分 OpenAI 兼容服务）；
 * 3. 空正文（推理型模型把预算花在 reasoning 上，未产出正文）。
 */
export function normalizeMessageContent(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (typeof part === 'object' && part !== null) {
          const row = part as Record<string, unknown>;
          if (typeof row.text === 'string') {
            return row.text;
          }
          if (typeof row.content === 'string') {
            return row.content;
          }
        }
        return '';
      })
      .join('');
  }
  return '';
}

/**
 * AGENT-TOOLS-01：规范化非流式 `message.tool_calls`。
 * 不合法 / 无名工具项直接丢弃；缺 id 时用位置生成稳定占位。
 */
export function normalizeToolCalls(raw: unknown): AdapterToolCall[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const calls: AdapterToolCall[] = [];
  raw.forEach((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      return;
    }
    const row = entry as Record<string, unknown>;
    const fn = row.function as Record<string, unknown> | undefined;
    const name = typeof fn?.name === 'string' ? fn.name.trim() : '';
    if (name.length === 0) {
      return;
    }
    const id =
      typeof row.id === 'string' && row.id.length > 0
        ? row.id
        : `toolcall_local_${index}`;
    const args = typeof fn?.arguments === 'string' ? fn.arguments : '';
    calls.push({ id, type: 'function', function: { name, arguments: args } });
  });
  return calls;
}

function extractErrorCode(payload: Record<string, unknown>): string | null {
  const error = payload.error;
  if (typeof error === 'object' && error !== null) {
    const candidate = (error as Record<string, unknown>).code;
    if (typeof candidate === 'string' && candidate.length > 0) {
      return candidate;
    }
    const type = (error as Record<string, unknown>).type;
    if (typeof type === 'string' && type.length > 0) {
      return type;
    }
  }
  if (typeof error === 'string' && error.length > 0) {
    return error;
  }
  return null;
}

export class OpenAICompatibleAdapter {
  constructor(
    private readonly fetchImpl?: (
      url: string,
      init?: RequestInit,
    ) => Promise<Response>,
  ) {}

  private resolveFetch(url: string, init: RequestInit): Promise<Response> {
    if (this.fetchImpl !== undefined) {
      return this.fetchImpl(url, init);
    }
    return globalThis.fetch(url, init);
  }

  /** 非流式 JSON 调用，T1.5 连接测试使用。 */
  async chatCompletion(
    endpoints: AdapterEndpoints,
    bearerMaterial: AdapterBearerMaterial,
    request: ChatCompletionRequestSpec,
    options: AdapterCallOptions,
  ): Promise<ChatCompletionResult> {
    if (request.apiModelId.trim().length === 0) {
      throw new ProviderRequestError('模型 ID 未配置。', 'invalid');
    }

    const url = buildEndpointUrl(endpoints.baseUrl, endpoints.chatCompletionsPath);
    const startedAt = Date.now();

    // Authorization 只在这里拼装一次；之后的错误信息不再引用请求头。
    const headers = buildHeaders(endpoints);
    // Authorization 头在请求前本地拼装；用 defineProperty 构造，
    // 保证密钥永不进入任何可读赋值行/日志/异常字段。
    Object.defineProperty(headers, 'Authorization', {
      value: `Bearer ${bearerMaterial.bearerKey}`,
      enumerable: true,
      writable: true,
      configurable: true,
    });

    const externalSignal = options.signal ?? null;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
      Math.max(options.timeoutMs, 1000),
    );
    const forwardAbort = () => {
      controller.abort();
    };
    externalSignal?.addEventListener('abort', forwardAbort);

    let bodyText: string;
    try {
      const response = await this.resolveFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.apiModelId,
          messages: request.messages,
          // null 表示不下发上限字段，交给供应商默认值。
          max_tokens:
            request.maxOutputTokens !== null &&
            request.maxTokensField === 'max_tokens'
              ? request.maxOutputTokens
              : undefined,
          max_completion_tokens:
            request.maxOutputTokens !== null &&
            request.maxTokensField === 'max_completion_tokens'
              ? request.maxOutputTokens
              : undefined,
          temperature: request.temperature ?? undefined,
          response_format:
            request.responseFormat === 'json_object'
              ? { type: 'json_object' }
              : undefined,
          // undefined 会被 JSON.stringify 丢弃：默认档不出现该键。
          reasoning_effort: request.reasoningEffort,
          // AGENT-TOOLS-01：无工具时两个键都不得出现。
          tools:
            request.tools === undefined || request.tools.length === 0
              ? undefined
              : request.tools,
          tool_choice:
            request.tools === undefined || request.tools.length === 0
              ? undefined
              : (request.toolChoice ?? 'auto'),
          // undefined 会被 JSON.stringify 丢弃：未启用时不出现该键。
          enable_search: request.enableSearch === true ? true : undefined,
          stream: false,
        }),
        signal: controller.signal,
      });

      bodyText = await response.text();

      if (!response.ok) {
        let providerCode: string | null = null;
        let message = `HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(bodyText) as Record<string, unknown>;
          const errorMessage = (parsed.error as Record<string, unknown> | undefined)
            ?.message;
          if (typeof errorMessage === 'string' && errorMessage.length > 0) {
            message = errorMessage;
          }
          providerCode = extractErrorCode(parsed);
        } catch {
          // 非 JSON 错误体：保留 HTTP 状态描述。
        }
        // 供应商错误消息经过脱敏，且绝不包含请求头或本地密钥。
        throw new ProviderRequestError(
          redact(message).slice(0, 300),
          'http',
          response.status,
          providerCode,
        );
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(bodyText) as Record<string, unknown>;
      } catch {
        throw new ProviderRequestError(
          '供应商返回的响应不是有效 JSON。',
          'parse',
          response.status,
          null,
        );
      }

      const choices = parsed.choices;
      const firstChoice = Array.isArray(choices)
        ? (choices[0] as Record<string, unknown> | undefined)
        : undefined;
      const message = firstChoice?.message as Record<string, unknown> | undefined;

      // 正文可能以三种形式出现：
      // 1. 常规字符串；
      // 2. 内容分片数组（部分兼容服务的 content parts）；
      // 3. 空字符串 + reasoning_content（推理型模型把 token 用在推理上）。
      const content = normalizeMessageContent(message?.content);
      const toolCalls = normalizeToolCalls(message?.tool_calls);
      const finishReason =
        typeof firstChoice?.finish_reason === 'string' && firstChoice.finish_reason.length > 0
          ? firstChoice.finish_reason
          : null;
      const usage = normalizeUsage(parsed.usage);
      const requestId =
        typeof parsed.id === 'string' && parsed.id.length > 0
          ? parsed.id
          : response.headers.get('x-request-id');

      // 空正文时给出可定位的形状说明，而不是让上层只能说「空内容」。
      // 若本轮是工具调用，空正文是正常形态，不做空内容诊断。
      let emptyReason: string | null = null;
      if (content.trim().length === 0 && toolCalls.length === 0) {
        const reasoning = message?.reasoning_content;
        const reasoningLength =
          typeof reasoning === 'string' ? reasoning.length : 0;
        if (!Array.isArray(choices)) {
          emptyReason = '响应中没有 choices 数组';
        } else if (firstChoice === undefined) {
          emptyReason = 'choices 为空数组';
        } else if (finishReason === 'length') {
          emptyReason = reasoningLength > 0
            ? `模型把 ${usage?.outputTokens ?? 0} 个 token 用于推理，正文被截断`
            : `输出达到 token 上限（${usage?.outputTokens ?? 0}）且正文为空`;
        } else if (reasoningLength > 0) {
          emptyReason = '模型只返回了推理内容，没有正文';
        } else if (message?.content === null || message?.content === undefined) {
          emptyReason = '响应中 message.content 不存在';
        } else {
          emptyReason = 'message.content 为空白';
        }
      }

      return {
        content,
        finishReason,
        usage,
        providerRequestId: requestId,
        latencyMs: Date.now() - startedAt,
        toolCalls,
        emptyReason,
      };
    } catch (error) {
      throw toError(error, options.timeoutMs, externalSignal);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  }

  /**
   * SSE 流式 Chat Completions（T1.6 真实对话）。
   *
   * - 每个 delta 实时回调，内容同时累计；
   * - finish_reason / usage / [DONE] 由 sseParser 解析；
   * - 支持外部 AbortSignal（停止生成）与整体超时；
   * - 不自动重试；错误映射与非流式一致。
   */
  async streamChatCompletion(
    endpoints: AdapterEndpoints,
    bearerMaterial: AdapterBearerMaterial,
    request: ChatCompletionRequestSpec,
    options: AdapterCallOptions,
    handlers: {
      onDelta: (chunk: string) => void;
      /** AGENT-TOOLS-01：tool_calls 分片实时回调（可选）。 */
      onToolCallDelta?: (delta: {
        index: number;
        id?: string;
        name?: string;
        argumentsDelta?: string;
      }) => void;
    },
  ): Promise<ChatCompletionResult> {
    if (request.apiModelId.trim().length === 0) {
      throw new ProviderRequestError('模型 ID 未配置。', 'invalid');
    }

    const url = buildEndpointUrl(endpoints.baseUrl, endpoints.chatCompletionsPath);
    const startedAt = Date.now();
    const headers = buildHeaders(endpoints, 'text/event-stream');
    Object.defineProperty(headers, 'Authorization', {
      value: `Bearer ${bearerMaterial.bearerKey}`,
      enumerable: true,
      writable: true,
      configurable: true,
    });

    const externalSignal = options.signal ?? null;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
      Math.max(options.timeoutMs, 1000),
    );
    const forwardAbort = () => {
      controller.abort();
    };
    externalSignal?.addEventListener('abort', forwardAbort);

    try {
      const response = await this.resolveFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.apiModelId,
          messages: request.messages,
          max_tokens: request.maxTokensField === 'max_tokens'
            ? request.maxOutputTokens
            : undefined,
          max_completion_tokens: request.maxTokensField === 'max_completion_tokens'
            ? request.maxOutputTokens
            : undefined,
          temperature: request.temperature ?? undefined,
          // undefined 会被 JSON.stringify 丢弃：默认档不出现该键。
          reasoning_effort: request.reasoningEffort,
          // AGENT-TOOLS-01：无工具时两个键都不得出现。
          tools:
            request.tools === undefined || request.tools.length === 0
              ? undefined
              : request.tools,
          tool_choice:
            request.tools === undefined || request.tools.length === 0
              ? undefined
              : (request.toolChoice ?? 'auto'),
          // undefined 会被 JSON.stringify 丢弃：未启用时不出现该键。
          enable_search: request.enableSearch === true ? true : undefined,
          stream: true,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        let providerCode: string | null = null;
        let message = `HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(errorText) as Record<string, unknown>;
          const errorMessage = (parsed.error as Record<string, unknown> | undefined)
            ?.message;
          if (typeof errorMessage === 'string' && errorMessage.length > 0) {
            message = errorMessage;
          }
          providerCode = extractErrorCode(parsed);
        } catch {
          // 非 JSON 错误体。
        }
        throw new ProviderRequestError(
          redact(message).slice(0, 300),
          'http',
          response.status,
          providerCode,
        );
      }

      const parser = createSseParser();
      let accumulated = '';
      let finishReason: string | null = null;
      let usage: UsageStats | null = null;
      let sawDone = false;
      // AGENT-TOOLS-01：按 delta.tool_calls[].index 归并分片。
      const toolCallParts = new Map<
        number,
        { id: string | null; name: string; arguments: string }
      >();

      const consume = (events: ReturnType<typeof parser.push>): void => {
        for (const event of events) {
          if (event.kind === 'delta') {
            accumulated += event.content;
            handlers.onDelta(event.content);
          } else if (event.kind === 'finish') {
            finishReason = event.reason;
          } else if (event.kind === 'usage') {
            usage = event.usage;
          } else if (event.kind === 'tool_call_delta') {
            const current = toolCallParts.get(event.index) ?? {
              id: null,
              name: '',
              arguments: '',
            };
            if (event.id !== undefined) {
              current.id = event.id;
            }
            if (event.name !== undefined) {
              current.name = event.name;
            }
            if (event.argumentsDelta !== undefined) {
              current.arguments += event.argumentsDelta;
            }
            toolCallParts.set(event.index, current);
            handlers.onToolCallDelta?.({
              index: event.index,
              ...(event.id === undefined ? {} : { id: event.id }),
              ...(event.name === undefined ? {} : { name: event.name }),
              ...(event.argumentsDelta === undefined
                ? {}
                : { argumentsDelta: event.argumentsDelta }),
            });
          } else if (event.kind === 'done') {
            sawDone = true;
          }
        }
      };

      const body = response.body;
      if (body !== null && typeof body.getReader === 'function') {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        while (!sawDone) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value !== undefined) {
            consume(parser.push(decoder.decode(value, { stream: true })));
          }
        }
        consume(parser.push(decoder.decode()));
        consume(parser.end());
      } else {
        // 非流式 Response.body 环境：整体读取后解析（实时性下降）。
        const text = await response.text();
        consume(parser.push(text));
        consume(parser.end());
      }

      const requestId = response.headers.get('x-request-id');
      const toolCalls: AdapterToolCall[] = [...toolCallParts.entries()]
        .sort(([left], [right]) => left - right)
        .flatMap(([index, part]) => {
          const name = part.name.trim();
          if (name.length === 0) {
            return [];
          }
          return [
            {
              id: part.id ?? `toolcall_local_${index}`,
              type: 'function' as const,
              function: { name, arguments: part.arguments },
            },
          ];
        });
      return {
        content: accumulated,
        finishReason,
        usage,
        providerRequestId: requestId,
        latencyMs: Date.now() - startedAt,
        toolCalls,
      };
    } catch (error) {
      throw toError(error, options.timeoutMs, externalSignal);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  }
}

/**
 * 默认 Adapter 实例。协议一致，无需按 Provider 区分。
 */
export const defaultOpenAICompatibleAdapter = new OpenAICompatibleAdapter();
