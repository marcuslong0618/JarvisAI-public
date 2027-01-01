import type { ChatMessage, Conversation } from '@/types/chat';
import type { Id, MessageStatus } from '@/types/jarvis-contracts';
import type { SqlDb, SqlParam } from '@/services/database/sqlDb';
import type {
  ChatPersistenceRepository,
  ChatSnapshot,
} from './contracts';

type ConversationRow = {
  id: string;
  title: string;
  model_id: string | null;
  memory_mode: string | null;
  /** MCE-01B：项目绑定；NULL = 通用模式。 */
  project_id: string | null;
  project_name: string | null;
  last_message_at: number | null;
  created_at: number;
  updated_at: number;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  seq: number;
  role: string;
  content: string;
  status: string;
  is_mock: number;
  error_code: string | null;
  created_at: number;
  updated_at: number;
};

const MESSAGE_STATUSES: readonly MessageStatus[] = [
  'streaming',
  'done',
  'stopped',
  'error',
];

/**
 * MCE-01B：空字符串与 null 统一为 null，保证「未绑定」只有一种表示。
 */
function asNullableText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function mapConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    modelId: row.model_id,
    memoryMode: row.memory_mode === 'off' ? 'off' : 'normal',
    projectId: asNullableText(row.project_id),
    projectName: asNullableText(row.project_name),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
  };
}

function mapMessage(row: MessageRow): ChatMessage {
  const status = MESSAGE_STATUSES.includes(row.status as MessageStatus)
    ? (row.status as MessageStatus)
    : 'error';
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: row.content,
    status,
    isMock: row.is_mock === 1,
    errorCode: row.error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const CONVERSATION_SELECT = `
  SELECT id, title, model_id, memory_mode, project_id, project_name,
         last_message_at, created_at, updated_at
  FROM conversations
`;

const MESSAGE_SELECT = `
  SELECT id, conversation_id, seq, role, content, status, is_mock,
         error_code, created_at, updated_at
  FROM messages
`;

export class SqliteChatRepository implements ChatPersistenceRepository {
  constructor(private readonly db: SqlDb) {}

  async listConversations(): Promise<readonly Conversation[]> {
    const rows = await this.db.getAllAsync<ConversationRow>(
      `${CONVERSATION_SELECT} ORDER BY updated_at DESC, id ASC`,
    );
    return rows.map(mapConversation);
  }

  async getConversation(id: Id): Promise<Conversation | null> {
    const row = await this.db.getFirstAsync<ConversationRow>(
      `${CONVERSATION_SELECT} WHERE id = ?`,
      [id],
    );
    return row === null ? null : mapConversation(row);
  }

  private async resolvePersistedModelId(
    modelId: string | null,
  ): Promise<string | null> {
    const normalized = asNullableText(modelId);
    if (normalized === null) {
      return null;
    }
    const row = await this.db.getFirstAsync<{ id: string }>(
      'SELECT id FROM models WHERE id = ? LIMIT 1',
      [normalized],
    );
    return row === null ? null : row.id;
  }

  private async ensureConversationExists(
    conversation: Conversation,
  ): Promise<void> {
    const persistedModelId = await this.resolvePersistedModelId(
      conversation.modelId,
    );
    await this.db.runAsync(
      `INSERT OR IGNORE INTO conversations
        (id, title, model_id, ledger, memory_mode, is_archived,
         project_id, project_name, last_message_at, created_at, updated_at)
        VALUES (?, ?, ?, 'runtime', ?, 0, ?, ?, ?, ?, ?)`,
      [
        conversation.id,
        conversation.title,
        persistedModelId,
        conversation.memoryMode === 'off' ? 'off' : 'normal',
        asNullableText(conversation.projectId),
        asNullableText(conversation.projectName),
        conversation.lastMessageAt,
        conversation.createdAt,
        conversation.updatedAt,
      ],
    );
  }

  async insertConversation(conversation: Conversation): Promise<void> {
    await this.ensureConversationExists(conversation);
  }

  async updateConversation(conversation: Conversation): Promise<void> {
    const persistedModelId = await this.resolvePersistedModelId(
      conversation.modelId,
    );
    await this.db.runAsync(
      `UPDATE conversations
        SET title = ?, model_id = ?, memory_mode = ?,
            project_id = ?, project_name = ?,
            last_message_at = ?, updated_at = ?
        WHERE id = ?`,
      [
        conversation.title,
        persistedModelId,
        conversation.memoryMode === 'off' ? 'off' : 'normal',
        asNullableText(conversation.projectId),
        asNullableText(conversation.projectName),
        conversation.lastMessageAt,
        conversation.updatedAt,
        conversation.id,
      ],
    );
  }

  async deleteConversation(id: Id): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      // Explicitly null out weak references (preserve ledger & memory rows per schema semantics)
      // so deletion stays clean even if PRAGMA foreign_keys is unexpectedly disabled.
      await this.db.runAsync(
        'UPDATE api_usage_logs SET conversation_id = NULL, message_id = NULL WHERE conversation_id = ?',
        [id],
      );
      await this.db.runAsync(
        'UPDATE budget_reservations SET conversation_id = NULL WHERE conversation_id = ?',
        [id],
      );
      await this.db.runAsync(
        'UPDATE memories SET source_conversation_id = NULL, source_message_id = NULL WHERE source_conversation_id = ?',
        [id],
      );
      await this.db.runAsync(
        'UPDATE memory_candidates SET source_conversation_id = NULL, source_message_id = NULL WHERE source_conversation_id = ?',
        [id],
      );
      await this.db.runAsync('DELETE FROM messages WHERE conversation_id = ?', [
        id,
      ]);
      await this.db.runAsync('DELETE FROM conversations WHERE id = ?', [id]);
    });
  }

  async listMessages(
    conversationId: Id,
    options: { limit?: number; beforeMs?: number } = {},
  ): Promise<readonly ChatMessage[]> {
    const params: SqlParam[] = [conversationId];
    let sql = `${MESSAGE_SELECT} WHERE conversation_id = ?`;

    if (options.beforeMs !== undefined) {
      sql += ' AND created_at < ?';
      params.push(options.beforeMs);
    }

    if (options.limit !== undefined) {
      sql += ' ORDER BY created_at DESC, seq DESC LIMIT ?';
      params.push(options.limit);
      const rows = await this.db.getAllAsync<MessageRow>(sql, params);
      return rows.reverse().map(mapMessage);
    }

    sql += ' ORDER BY created_at ASC, seq ASC';
    const rows = await this.db.getAllAsync<MessageRow>(sql, params);
    return rows.map(mapMessage);
  }

  async insertMessage(message: ChatMessage): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO messages
        (id, conversation_id, seq, role, content, status, model_id,
         model_name_snapshot, route_reason, error_code, is_mock,
         created_at, updated_at)
       VALUES (
         ?, ?,
         COALESCE((SELECT MAX(seq) + 1 FROM messages WHERE conversation_id = ?), 1),
         ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?
       )`,
      [
        message.id,
        message.conversationId,
        message.conversationId,
        message.role,
        message.content,
        message.status,
        message.errorCode ?? null,
        message.isMock ? 1 : 0,
        message.createdAt,
        message.updatedAt,
      ],
    );
  }

  async updateMessage(message: ChatMessage): Promise<void> {
    await this.db.runAsync(
      `UPDATE messages
       SET content = ?, status = ?, is_mock = ?, error_code = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        message.content,
        message.status,
        message.isMock ? 1 : 0,
        message.errorCode ?? null,
        message.updatedAt,
        message.id,
      ],
    );
  }

  async deleteMessage(id: Id): Promise<void> {
    await this.db.runAsync('DELETE FROM messages WHERE id = ?', [id]);
  }

  async loadSnapshot(): Promise<ChatSnapshot> {
    const conversations = await this.listConversations();
    const messagesByConversation: Record<Id, ChatMessage[]> = {};

    for (const conversation of conversations) {
      messagesByConversation[conversation.id] = [
        ...(await this.listMessages(conversation.id)),
      ];
    }

    return { conversations, messagesByConversation };
  }

  async appendMessageAndUpdateConversation(
    message: ChatMessage,
    conversation: Conversation,
  ): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.ensureConversationExists(conversation);
      await this.insertMessage(message);
      await this.updateConversation(conversation);
    });
  }

  async updateMessageAndConversation(
    message: ChatMessage,
    conversation: Conversation,
  ): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.updateMessage(message);
      await this.updateConversation(conversation);
    });
  }

  async deleteMessageAndUpdateConversation(
    messageId: Id,
    conversation: Conversation,
  ): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.deleteMessage(messageId);
      await this.updateConversation(conversation);
    });
  }

  async truncateMessagesFromAndUpdateConversation(
    conversationId: Id,
    messageId: Id,
    conversation: Conversation,
  ): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      const target = await this.db.getFirstAsync<{ seq: number }>(
        'SELECT seq FROM messages WHERE id = ? AND conversation_id = ?',
        [messageId, conversationId],
      );

      if (target !== null) {
        await this.db.runAsync(
          'DELETE FROM messages WHERE conversation_id = ? AND seq >= ?',
          [conversationId, target.seq],
        );
      }

      await this.updateConversation(conversation);
    });
  }
}
