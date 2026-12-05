import type { ChatMessage } from '@/types/chat';
import type { AdapterMessage } from '@/services/providers/openAICompatibleAdapter';
import { wrapUntrustedDocumentContent } from '@/services/multimodal/types';

/**
 * 真实对话上下文构建（T1.6.3）。
 *
 * 规则：
 * - 只发送 user / assistant 的已完成消息；跳过空内容与仍在流式的助手消息；
 * - 不重复发送本轮尚未完成的 assistant 占位（调用方传入的历史截止到用户消息）；
 * - 依据模型上下文窗口截取“最新”的历史，给输出预留空间；
 * - system prompt 在最前，符合 Chat Completions 语义。
 */

/** 保守估算：CJK 1 字≈1 token，其余按 3.2 字符≈1 token；两者取较大值再上浮 10%。 */
export function estimateTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  let cjk = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    }
  }
  const other = text.length - cjk;
  const estimate = Math.max(cjk + other / 3.2, text.length / 2.6);
  return Math.ceil(estimate * 1.1);
}

export interface BuildContextInput {
  systemPrompt: string | null;
  history: readonly ChatMessage[];
  contextWindowTokens: number;
  maxOutputTokens: number;
}

export interface BuildContextResult {
  messages: AdapterMessage[];
  /** 参与发送的历史条数（不含 system）。 */
  includedMessages: number;
  estimatedInputTokens: number;
  droppedMessages: number;
}

export function buildChatContext(input: BuildContextInput): BuildContextResult {
  const usable = input.history
    .filter((message) => message.status !== 'streaming')
    .filter(
      (message) =>
        message.content.trim().length > 0 ||
        (message.attachments !== undefined && message.attachments.length > 0),
    )
    .map<AdapterMessage>((message) => {
      const docs = (message.attachments ?? []).filter((a) => a.kind === 'document');
      const docBlocks = docs.map((d) => wrapUntrustedDocumentContent(d));
      const combined = [message.content.trim(), ...docBlocks]
        .filter((s) => s.length > 0)
        .join('\n\n');
      return {
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: combined.length > 0 ? combined : '请分析我发送的附件。',
      };
    });

  const systemTokens =
    input.systemPrompt === null ? 0 : estimateTokens(input.systemPrompt);
  const outputReserve = Math.min(
    Math.max(input.maxOutputTokens, 256),
    Math.max(Math.floor(input.contextWindowTokens / 2), 256),
  );
  const inputBudget = Math.max(
    input.contextWindowTokens - outputReserve - systemTokens - 128,
    256,
  );

  // 从最新往回取，直到预算耗尽。
  const selected: AdapterMessage[] = [];
  let used = 0;
  for (let index = usable.length - 1; index >= 0; index -= 1) {
    const message = usable[index];
    if (message === undefined) {
      continue;
    }
    const textForEstimate =
      typeof message.content === 'string'
        ? message.content
        : message.content
            .map((p) => (p.type === 'text' ? p.text : ''))
            .join(' ');
    const cost = estimateTokens(textForEstimate) + 4; // 角色/分隔开销
    if (used + cost > inputBudget && selected.length > 0) {
      break;
    }
    selected.unshift(message);
    used += cost;
  }

  const messages: AdapterMessage[] =
    input.systemPrompt !== null && input.systemPrompt.trim().length > 0
      ? [{ role: 'system', content: input.systemPrompt }, ...selected]
      : selected;

  return {
    messages,
    includedMessages: selected.length,
    estimatedInputTokens: used + systemTokens,
    droppedMessages: usable.length - selected.length,
  };
}
