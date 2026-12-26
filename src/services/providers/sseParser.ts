import type { UsageStats } from './openAICompatibleAdapter';

/**
 * SSE（text/event-stream）行级解析器，为 T1.6 聊天流式输出准备。
 *
 * OpenAI 风格 Chat Completions 流的数据格式：
 *   data: {"choices":[{"delta":{"content":"x"}}], ...}
 *   data: {"choices":[{"finish_reason":"stop"}]}
 *   data: {"choices":[],"usage":{...}}           （部分供应商在末尾发 usage）
 *   data: [DONE]
 *
 * 解析器是纯函数：输入字符串块，输出事件数组。网络层不进入本文件。
 */

export type StreamEvent =
  | { kind: 'delta'; content: string }
  | { kind: 'reasoning_delta'; content: string }
  | { kind: 'usage'; usage: UsageStats }
  | { kind: 'finish'; reason: string }
  | { kind: 'error'; code: string; message: string }
  /** AGENT-TOOLS-01：流式 tool_calls 分片；index 为归并键。 */
  | {
      kind: 'tool_call_delta';
      index: number;
      id?: string;
      name?: string;
      argumentsDelta?: string;
    }
  | { kind: 'done' };

export interface SseParser {
  /** 送入任意长度的文本块，返回其中完整事件。 */
  push(chunk: string): StreamEvent[];
  /** 流结束时调用，刷新行缓冲。 */
  end(): StreamEvent[];
}

function normalizeRawUsage(raw: unknown): UsageStats {
  const usage = (raw ?? {}) as Record<string, unknown>;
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

export function createSseParser(): SseParser {
  let lineBuffer = '';

  const handleLine = (line: string): StreamEvent[] => {
    const events: StreamEvent[] = [];
    // SSE 注释行和 event:/id: 等字段行（本协议只需 data）。
    if (line.startsWith(':') || line.length === 0) {
      return events;
    }
    const dataMatch = /^data:(.*)$/.exec(line);
    if (dataMatch === null) {
      return events;
    }
    const payload = dataMatch[1]?.trim() ?? '';
    if (payload === '[DONE]') {
      events.push({ kind: 'done' });
      return events;
    }
    if (payload.length === 0) {
      return events;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      // 无法解析的 data 行按丢弃处理，不中断整个流。
      return events;
    }

    const errorValue = parsed.error;
    if (typeof errorValue === 'object' && errorValue !== null) {
      const errObj = errorValue as Record<string, unknown>;
      const code =
        typeof errObj.code === 'string' && errObj.code.length > 0
          ? errObj.code
          : 'upstream_error';
      const message =
        typeof errObj.message === 'string' && errObj.message.length > 0
          ? errObj.message
          : '云端上游返回错误';
      events.push({ kind: 'error', code, message });
      return events;
    }

    const usageValue = parsed.usage;
    if (usageValue !== undefined && usageValue !== null) {
      events.push({ kind: 'usage', usage: normalizeRawUsage(usageValue) });
    }

    const choices = parsed.choices;
    const choice = Array.isArray(choices)
      ? (choices[0] as Record<string, unknown> | undefined)
      : undefined;
    if (choice !== undefined) {
      const delta = choice.delta as Record<string, unknown> | undefined;
      const content = delta?.content;
      if (typeof content === 'string' && content.length > 0) {
        events.push({ kind: 'delta', content });
      }
      const reasoningContent = delta?.reasoning_content;
      if (typeof reasoningContent === 'string' && reasoningContent.length > 0) {
        events.push({ kind: 'reasoning_delta', content: reasoningContent });
      }
      const toolCalls = delta?.tool_calls;
      if (Array.isArray(toolCalls)) {
        toolCalls.forEach((raw, position) => {
          if (typeof raw !== 'object' || raw === null) {
            return;
          }
          const row = raw as Record<string, unknown>;
          const index =
            typeof row.index === 'number' && Number.isFinite(row.index)
              ? Math.trunc(row.index)
              : position;
          const id =
            typeof row.id === 'string' && row.id.length > 0
              ? row.id
              : undefined;
          const fn = row.function as Record<string, unknown> | undefined;
          const name =
            typeof fn?.name === 'string' && fn.name.length > 0
              ? fn.name
              : undefined;
          const argumentsDelta =
            typeof fn?.arguments === 'string' && fn.arguments.length > 0
              ? fn.arguments
              : undefined;
          if (
            id === undefined &&
            name === undefined &&
            argumentsDelta === undefined
          ) {
            return;
          }
          events.push({
            kind: 'tool_call_delta',
            index,
            ...(id === undefined ? {} : { id }),
            ...(name === undefined ? {} : { name }),
            ...(argumentsDelta === undefined ? {} : { argumentsDelta }),
          });
        });
      }
      const reason = choice.finish_reason;
      if (typeof reason === 'string' && reason.length > 0) {
        events.push({ kind: 'finish', reason });
      }
    }

    return events;
  };

  return {
    push(chunk) {
      lineBuffer += chunk;
      const events: StreamEvent[] = [];
      // 兼容 \r\n 与 \n 行结束符（\r 会在清除缓冲时一并处理）。
      const lines = lineBuffer.split(/\r\n|\n/);
      lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        events.push(...handleLine(line.replace(/\r$/, '')));
      }
      return events;
    },
    end() {
      const final = handleLine(lineBuffer.replace(/\r$/, ''));
      lineBuffer = '';
      return final;
    },
  };
}
