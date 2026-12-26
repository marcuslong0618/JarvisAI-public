import { migrate } from '@/services/database/migrate';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { NodeSqlDb } from '../db/nodeSqlDb';

describe('SqliteChatRepository foreign key guard', () => {
  it('persists message and conversation safely when modelId is unregistered and parent row is missing', async () => {
    const db = new NodeSqlDb(':memory:');
    await db.execAsync('PRAGMA foreign_keys = ON;');
    await migrate(db as never);

    const repo = new SqliteChatRepository(db as never);
    const now = Date.now();
    const conversation = {
      id: 'conv_cloud_1',
      title: '云端模型会话',
      modelId: 'cloud:jarvis-fast',
      memoryMode: 'normal' as const,
      projectId: null,
      projectName: null,
      createdAt: now,
      updatedAt: now,
      lastMessageAt: now,
    };
    const message = {
      id: 'msg_1',
      conversationId: 'conv_cloud_1',
      role: 'user' as const,
      content: '你好',
      status: 'done' as const,
      isMock: false,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
    };

    await expect(
      repo.appendMessageAndUpdateConversation(message, conversation),
    ).resolves.toBeUndefined();

    const savedConv = await repo.getConversation('conv_cloud_1');
    expect(savedConv).not.toBeNull();
    expect(savedConv?.modelId).toBeNull();

    const savedMsgs = await repo.listMessages('conv_cloud_1');
    expect(savedMsgs).toHaveLength(1);
    expect(savedMsgs[0]?.content).toBe('你好');

    await db.closeAsync();
  });
});
