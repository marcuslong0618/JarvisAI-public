import type { EpochMs, Id, MessageStatus } from '@/types/jarvis-contracts';
import type { ChatAttachment } from '@/services/multimodal/types';

export type ChatRole = 'user' | 'assistant';

/**
 * UI-POLISH-02：思考强度档位。
 *
 * `default` 表示不向供应商发送 `reasoning_effort`，沿用模型自身默认行为；
 * `low` / `medium` / `high` 原样透传给 OpenAI 兼容适配器。
 */
export type ReasoningEffort = 'default' | 'low' | 'medium' | 'high';

/**
 * 聊天运行期消息模型。字段与 V1.0.1 的 Message 契约保持对应，
 * 额外增加 `isMock`，用于 UI 明确标记“本地模拟回复”。
 * T1.4 起由 SqliteChatRepository 映射到 messages 表。
 */
export interface ChatMessage {
  id: Id;
  conversationId: Id;
  role: ChatRole;
  content: string;
  status: MessageStatus;
  isMock: boolean;
  /** T1.6：真实请求失败时的阶段码（error 状态下用于重试提示）。 */
  errorCode?: string | null;
  /** JMM-01：本条用户消息附带的图片/文档元信息（仅存沙盒路径，绝不存 Base64）。 */
  attachments?: readonly ChatAttachment[];
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

/**
 * 会话运行期模型。字段与 V1.0.1 的 Conversation 契约对齐，
 * 不包含模型、账本、记忆开关等尚未接入的业务字段。
 * T1.4 起由 SqliteChatRepository 持久化到 conversations 表。
 * T1.6 起 `modelId` 记录该会话选用的模型（NULL = 跟随默认模型）。
 */
export interface Conversation {
  id: Id;
  title: string;
  modelId: Id | null;
  /**
   * JME-MEMORY-CONTEXT-01：本会话是否允许注入长期记忆。
   * 对应 conversations.memory_mode（v1 已存在，无需迁移）。
   */
  memoryMode?: 'normal' | 'off';
  /**
   * MCE-01B：会话绑定的项目 ID。
   * null / undefined / 空字符串都表示「通用模式」（未绑定任何项目）。
   */
  projectId?: string | null;
  /** MCE-01B：项目显示名，仅用于展示；缺失时回退为 projectId。 */
  projectName?: string | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
  lastMessageAt: EpochMs | null;
}

export type ChatFailureReason =
  | 'empty'
  | 'busy'
  | 'aborted'
  | 'not_ready'
  | 'no_provider'
  | 'no_model'
  | 'no_api_key'
  | 'price_missing'
  | 'budget'
  | 'fx_missing';

export type SendMessageResult =
  | { ok: true; conversationId: Id }
  | { ok: false; reason: ChatFailureReason; message?: string };

export interface ConversationSummary {
  conversation: Conversation;
  lastMessage: ChatMessage | null;
  messageCount: number;
}
