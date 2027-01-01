import { create } from 'zustand';
import type { ChatAttachment } from '@/services/multimodal/types';
import { ensureAttachmentsMountedInSandbox } from '@/services/multimodal/attachmentPicker';
import { cancelCommandById } from '@/services/sandbox/sandboxBridge';
import { useSandboxStore } from '@/stores/sandboxStore';
import { useVoiceStore } from '@/stores/voiceStore';
import {
  getChatRepository,
  initializeChatRepository,
} from '@/services/repositories/chatRepositoryProvider';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import {
  isChatPersistenceRepository,
  type ChatRepository,
  type ChatSnapshot,
} from '@/services/repositories/contracts';
import type {
  ChatFailureReason,
  ChatMessage,
  Conversation,
  ReasoningEffort,
  SendMessageResult,
} from '@/types/chat';
import type { Id } from '@/types/jarvis-contracts';
import type { JmeAutoRememberReceipt, JmeAutoRememberStatus } from '@/types/jme';
import {
  resolveChatEngine,
  getChatEngine,
} from '@/services/ai/chatEngineProvider';
import { getJmeRuntime, initializeJmeRuntime } from '@/services/jme/jmeProvider';
import type { ChatEngineRunResult, ChatMemoryUsage, ChatSelectionInfo } from '@/services/ai/chatEngine';
import type { ToolCallTrace } from '@/types/tools';
import type {
  JaiApprovalDecision,
  JaiApprovalRequest,
  JaiExecutionTrace,
  WebSearchMode,
} from '@/services/jai/types';
import { deriveConversationTitle } from '@/utils/format';
import { createId } from '@/utils/id';
import { logger } from '@/utils/logger';
import { useProviderStore } from '@/stores/providerStore';

const DEFAULT_TITLE = '新对话';

type ActiveGeneration = {
  conversationId: Id;
  messageId: Id;
  controller: AbortController;
  cancelled: boolean;
};

let activeGeneration: ActiveGeneration | null = null;
let persistenceQueue: Promise<void> = Promise.resolve();
const pendingJaiApprovals = new Map<string, (decision: JaiApprovalDecision) => void>();
const pendingHydrationDeletes = new Set<Id>();

function pickNextConversationId(
  remaining: readonly Conversation[],
): Id | null {
  if (remaining.length === 0) {
    return null;
  }
  let best = remaining[0]!;
  for (let i = 1; i < remaining.length; i += 1) {
    const candidate = remaining[i]!;
    if (candidate.updatedAt > best.updatedAt) {
      best = candidate;
    }
  }
  return best.id;
}

function omitMessageKeys<T>(
  record: Readonly<Record<Id, T>>,
  removedIds: ReadonlySet<Id>,
): Record<Id, T> {
  if (removedIds.size === 0) {
    return { ...record };
  }
  const next: Record<Id, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!removedIds.has(key)) {
      next[key] = value;
    }
  }
  return next;
}

function rejectAllPendingJaiApprovals(): void {
  for (const [id, resolve] of pendingJaiApprovals.entries()) {
    resolve('reject');
    pendingJaiApprovals.delete(id);
  }
}

/** T1.6：聊天错误展示信息（UI 用于 Banner + 跳转 Provider 管理）。 */
export interface ChatErrorInfo {
  phase: string;
  label: string;
  message: string;
  httpStatus: number | null;
  providerCode: string | null;
  settledCostMicroCny: number;
}

/**
 * JME-MEMORY-CONTEXT-01：一条助手消息的记忆使用记录。
 *
 * 只保存已注入的记忆摘要（供“使用了 X 条记忆”展开），不是第二套记忆库；
 * 消息被删除或重新生成时同步丢弃。
 */
export interface ChatMemoryUsageRecord {
  items: readonly {
    memoryId: string;
    memoryType: string;
    content: string;
    relevance: number;
    updatedAt: string;
    source: string;
  }[];
  /** 估算注入 token 数（仅计入本次输入，不另计模型费用）。 */
  tokens: number;
  /** 记忆因客户端安全闸门或预算被丢弃的条数。 */
  dropped: number;
  truncated: boolean;
  /**
   * MCE-01B：本次召回的作用域；null = 通用记忆。
   * 仅用于 UI 标注，不影响注入内容。
   */
  projectScope?: { projectId: string; projectName: string | null } | null;
}

function toMemoryUsageRecord(
  usage: ChatMemoryUsage,
  scope?: { projectId: string | null; projectName: string | null } | null,
): ChatMemoryUsageRecord {
  const projectId = scope?.projectId ?? null;
  return {
    items: usage.items.map((item) => ({
      memoryId: item.memoryId,
      memoryType: item.memoryType,
      content: item.content,
      relevance: item.relevance,
      updatedAt: item.updatedAt,
      source: item.source,
    })),
    tokens: usage.tokens,
    dropped: usage.dropped,
    truncated: usage.truncated,
    projectScope:
      projectId !== null && projectId.trim().length > 0
        ? { projectId, projectName: scope?.projectName ?? null }
        : null,
  };
}

/**
 * MCE-01B：本轮捕获产生的待审候选提示。
 *
 * 只在服务端确认创建了候选（>= 1）时写入；`conversationId` 用于
 * 防止快速切换会话时把 A 会话的提示显示到 B 会话。
 */
export interface ChatCaptureNotice {
  conversationId: Id;
  count: number;
  /** 项目作用域；null = 通用记忆。 */
  projectId: string | null;
  projectName: string | null;
}

function phaseLabel(phase: string): string {
  switch (phase) {
    case 'no_provider':
      return '未配置 Provider';
    case 'no_model':
      return '没有可用模型';
    case 'no_api_key':
      return '未配置 API Key';
    case 'price_missing':
      return '模型未配置价格';
    case 'fx_missing':
      return '缺少汇率配置';
    case 'empty_context':
      return '没有可发送的内容';
    case 'budget':
      return '预算不足';
    case 'http':
      return '请求被供应商拒绝';
    case 'network':
      return '网络连接失败';
    case 'timeout':
      return '请求超时';
    case 'aborted':
      return '已停止生成';
    case 'stream_parse':
      return '流式数据无法解析';
    case 'internal':
      return '内部错误';
    default:
      return '生成失败';
  }
}

function failureText(result: Extract<ChatEngineRunResult, { ok: false }>, accumulated: string): string {
  const httpHint =
    result.httpStatus === 401
      ? '（鉴权失败，请检查 API Key）'
      : result.httpStatus === 402
        ? '（供应商账户余额不足）'
        : result.httpStatus === 429
          ? '（请求被限流，请稍后手动重试）'
          : result.httpStatus !== null && result.httpStatus >= 500
            ? '（供应商服务异常）'
            : result.httpStatus !== null
              ? `（HTTP ${result.httpStatus}）`
              : '';
  const label = phaseLabel(result.phase);
  const detail = `${label}${httpHint}：${result.message}`;
  return accumulated.length > 0 ? `${accumulated}\n\n⚠️ ${detail}` : `⚠️ ${detail}`;
}

/**
 * JME-6：聊天完成后异步触发记忆提取。
 *
 * 完全非阻塞：JME 未初始化、未开启、Token 缺失或请求失败都不影响已完成的聊天。
 * 去重与短消息跳过由 MemoryExtractionService 负责。
 */
async function scheduleMemoryExtraction(input: {
  conversationId: Id;
  userMessage: string;
  assistantMessage: string;
  dedupeKey: string;
}): Promise<void> {
  try {
    const runtime = getJmeRuntime();
    if (runtime === null) {
      return;
    }
    runtime.extraction.schedule({
      dedupeKey: input.dedupeKey,
      conversationId: input.conversationId,
      userMessage: input.userMessage,
      assistantMessage: input.assistantMessage,
    });
  } catch (error) {
    logger.warn('Schedule memory extraction failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * MCE-01B：capture 失败统一回执。任何异常（含 422 / 超时 / 空响应）
 * 都收敛为 FAILED，调用方据此静默降级，绝不阻塞聊天主流程。
 */
function failedAutoRememberReceipt(error: unknown): JmeAutoRememberReceipt {
  return {
    status: 'FAILED',
    code: 'request_failed',
    message: '自动记忆请求失败，未确认写入长期记忆。',
    candidate_id: null,
    memory_id: null,
    content: null,
    memory_type: null,
    sensitive_categories: [],
    merged_ids: [],
    error_type: error instanceof Error ? error.name : 'UnknownError',
  };
}

async function tryAutoRememberMemory(input: {
  conversationId: Id;
  userMessage: string;
  messageId: Id;
  /** MCE-01B：当前会话绑定的项目；null = 通用模式。 */
  projectId?: string | null;
}): Promise<JmeAutoRememberReceipt | null> {
  // The backend is authoritative for intent detection. Sending every message
  // is acceptable: it returns NO_INTENT quickly and never persists ordinary
  // chat. This avoids a client-side keyword whitelist that could miss a
  // legitimate natural-language memory request.
  if (input.userMessage.trim().length === 0) {
    return null;
  }
  try {
    const runtime = getJmeRuntime() ?? (await initializeJmeRuntime());
    if (runtime === null) {
      return null;
    }
    const settings = await runtime.getSettings();
    if (!settings.enabled) {
      return null;
    }
    const token = await runtime.tokenStore.readJmeToken();
    if (token === null) {
      return null;
    }
    const receipt = (await runtime.client.autoRemember(token, {
      text: input.userMessage,
      conversationId: input.conversationId,
      messageId: input.messageId,
      projectId: input.projectId ?? null,
    })) as unknown as JmeAutoRememberReceipt | null | undefined;
    if (receipt === null || receipt === undefined) {
      logger.warn('JME auto-memory returned an empty receipt; treated as failed');
      return failedAutoRememberReceipt(new Error('empty receipt'));
    }
    return receipt;
  } catch (error) {
    logger.warn('JME auto-memory request failed; chat result unaffected', {
      message: error instanceof Error ? error.message : String(error),
    });
    return failedAutoRememberReceipt(error);
  }
}

function cancelActiveGeneration(): ActiveGeneration | null {
  rejectAllPendingJaiApprovals();
  if (activeGeneration === null) {
    return null;
  }
  activeGeneration.cancelled = true;
  activeGeneration.controller.abort();
  const cancelled = activeGeneration;
  activeGeneration = null;
  return cancelled;
}

function touchConversation(
  conversations: readonly Conversation[],
  conversationId: Id,
  nowMs: number,
  title?: string,
  lastMessageAt?: number | null,
): Conversation[] {
  return conversations.map((conversation) =>
    conversation.id === conversationId
      ? {
          ...conversation,
          title: title ?? conversation.title,
          updatedAt: nowMs,
          lastMessageAt:
            lastMessageAt === undefined ? nowMs : lastMessageAt,
        }
      : conversation,
  );
}

function updateMessageInList(
  messages: readonly ChatMessage[],
  messageId: Id,
  updater: (message: ChatMessage) => ChatMessage,
): ChatMessage[] {
  return messages.map((message) =>
    message.id === messageId ? updater(message) : message,
  );
}

/** AGENT-TOOLS-01：同一 tool_call_id 的状态更新覆盖旧值。 */
function upsertToolTrace(
  traces: readonly ToolCallTrace[],
  trace: ToolCallTrace,
): ToolCallTrace[] {
  const index = traces.findIndex((item) => item.id === trace.id);
  if (index < 0) {
    return [...traces, trace];
  }
  const next = [...traces];
  next[index] = trace;
  return next;
}

/**
 * Short inline note shown under one assistant answer.
 *
 * The user asked to stop showing a separate memory banner: the write result is
 * part of the answer. Success states get a one-word note; refusals get a
 * different one so a refusal is never presented as "saved". NO_INTENT and
 * DUPLICATE produce no note at all: nothing changed, so there is nothing to say.
 */
function memoryNoteFor(status: JmeAutoRememberStatus): string | null {
  switch (status) {
    case 'SAVED':
      return '已记住';
    case 'UPDATED':
      return '已更新记忆';
    case 'MERGED':
      return '已整理记忆';
    case 'PROTECTED':
      return '敏感内容未保存';
    case 'CONFLICT':
      return '记忆待确认';
    case 'DENIED':
      return '未保存';
    case 'FAILED':
      return '记忆未保存';
    case 'PENDING_REVIEW':
      // 已捕获为待审候选，不是已保存：措辞不得让用户误以为已写入长期记忆。
      return '已捕获待审核';
    default:
      return null;
  }
}

export type ChatState = {
  /** 会话列表与消息按会话分桶，当前会话 ID 独立保存。 */
  conversations: Conversation[];
  messagesByConversation: Record<Id, ChatMessage[]>;
  currentConversationId: Id | null;
  isGenerating: boolean;
  generatingConversationId: Id | null;
  isHydrated: boolean;
  isHydrating: boolean;
  persistenceError: string | null;
  /** T1.6：当前选择（Provider · 模型），供聊天页顶部展示。 */
  selection: ChatSelectionInfo | null;
  /** T1.6：最近一次聊天失败（真实请求阶段），供 Banner 展示。 */
  lastChatError: ChatErrorInfo | null;
  /** JEA-01：最近一次自动记忆回执（保存/保护/拒绝/去重/冲突）。 */
  memoryReceipt: JmeAutoRememberReceipt | null;
  /** JME-AUTO-GOVERNANCE-01: short inline note under one assistant message. */
  memoryNotes: Readonly<Record<Id, string>>;
  /**
   * JME-MEMORY-CONTEXT-01：每条助手消息实际注入了哪些记忆。
   * 只记录真实注入的记忆；未注入/检索失败的 messageId 不出现在此处。
   */
  memoryUsage: Readonly<Record<Id, ChatMemoryUsageRecord>>;
  /** MCE-01B：本轮捕获产生的待审候选提示（无候选时为 null）。 */
  captureNotice: ChatCaptureNotice | null;
  /**
   * UI-POLISH-02：当前思考强度。
   * 默认 `'default'` 表示不向供应商发送 reasoning_effort。
   * 仅内存态：现有 app_settings 没有通用读写入口，重启后回到默认。
   */
  reasoningEffort: ReasoningEffort;
  /**
   * AGENT-TOOLS-01：输入框上方「联网」开关。
   * 仅内存态，默认关闭；关闭时请求体不携带 tools 字段。
   */
  webSearchEnabled: boolean;
  /** JAI-01：三态自主联网模式（默认 auto）。 */
  webSearchMode: WebSearchMode;
  pinnedConversationIds: readonly Id[];
  /**
   * AGENT-TOOLS-01：每条助手消息的工具调用轨迹。
   * 只保存结构化摘要与来源，不保存原始 JSON。
   */
  toolTraces: Readonly<Record<Id, readonly ToolCallTrace[]>>;
  /** JAI-01：每条助手消息的智能中枢执行轨迹与待审批状态。 */
  jaiTraces: Readonly<Record<Id, JaiExecutionTrace>>;
  resolveJaiApproval: (requestId: string, decision: JaiApprovalDecision) => void;

  hydrate: () => Promise<void>;
  loadConversationMessages: (conversationId: Id) => Promise<void>;
  flushPersistence: () => Promise<void>;
  createConversation: () => Id;
  selectConversation: (conversationId: Id) => boolean;
  deleteConversation: (conversationId: Id) => void;
  sendMessage: (
    text: string,
    attachments?: readonly ChatAttachment[],
  ) => Promise<SendMessageResult>;
  stopGeneration: () => void;
  regenerateMessage: (messageId: Id) => boolean;
  deleteMessage: (messageId: Id) => void;
  /** T1.6：为当前/新会话选择模型，并写入默认模型设置。 */
  setPreferredModel: (modelId: Id) => Promise<void>;
  /** T1.6：刷新顶部模型标签与预算可用性。 */
  refreshSelection: () => Promise<void>;
  clearChatError: () => void;
  clearMemoryReceipt: () => void;
  /** JME-AUTO-GOVERNANCE-01: drop the inline note for one message. */
  clearMemoryNote: (messageId: Id) => void;
  /** MCE-01B：绑定 / 切换会话项目；projectId 为空表示解绑。 */
  setConversationProject: (
    conversationId: Id,
    project: { projectId: string | null; projectName?: string | null },
  ) => void;
  /** MCE-01B：解除会话项目绑定（切回通用模式）。 */
  clearConversationProject: (conversationId: Id) => void;
  /** MCE-01B：关闭待审候选提示条。 */
  clearCaptureNotice: () => void;
  /**
   * UI-POLISH-02：切换思考强度。
   * 只影响后续请求，不阻塞当前生成，也不改变历史消息。
   */
  setReasoningEffort: (value: ReasoningEffort) => void;
  /** AGENT-TOOLS-01：切换联网开关；只影响后续请求。 */
  setWebSearchEnabled: (enabled: boolean) => void;
  /**
   * JME-MEMORY-CONTEXT-01：切换当前会话是否使用长期记忆。
   * 只改会话设置（conversations.memory_mode），不删除任何记忆。
   */
  setConversationMemoryMode: (
    conversationId: Id,
    mode: 'normal' | 'off',
  ) => void;
  /** JAI-01：设置/轮换三态联网模式；置顶会话。 */
  setWebSearchMode: (mode: WebSearchMode) => void;
  cycleWebSearchMode: () => void;
  togglePinConversation: (conversationId: Id) => void;
  reset: () => void;
};

export const useChatStore = create<ChatState>((set, get) => {
  const enqueuePersistence = (
    operation: (repository: ChatRepository) => Promise<void>,
  ): void => {
    const repository = getChatRepository();
    if (repository === null) {
      return;
    }

    persistenceQueue = persistenceQueue
      .then(async () => {
        const current = getChatRepository();
        if (current !== null) {
          await operation(current);
        }
      })
      .catch((error) => {
        logger.error('Chat persistence write failed', error);
        set({
          persistenceError: '本地保存失败，当前更改可能只保留在内存中。',
        });
      });
  };

  const isConversationActive = (conversationId: Id): boolean =>
    get().conversations.some((item) => item.id === conversationId);

  const persistMessageAppend = (
    message: ChatMessage,
    conversation: Conversation,
  ): void => {
    enqueuePersistence(async (repository) => {
      if (!isConversationActive(conversation.id)) {
        return;
      }
      if (isChatPersistenceRepository(repository)) {
        await repository.appendMessageAndUpdateConversation(
          message,
          conversation,
        );
        return;
      }

      await repository.insertMessage(message);
      await repository.updateConversation(conversation);
    });
  };

  const persistMessageUpdate = (
    message: ChatMessage,
    conversation: Conversation,
  ): void => {
    enqueuePersistence(async (repository) => {
      if (!isConversationActive(conversation.id)) {
        return;
      }
      if (isChatPersistenceRepository(repository)) {
        await repository.updateMessageAndConversation(message, conversation);
        return;
      }

      await repository.updateMessage(message);
      await repository.updateConversation(conversation);
    });
  };

  const persistMessageDelete = (
    messageId: Id,
    conversation: Conversation,
  ): void => {
    enqueuePersistence(async (repository) => {
      if (!isConversationActive(conversation.id)) {
        return;
      }
      if (isChatPersistenceRepository(repository)) {
        await repository.deleteMessageAndUpdateConversation(
          messageId,
          conversation,
        );
        return;
      }

      await repository.deleteMessage(messageId);
      await repository.updateConversation(conversation);
    });
  };

  const persistTruncateFrom = (
    conversationId: Id,
    messageId: Id,
    conversation: Conversation,
  ): void => {
    enqueuePersistence(async (repository) => {
      if (!isConversationActive(conversationId)) {
        return;
      }
      if (isChatPersistenceRepository(repository)) {
        await repository.truncateMessagesFromAndUpdateConversation(
          conversationId,
          messageId,
          conversation,
        );
        return;
      }

      const messages = await repository.listMessages(conversationId);
      const targetIndex = messages.findIndex((item) => item.id === messageId);
      if (targetIndex >= 0) {
        for (const item of messages.slice(targetIndex)) {
          await repository.deleteMessage(item.id);
        }
      }
      await repository.updateConversation(conversation);
    });
  };

  /**
   * T1.6：真实生成。占位消息先入库；delta 实时更新内存；
   * 最终由 Engine 完成预算结算，失败路径同样已结算。
   */
  const beginGeneration = (
    conversationId: Id,
    context: readonly ChatMessage[],
    preferredModelId: Id | null,
    memoryContextEnabled: boolean,
    /** MCE-01B：会话绑定的项目作用域；projectId 为 null 即通用模式。 */
    captureScope: { projectId: string | null; projectName: string | null },
    attachments?: readonly ChatAttachment[],
  ): Id => {
    const now = Date.now();
    const assistantMessage: ChatMessage = {
      id: createId('msg'),
      conversationId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      isMock: false,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
    };

    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: [
          ...(state.messagesByConversation[conversationId] ?? []),
          assistantMessage,
        ],
      },
      conversations: touchConversation(
        state.conversations,
        conversationId,
        now,
      ),
      isGenerating: true,
      generatingConversationId: conversationId,
      lastChatError: null,
    }));

    const assistantConversation = get().conversations.find(
      (conversation) => conversation.id === conversationId,
    );
    if (assistantConversation !== undefined) {
      persistMessageAppend(assistantMessage, assistantConversation);
    }

    const generation: ActiveGeneration = {
      conversationId,
      messageId: assistantMessage.id,
      controller: new AbortController(),
      cancelled: false,
    };
    activeGeneration = generation;

    let accumulated = '';

    const applyDelta = (chunk: string): void => {
      if (
        generation.cancelled ||
        activeGeneration !== generation ||
        !isConversationActive(conversationId)
      ) {
        return;
      }
      accumulated += chunk;
      const updatedAt = Date.now();
      set((state) => {
        const messages = state.messagesByConversation[conversationId];
        if (messages === undefined) {
          return state;
        }
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: updateMessageInList(
              messages,
              assistantMessage.id,
              (message) => ({
                ...message,
                content: accumulated,
                status: 'streaming',
                updatedAt,
              }),
            ),
          },
        };
      });
    };

    void (async () => {
      let result: ChatEngineRunResult;
      try {
        const engine = await resolveChatEngine();
        result = await engine.run({
          conversationId,
          messageId: assistantMessage.id,
          history: context,
          preferredModelId,
          signal: generation.controller.signal,
          onDelta: applyDelta,
          memoryContextEnabled,
          projectId: captureScope.projectId,
          reasoningEffort: get().reasoningEffort,
          webSearchEnabled: get().webSearchMode === 'on' || get().webSearchEnabled,
          webSearchMode: get().webSearchMode,
          ...(attachments && attachments.length > 0 ? { attachments } : {}),
          onToolEvent: (trace) => {
            if (
              generation.cancelled ||
              activeGeneration !== generation ||
              !isConversationActive(conversationId)
            ) {
              return;
            }
            set((state) => ({
              toolTraces: {
                ...state.toolTraces,
                [assistantMessage.id]: upsertToolTrace(
                  state.toolTraces[assistantMessage.id] ?? [],
                  trace,
                ),
              },
            }));
          },
          onJaiTrace: (trace) => {
            if (
              generation.cancelled ||
              activeGeneration !== generation ||
              !isConversationActive(conversationId)
            ) {
              return;
            }
            set((state) => ({
              jaiTraces: {
                ...state.jaiTraces,
                [assistantMessage.id]: trace,
              },
            }));
          },
          onJaiApprovalRequest: (request: JaiApprovalRequest) => {
            if (generation.cancelled || activeGeneration !== generation) {
              return Promise.resolve('reject');
            }
            return new Promise<JaiApprovalDecision>((resolve) => {
              const onAbort = () => {
                pendingJaiApprovals.delete(request.requestId);
                resolve('reject');
              };
              generation.controller.signal.addEventListener('abort', onAbort, { once: true });
              pendingJaiApprovals.set(request.requestId, (decision) => {
                generation.controller.signal.removeEventListener('abort', onAbort);
                pendingJaiApprovals.delete(request.requestId);
                resolve(decision);
              });
            });
          },
        });
      } catch (error) {
        logger.error('Chat engine run failed', error);
        result = {
          ok: false,
          phase: 'internal',
          message:
            error instanceof Error ? error.message : '对话引擎初始化失败。',
          httpStatus: null,
          providerCode: null,
          settledCostMicroCny: 0,
          selection: null,
          toolTraces: [],
        };
      }

      if (
        generation.cancelled ||
        activeGeneration !== generation ||
        !isConversationActive(conversationId)
      ) {
        // 用户已停止或已删除会话：不得写回僵尸消息桶或覆盖状态。
        if (activeGeneration === generation) {
          activeGeneration = null;
        }
        return;
      }
      activeGeneration = null;

      const finishedAt = Date.now();
      if (result.ok) {
        set((state) => {
          const messages = state.messagesByConversation[conversationId] ?? [];
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId]: updateMessageInList(
                messages,
                assistantMessage.id,
                (message) => ({
                  ...message,
                  content: result.content,
                  status: 'done',
                  isMock: false,
                  errorCode: null,
                  updatedAt: finishedAt,
                }),
              ),
            },
            conversations: touchConversation(
              state.conversations,
              conversationId,
              finishedAt,
            ),
            isGenerating: false,
            generatingConversationId: null,
            selection: result.selection,
            lastChatError: null,
            toolTraces:
              result.toolTraces.length === 0
                ? state.toolTraces
                : {
                    ...state.toolTraces,
                    [assistantMessage.id]: result.toolTraces,
                  },
            jaiTraces:
              result.jaiTrace === undefined || result.jaiTrace === null
                ? state.jaiTraces
                : {
                    ...state.jaiTraces,
                    [assistantMessage.id]: result.jaiTrace,
                  },
            memoryUsage:
              result.memoryUsage === undefined ||
              result.memoryUsage === null ||
              result.memoryUsage.items.length === 0
                ? state.memoryUsage
                : {
                    ...state.memoryUsage,
                    [assistantMessage.id]: toMemoryUsageRecord(
                      result.memoryUsage,
                      captureScope,
                    ),
                  },
          };
        });
        const finalMessage = get().messagesByConversation[conversationId]?.find(
          (message) => message.id === assistantMessage.id,
        );
        const finalConversation = get().conversations.find(
          (conversation) => conversation.id === conversationId,
        );
        if (finalMessage !== undefined && finalConversation !== undefined) {
          persistMessageUpdate(finalMessage, finalConversation);
        }

        // JME-6：异步触发记忆提取，不阻塞 UI，也不影响本次回复。
        const lastUserMessage = [...context]
          .reverse()
          .find((message) => message.role === 'user');
        if (lastUserMessage !== undefined && lastUserMessage.content.trim().length > 0) {
          void tryAutoRememberMemory({
            conversationId,
            userMessage: lastUserMessage.content,
            messageId: lastUserMessage.id,
            projectId: captureScope.projectId,
          }).then((receipt) => {
            if (!isConversationActive(conversationId)) {
              return;
            }
            if (
              receipt === null ||
              receipt.status === 'NO_INTENT' ||
              receipt.status === 'NO_MEMORY'
            ) {
              return;
            }
            // The receipt is no longer shown as a banner: the user asked for
            // memory writes to appear inside the answer area instead. Only a
            // short inline note is attached to the assistant message, and
            // only for states that changed (or refused to change) a memory.
            const note = memoryNoteFor(receipt.status);
            if (note === null) {
              return;
            }
            set((previous) => {
              const next: Partial<ChatState> = {
                memoryReceipt: receipt,
                memoryNotes: {
                  ...previous.memoryNotes,
                  [assistantMessage.id]: note,
                },
              };
              // MCE-01B：服务端确认创建了待审候选（PENDING_REVIEW）。
              // 只在候选确实属于当前会话时展示提示，避免快速切换时串味。
              if (
                receipt.status === 'PENDING_REVIEW' &&
                previous.currentConversationId === conversationId
              ) {
                next.captureNotice = {
                  conversationId,
                  count: 1,
                  projectId: captureScope.projectId,
                  projectName: captureScope.projectName,
                };
              }
              return next;
            });
          });
          void scheduleMemoryExtraction({
            conversationId,
            userMessage: lastUserMessage.content,
            assistantMessage: result.content,
            dedupeKey: assistantMessage.id,
          });
        }
        return;
      }

      const label = phaseLabel(result.phase);
      set((state) => {
        const messages = state.messagesByConversation[conversationId] ?? [];
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: updateMessageInList(
              messages,
              assistantMessage.id,
              (message) => ({
                ...message,
                content: failureText(result, accumulated),
                status: 'error',
                isMock: false,
                errorCode: result.phase,
                updatedAt: finishedAt,
              }),
            ),
          },
          isGenerating: false,
          generatingConversationId: null,
          lastChatError: {
            phase: result.phase,
            label,
            message: result.message,
            httpStatus: result.httpStatus,
            providerCode: result.providerCode,
            settledCostMicroCny: result.settledCostMicroCny,
          },
          toolTraces:
            result.toolTraces.length === 0
              ? state.toolTraces
              : {
                  ...state.toolTraces,
                  [assistantMessage.id]: result.toolTraces,
                },
        };
      });
      const failedMessage = get().messagesByConversation[conversationId]?.find(
        (message) => message.id === assistantMessage.id,
      );
      const failedConversation = get().conversations.find(
        (conversation) => conversation.id === conversationId,
      );
      if (failedMessage !== undefined && failedConversation !== undefined) {
        persistMessageUpdate(failedMessage, failedConversation);
      }
    })();

    return assistantMessage.id;
  };

  return {
    conversations: [],
    messagesByConversation: {},
    currentConversationId: null,
    isGenerating: false,
    generatingConversationId: null,
    isHydrated: false,
    isHydrating: false,
    persistenceError: null,
    selection: null,
    lastChatError: null,
    memoryReceipt: null,
    memoryNotes: {},
    memoryUsage: {},
    captureNotice: null,
    reasoningEffort: 'default',
    webSearchEnabled: false,
    webSearchMode: 'auto',
    pinnedConversationIds: [],
    toolTraces: {},
    jaiTraces: {},

    resolveJaiApproval: (requestId, decision) => {
      const resolver = pendingJaiApprovals.get(requestId);
      if (resolver !== undefined) {
        resolver(decision);
      }
    },

    hydrate: async () => {
      if (get().isHydrating || get().isHydrated) {
        return;
      }

      set({ isHydrating: true, persistenceError: null });
      try {
        const repository =
          getChatRepository() ?? (await initializeChatRepository());

        let snapshot: ChatSnapshot;
        if (isChatPersistenceRepository(repository)) {
          snapshot = await repository.loadSnapshot();
        } else {
          const conversations = [...(await repository.listConversations())].sort(
            (left, right) => right.updatedAt - left.updatedAt,
          );
          const messagesByConversation: Record<Id, ChatMessage[]> = {};
          for (const conversation of conversations) {
            messagesByConversation[conversation.id] = [
              ...(await repository.listMessages(conversation.id)),
            ];
          }
          snapshot = { conversations, messagesByConversation };
        }

        const deletedDuringHydrate = [...pendingHydrationDeletes];
        pendingHydrationDeletes.clear();
        const deletedSet = new Set<Id>(deletedDuringHydrate);
        const hydratedConversations = snapshot.conversations.filter(
          (conversation) => !deletedSet.has(conversation.id),
        );

        const now = Date.now();
        const recoveredMessages: ChatMessage[] = [];
        const messagesByConversation: Record<Id, ChatMessage[]> = {};
        for (const conversation of hydratedConversations) {
          messagesByConversation[conversation.id] = (
            snapshot.messagesByConversation[conversation.id] ?? []
          ).map((message) => {
            if (message.status !== 'streaming') {
              return message;
            }
            const recovered: ChatMessage = {
              ...message,
              status: 'stopped',
              errorCode: message.errorCode ?? null,
              updatedAt: now,
            };
            recoveredMessages.push(recovered);
            return recovered;
          });
        }

        const previousCurrentId = get().currentConversationId;
        const nextCurrentId =
          previousCurrentId !== null &&
          hydratedConversations.some(
            (conversation) => conversation.id === previousCurrentId,
          )
            ? previousCurrentId
            : pickNextConversationId(hydratedConversations);

        set({
          conversations: [...hydratedConversations],
          messagesByConversation,
          currentConversationId: nextCurrentId,
          isGenerating: false,
          generatingConversationId: null,
          isHydrated: true,
          isHydrating: false,
          persistenceError: null,
        });

        for (const deletedId of deletedDuringHydrate) {
          enqueuePersistence(async (currentRepository) => {
            await currentRepository.deleteConversation(deletedId);
          });
        }

        for (const message of recoveredMessages) {
          enqueuePersistence(async (currentRepository) => {
            await currentRepository.updateMessage(message);
          });
        }

        void get().refreshSelection();
      } catch (error) {
        logger.error('Chat persistence hydration failed', error);
        set({
          isHydrated: true,
          isHydrating: false,
          persistenceError:
            '无法读取本地数据库，当前会话将只保存在内存中。',
        });
      }
    },

    loadConversationMessages: async (conversationId) => {
      const repository = getChatRepository();
      if (repository === null) {
        return;
      }

      try {
        const messages = await repository.listMessages(conversationId);
        set((state) => ({
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: [...messages],
          },
        }));
      } catch (error) {
        logger.error('Conversation message load failed', error);
        set({
          persistenceError: '无法读取该会话的本地消息。',
        });
      }
    },

    flushPersistence: async () => {
      await persistenceQueue;
    },

    createConversation: () => {
      if (get().isGenerating) {
        get().stopGeneration();
      }

      const state = get();
      const current = state.conversations.find(
        (conversation) => conversation.id === state.currentConversationId,
      );
      const currentMessages =
        current === undefined
          ? []
          : (state.messagesByConversation[current.id] ?? []);

      // 避免点击“新建”产生多个空白会话。
      if (current !== undefined && currentMessages.length === 0) {
        return current.id;
      }

      const now = Date.now();
      const newChatDefault = useProviderStore.getState().newChatDefault;
      const resolvedModelId =
        newChatDefault.mode === 'fixed' && newChatDefault.modelId !== null
          ? newChatDefault.modelId
          : (current?.modelId ?? null);
      const conversation: Conversation = {
        id: createId('conv'),
        title: DEFAULT_TITLE,
        modelId: resolvedModelId,
        createdAt: now,
        updatedAt: now,
        lastMessageAt: null,
      };

      set((previous) => ({
        conversations: [conversation, ...previous.conversations],
        messagesByConversation: {
          ...previous.messagesByConversation,
          [conversation.id]: [],
        },
        currentConversationId: conversation.id,
        reasoningEffort: newChatDefault.reasoningEffort ?? previous.reasoningEffort,
        isGenerating: false,
        generatingConversationId: null,
        lastChatError: null,
      }));

      enqueuePersistence(async (repository) => {
        await repository.insertConversation(conversation);
      });
      return conversation.id;
    },

    selectConversation: (conversationId) => {
      const state = get();
      if (
        !state.conversations.some(
          (conversation) => conversation.id === conversationId,
        )
      ) {
        return false;
      }

      if (
        state.isGenerating &&
        state.generatingConversationId !== conversationId
      ) {
        get().stopGeneration();
      }

      set({ currentConversationId: conversationId, lastChatError: null });
      if (state.messagesByConversation[conversationId] === undefined) {
        void get().loadConversationMessages(conversationId);
      }
      return true;
    },

    deleteConversation: (conversationId) => {
      const state = get();
      const deletingActiveGeneration =
        activeGeneration?.conversationId === conversationId ||
        state.generatingConversationId === conversationId;

      if (deletingActiveGeneration) {
        void useVoiceStore.getState().stopSpeaking();
        const activeSandboxReqId =
          useSandboxStore.getState().activeCommandRequestId;
        if (activeSandboxReqId || useSandboxStore.getState().codingModeEnabled) {
          void cancelCommandById(activeSandboxReqId).catch(() => undefined);
        }
        cancelActiveGeneration();
      }

      const removedMessageIds = new Set<Id>(
        (state.messagesByConversation[conversationId] ?? []).map(
          (message) => message.id,
        ),
      );
      const conversations = get().conversations.filter(
        (conversation) => conversation.id !== conversationId,
      );
      const messagesByConversation = {
        ...get().messagesByConversation,
      };
      delete messagesByConversation[conversationId];

      const currentConversationId =
        get().currentConversationId === conversationId
          ? pickNextConversationId(conversations)
          : get().currentConversationId;

      set((previous) => ({
        conversations,
        messagesByConversation,
        currentConversationId,
        isGenerating: deletingActiveGeneration ? false : previous.isGenerating,
        generatingConversationId: deletingActiveGeneration
          ? null
          : previous.generatingConversationId,
        lastChatError: null,
        pinnedConversationIds: previous.pinnedConversationIds.filter(
          (id) => id !== conversationId,
        ),
        memoryNotes: omitMessageKeys(previous.memoryNotes, removedMessageIds),
        memoryUsage: omitMessageKeys(previous.memoryUsage, removedMessageIds),
        toolTraces: omitMessageKeys(previous.toolTraces, removedMessageIds),
        jaiTraces: omitMessageKeys(previous.jaiTraces, removedMessageIds),
        // 会话已删除：其候选提示一并失效，避免重新创建同名会话时串味。
        captureNotice:
          previous.captureNotice?.conversationId === conversationId
            ? null
            : previous.captureNotice,
      }));

      if (getChatRepository() !== null) {
        enqueuePersistence(async (repository) => {
          await repository.deleteConversation(conversationId);
        });
      } else if (get().isHydrating) {
        pendingHydrationDeletes.add(conversationId);
      }
    },

    sendMessage: async (text, attachments = []) => {
      const rawTrimmed = text.trim();
      const hasAttachments = attachments.length > 0;
      if (rawTrimmed.length === 0 && !hasAttachments) {
        return { ok: false, reason: 'empty' };
      }
      const trimmed =
        rawTrimmed.length > 0 ? rawTrimmed : '请分析我发送的附件。';
      if (get().isGenerating) {
        return { ok: false, reason: 'busy' };
      }

      const existingConversation = get().conversations.find(
        (conversation) => conversation.id === get().currentConversationId,
      );
      const preferredModelId = existingConversation?.modelId ?? null;

      // 发送前先做真实可用性检查：Provider/模型/密钥/价格/预算。
      // 失败时不创建会话与用户消息，直接拒绝发送。
      let selection: ChatSelectionInfo | null = null;
      try {
        const engine = await resolveChatEngine();
        const preflight = await engine.preflight({ preferredModelId });
        if (!preflight.ok) {
          const reason = preflight.reason as ChatFailureReason;
          set({
            lastChatError: {
              phase: preflight.reason,
              label: phaseLabel(preflight.reason),
              message: preflight.message,
              httpStatus: null,
              providerCode: null,
              settledCostMicroCny: 0,
            },
          });
          return { ok: false, reason, message: preflight.message };
        }
        selection = preflight.selection;
      } catch (error) {
        logger.error('Chat preflight failed', error);
        return {
          ok: false,
          reason: 'not_ready',
          message: '对话引擎未就绪，请重启应用后重试。',
        };
      }

      let conversationId = get().currentConversationId;
      let conversation = get().conversations.find(
        (item) => item.id === conversationId,
      );

      if (conversationId === null || conversation === undefined) {
        conversationId = get().createConversation();
        conversation = get().conversations.find(
          (item) => item.id === conversationId,
        );
      }

      if (conversation === undefined) {
        return { ok: false, reason: 'busy' };
      }

      // MCE-01B：以发送时刻的绑定为准；本轮 capture 与记忆检索共用同一作用域。
      const captureScope = {
        projectId: conversation.projectId ?? null,
        projectName: conversation.projectName ?? null,
      };

      const activeConversationId = conversationId;
      const now = Date.now();
      const resolvedAttachments =
        hasAttachments && useSandboxStore.getState().codingModeEnabled
          ? await ensureAttachmentsMountedInSandbox(attachments)
          : attachments;
      // 如果挂载附件等待期间该会话已被删除，直接中止，避免写回数据库导致会话复活。
      if (!isConversationActive(activeConversationId)) {
        return { ok: false, reason: 'aborted', message: '会话已删除。' };
      }
      const existingMessages =
        get().messagesByConversation[activeConversationId] ?? [];
      const isFirstUserMessage = !existingMessages.some(
        (message) => message.role === 'user',
      );
      const userMessage: ChatMessage = {
        id: createId('msg'),
        conversationId: activeConversationId,
        role: 'user',
        content: trimmed,
        status: 'done',
        isMock: false,
        errorCode: null,
        ...(hasAttachments ? { attachments: resolvedAttachments } : {}),
        createdAt: now,
        updatedAt: now,
      };
      const nextMessages = [...existingMessages, userMessage];
      const title = isFirstUserMessage
        ? deriveConversationTitle(trimmed)
        : conversation.title;

      const nextConversations = touchConversation(
        get().conversations,
        activeConversationId,
        now,
        title,
      );

      set((state) => ({
        messagesByConversation: {
          ...state.messagesByConversation,
          [activeConversationId]: nextMessages,
        },
        conversations: nextConversations,
        selection,
        lastChatError: null,
      }));

      const persistedConversation = nextConversations.find(
        (item) => item.id === activeConversationId,
      );
      if (persistedConversation !== undefined) {
        persistMessageAppend(userMessage, persistedConversation);
      }

      beginGeneration(
        activeConversationId,
        nextMessages,
        conversation.modelId ?? preferredModelId,
        conversation.memoryMode !== 'off',
        captureScope,
        hasAttachments ? resolvedAttachments : undefined,
      );
      return { ok: true, conversationId: activeConversationId };
    },

    stopGeneration: () => {
      void useVoiceStore.getState().stopSpeaking();
      const activeSandboxReqId = useSandboxStore.getState().activeCommandRequestId;
      if (activeSandboxReqId || useSandboxStore.getState().codingModeEnabled) {
        void cancelCommandById(activeSandboxReqId).catch(() => undefined);
      }
      const cancelled = cancelActiveGeneration();
      if (cancelled === null) {
        set({ isGenerating: false, generatingConversationId: null });
        return;
      }

      const now = Date.now();
      set((state) => {
        const messages = state.messagesByConversation[cancelled.conversationId];
        if (messages === undefined) {
          return { isGenerating: false, generatingConversationId: null };
        }

        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [cancelled.conversationId]: updateMessageInList(
              messages,
              cancelled.messageId,
              (message) => ({
                ...message,
                status: 'stopped',
                updatedAt: now,
              }),
            ),
          },
          isGenerating: false,
          generatingConversationId: null,
        };
      });

      const stoppedMessage = get().messagesByConversation[
        cancelled.conversationId
      ]?.find((message) => message.id === cancelled.messageId);
      const stoppedConversation = get().conversations.find(
        (conversation) => conversation.id === cancelled.conversationId,
      );
      if (stoppedMessage !== undefined && stoppedConversation !== undefined) {
        persistMessageUpdate(stoppedMessage, stoppedConversation);
      }
    },

    regenerateMessage: (messageId) => {
      const state = get();
      if (state.isGenerating) {
        return false;
      }

      let conversationId: Id | null = null;
      let messageIndex = -1;
      let messages: readonly ChatMessage[] = [];

      for (const [id, items] of Object.entries(
        state.messagesByConversation,
      )) {
        const index = items.findIndex((item) => item.id === messageId);
        if (index >= 0) {
          conversationId = id;
          messageIndex = index;
          messages = items;
          break;
        }
      }

      if (conversationId === null || messageIndex < 0) {
        return false;
      }

      const target = messages[messageIndex];
      if (target === undefined || target.role !== 'assistant') {
        return false;
      }

      const targetConversationId = conversationId;
      const context = messages.slice(0, messageIndex);
      const now = Date.now();
      const lastContextMessage = context[context.length - 1];
      const hasUserMessage = context.some(
        (message) => message.role === 'user',
      );

      const nextConversations = touchConversation(
        get().conversations,
        targetConversationId,
        now,
        hasUserMessage ? undefined : DEFAULT_TITLE,
        lastContextMessage?.createdAt ?? null,
      );

      set((previous) => ({
        messagesByConversation: {
          ...previous.messagesByConversation,
          [targetConversationId]: [...context],
        },
        conversations: nextConversations,
        lastChatError: null,
        // 重新生成会删除该回复及其后的消息，工具轨迹同步丢弃。
        toolTraces: Object.fromEntries(
          Object.entries(previous.toolTraces).filter(
            ([id]) => !messages.slice(messageIndex).some((item) => item.id === id),
          ),
        ),
        jaiTraces: Object.fromEntries(
          Object.entries(previous.jaiTraces).filter(
            ([id]) => !messages.slice(messageIndex).some((item) => item.id === id),
          ),
        ),
      }));

      const persistedConversation = nextConversations.find(
        (conversation) => conversation.id === targetConversationId,
      );
      if (persistedConversation !== undefined) {
        persistTruncateFrom(
          targetConversationId,
          messageId,
          persistedConversation,
        );
      }

      // T1.6：重新生成 = 新请求 + 新的预算预留，不复用旧结算。
      beginGeneration(
        targetConversationId,
        context,
        persistedConversation?.modelId ?? null,
        persistedConversation?.memoryMode !== 'off',
        {
          projectId: persistedConversation?.projectId ?? null,
          projectName: persistedConversation?.projectName ?? null,
        },
      );
      return true;
    },

    deleteMessage: (messageId) => {
      const state = get();
      let conversationId: Id | null = null;
      let messages: readonly ChatMessage[] = [];

      for (const [id, items] of Object.entries(
        state.messagesByConversation,
      )) {
        if (items.some((item) => item.id === messageId)) {
          conversationId = id;
          messages = items;
          break;
        }
      }

      if (conversationId === null) {
        return;
      }

      const targetConversationId = conversationId;
      if (state.generatingConversationId === targetConversationId) {
        get().stopGeneration();
      }

      // stopGeneration may have appended the last streamed chunk; re-read.
      const currentMessages =
        get().messagesByConversation[targetConversationId] ?? messages;
      const remaining = currentMessages.filter(
        (item) => item.id !== messageId,
      );
      const lastMessage = remaining[remaining.length - 1];
      const hasUserMessage = remaining.some(
        (message) => message.role === 'user',
      );
      const now = Date.now();
      const nextConversations = touchConversation(
        get().conversations,
        targetConversationId,
        now,
        hasUserMessage ? undefined : DEFAULT_TITLE,
        lastMessage?.createdAt ?? null,
      );

      set((previous) => {
        // Deleting a message also drops the memory-source record for it:
        // the disclosure describes an answer that no longer exists.
        const nextUsage = { ...previous.memoryUsage };
        delete nextUsage[messageId];
        const nextTraces = { ...previous.toolTraces };
        delete nextTraces[messageId];
        const nextJaiTraces = { ...previous.jaiTraces };
        delete nextJaiTraces[messageId];
        return {
          messagesByConversation: {
            ...previous.messagesByConversation,
            [targetConversationId]: remaining,
          },
          conversations: nextConversations,
          memoryUsage: nextUsage,
          toolTraces: nextTraces,
          jaiTraces: nextJaiTraces,
        };
      });

      const persistedConversation = nextConversations.find(
        (conversation) => conversation.id === targetConversationId,
      );
      if (persistedConversation !== undefined) {
        persistMessageDelete(messageId, persistedConversation);
      }
    },

    setPreferredModel: async (modelId) => {
      const state = get();
      const current = state.conversations.find(
        (conversation) => conversation.id === state.currentConversationId,
      );
      if (current !== undefined) {
        const now = Date.now();
        const updated: Conversation = {
          ...current,
          modelId,
          updatedAt: now,
        };
        set((previous) => ({
          conversations: previous.conversations.map((conversation) =>
            conversation.id === current.id ? updated : conversation,
          ),
        }));
        enqueuePersistence(async (repository) => {
          await repository.updateConversation(updated);
        });
      }
      try {
        const providerRepository =
          getProviderRepository() ?? (await initializeProviderRepository());
        const newChatDefault = useProviderStore.getState().newChatDefault;
        if (newChatDefault.mode !== 'fixed') {
          await providerRepository.setDefaultModelId(modelId);
        }
        // T1.6.2：记录最近使用（app_settings JSON，无需新迁移）。
        await providerRepository.addRecentModelId(modelId);
      } catch (error) {
        logger.error('默认模型设置写入失败', error);
      }
      await get().refreshSelection();
    },

    refreshSelection: async () => {
      try {
        const engine = getChatEngine() ?? (await resolveChatEngine());
        const current = get().conversations.find(
          (conversation) => conversation.id === get().currentConversationId,
        );
        const preflight = await engine.preflight({
          preferredModelId: current?.modelId ?? null,
        });
        set({
          selection: preflight.ok ? preflight.selection : null,
        });
      } catch (error) {
        logger.error('聊天模型选择解析失败', error);
        set({ selection: null });
      }
    },

    clearChatError: () => set({ lastChatError: null }),
    clearMemoryReceipt: () => set({ memoryReceipt: null }),
    clearMemoryNote: (messageId) =>
      set((state) => {
        if (state.memoryNotes[messageId] === undefined) {
          return {};
        }
        const next = { ...state.memoryNotes };
        delete next[messageId];
        return { memoryNotes: next };
      }),

    setConversationMemoryMode: (conversationId, mode) => {
      const conversation = get().conversations.find(
        (item) => item.id === conversationId,
      );
      if (conversation === undefined || conversation.memoryMode === mode) {
        return;
      }
      const updated: Conversation = { ...conversation, memoryMode: mode };
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId ? updated : item,
        ),
      }));
      enqueuePersistence(async (repository) => {
        await repository.updateConversation(updated);
      });
    },

    /**
     * MCE-01B：绑定 / 切换会话项目。
     *
     * projectId 为空（null 或空字符串）= 解绑，切回通用模式。
     * projectName 仅作展示；为空时保留 null，由 UI 回退展示 projectId。
     */
    setConversationProject: (conversationId, project) => {
      const conversation = get().conversations.find(
        (item) => item.id === conversationId,
      );
      if (conversation === undefined) {
        return;
      }
      const projectId =
        project.projectId === null
          ? null
          : project.projectId.trim().length > 0
            ? project.projectId.trim()
            : null;
      const projectName =
        project.projectName === null || project.projectName === undefined
          ? null
          : project.projectName.trim().length > 0
            ? project.projectName.trim()
            : null;
      if (
        (conversation.projectId ?? null) === projectId &&
        (conversation.projectName ?? null) === projectName
      ) {
        return;
      }
      const updated: Conversation = {
        ...conversation,
        projectId,
        projectName,
      };
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId ? updated : item,
        ),
      }));
      enqueuePersistence(async (repository) => {
        await repository.updateConversation(updated);
      });
    },

    /** MCE-01B：解除会话项目绑定（切回通用模式）。 */
    clearConversationProject: (conversationId) => {
      get().setConversationProject(conversationId, { projectId: null });
    },

    clearCaptureNotice: () => set({ captureNotice: null }),

    setReasoningEffort: (value) => set({ reasoningEffort: value }),

    setWebSearchEnabled: (enabled) =>
      set({
        webSearchEnabled: enabled,
        webSearchMode: enabled ? 'on' : 'off',
      }),
    setWebSearchMode: (mode) =>
      set({
        webSearchMode: mode,
        webSearchEnabled: mode === 'on',
      }),
    cycleWebSearchMode: () =>
      set((state) => {
        const next: WebSearchMode =
          state.webSearchMode === 'auto'
            ? 'on'
            : state.webSearchMode === 'on'
              ? 'off'
              : 'auto';
        return {
          webSearchMode: next,
          webSearchEnabled: next === 'on',
        };
      }),
    togglePinConversation: (conversationId) =>
      set((state) => {
        const exists = state.pinnedConversationIds.includes(conversationId);
        return {
          pinnedConversationIds: exists
            ? state.pinnedConversationIds.filter((id) => id !== conversationId)
            : [conversationId, ...state.pinnedConversationIds],
        };
      }),

    reset: () => {
      cancelActiveGeneration();
      pendingHydrationDeletes.clear();
      set({
        conversations: [],
        messagesByConversation: {},
        currentConversationId: null,
        isGenerating: false,
        generatingConversationId: null,
        isHydrated: false,
        isHydrating: false,
        persistenceError: null,
        selection: null,
        lastChatError: null,
        memoryReceipt: null,
        memoryNotes: {},
        memoryUsage: {},
        captureNotice: null,
        reasoningEffort: 'default',
        webSearchEnabled: false,
        webSearchMode: 'auto',
        pinnedConversationIds: [],
        toolTraces: {},
        jaiTraces: {},
      });
    },
  };
});
