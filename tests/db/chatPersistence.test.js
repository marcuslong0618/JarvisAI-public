const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  SqliteChatRepository,
} = require('@/services/repositories/sqliteChatRepository');
const {
  setChatRepository,
} = require('@/services/repositories/chatRepositoryProvider');
const { useChatStore } = require('@/stores/chatStore');
const {
  setChatEngine,
} = require('@/services/ai/chatEngineProvider');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let databasePath;
let db;
let repository;

async function waitFor(predicate, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out after ${timeoutMs}ms`);
}

async function openRepository() {
  db = new NodeSqlDb(databasePath);
  await migrate(db);
  repository = new SqliteChatRepository(db);
  setChatRepository(repository);
}

function fakeEngine() {
  return {
    async preflight() {
      return {
        ok: true,
        selection: {
          providerId: 'prv_t',
          providerName: 'T',
          serviceType: 'pay_as_you_go',
          modelId: 'mdl_t',
          modelName: 'M',
          apiModelId: 'm',
          currency: 'CNY',
          inputPerMtok: 1,
          outputPerMtok: 2,
        },
        budget: {
          totalMicroCny: 20000000,
          usedMicroCny: 0,
          reservedMicroCny: 0,
          remainingMicroCny: 20000000,
          level: 'ok',
        },
      };
    },
    async run({ onDelta, signal }) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (signal.aborted) {
        return {
          ok: false,
          phase: 'aborted',
          message: 'aborted',
          httpStatus: null,
          providerCode: null,
          settledCostMicroCny: 1,
          selection: null,
          toolTraces: [],
        };
      }
      onDelta('持久化测试回复');
      return {
        ok: true,
        content: '持久化测试回复',
        usage: { inputTokens: 5, outputTokens: 4, cachedInputTokens: 0, reasoningTokens: 0 },
        usageSource: 'provider',
        costMicroCny: 13,
        providerRequestId: 'req-1',
        finishReason: 'stop',
        latencyMs: 5,
        selection: null,
        toolTraces: [],
      };
    },
  };
}

beforeEach(async () => {
  setChatEngine(fakeEngine());
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-chat-persistence-'));
  databasePath = path.join(directory, 'jarvisai.db');
  await openRepository();
  useChatStore.getState().reset();
  await useChatStore.getState().hydrate();
});

afterEach(async () => {
  useChatStore.getState().reset();
  setChatEngine(null);
  setChatRepository(null);
  if (db !== undefined) {
    await db.closeAsync();
  }
  rmSync(directory, { force: true, recursive: true });
});

describe('chat store SQLite integration', () => {
  it('persists an empty conversation created from the store', async () => {
    const conversationId = useChatStore.getState().createConversation();
    await useChatStore.getState().flushPersistence();

    const stored = await repository.getConversation(conversationId);
    expect(stored).not.toBeNull();
    expect(stored.title).toBe('新对话');
    expect(await repository.listMessages(conversationId)).toHaveLength(0);
  });

  it('persists conversations and messages across a database reopen', async () => {
    const result = await useChatStore.getState().sendMessage('持久化测试消息');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    await waitFor(() => !useChatStore.getState().isGenerating);
    await useChatStore.getState().flushPersistence();

    const storedConversations = await repository.listConversations();
    expect(storedConversations).toHaveLength(1);
    expect(storedConversations[0].title).toBe('持久化测试消息');
    const storedMessages = await repository.listMessages(result.conversationId);
    expect(storedMessages).toHaveLength(2);
    expect(storedMessages[0].role).toBe('user');
    expect(storedMessages[1].role).toBe('assistant');
    expect(storedMessages[1].content.length).toBeGreaterThan(0);
    expect(storedMessages[1].isMock).toBe(false);

    useChatStore.getState().reset();
    setChatRepository(null);
    await db.closeAsync();
    db = undefined;

    await openRepository();
    await useChatStore.getState().hydrate();

    const state = useChatStore.getState();
    expect(state.isHydrated).toBe(true);
    expect(state.conversations).toHaveLength(1);
    expect(state.currentConversationId).toBe(result.conversationId);
    const restored = state.messagesByConversation[result.conversationId];
    expect(restored).toHaveLength(2);
    expect(restored[0].content).toBe('持久化测试消息');
    expect(restored[1].role).toBe('assistant');
  });

  it('persists a stopped assistant message without losing partial content', async () => {
    const result = await useChatStore.getState().sendMessage('停止生成持久化');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    useChatStore.getState().stopGeneration();
    await useChatStore.getState().flushPersistence();

    const storedMessages = await repository.listMessages(result.conversationId);
    expect(storedMessages).toHaveLength(2);
    expect(storedMessages[1].status).toBe('stopped');
  });

  it('deletes a conversation and its messages through the store', async () => {
    const result = await useChatStore.getState().sendMessage('删除会话测试');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    await waitFor(() => !useChatStore.getState().isGenerating);
    await useChatStore.getState().flushPersistence();

    useChatStore.getState().deleteConversation(result.conversationId);
    await useChatStore.getState().flushPersistence();

    expect(await repository.listConversations()).toHaveLength(0);
    expect(await repository.listMessages(result.conversationId)).toHaveLength(0);
    expect(useChatStore.getState().conversations).toHaveLength(0);
  });

  it('deletes an individual message through the store', async () => {
    const result = await useChatStore.getState().sendMessage('删除单条消息测试');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    await waitFor(() => !useChatStore.getState().isGenerating);
    await useChatStore.getState().flushPersistence();

    const before = await repository.listMessages(result.conversationId);
    expect(before).toHaveLength(2);
    const assistant = before[1];
    useChatStore.getState().deleteMessage(assistant.id);
    await useChatStore.getState().flushPersistence();

    const after = await repository.listMessages(result.conversationId);
    expect(after).toHaveLength(1);
    expect(after[0].role).toBe('user');
  });

  it('permanently deletes conversation and messages without resurrection after DB reopen even with foreign_keys OFF', async () => {
    const first = await useChatStore.getState().sendMessage('要删除的持久化会话');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await waitFor(() => !useChatStore.getState().isGenerating);
    await useChatStore.getState().flushPersistence();

    const messages = await repository.listMessages(first.conversationId);
    expect(messages).toHaveLength(2);

    // Insert a ledger row referencing this conversation and message
    await db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status, usage_source,
         provider_name, model_name, api_model_id, conversation_id, message_id,
         original_currency, original_amount_micro, cost_micro_cny, reserved_micro_cny)
       VALUES (?, ?, 'bp_dev_once', 'dev', 'app', 'success', 'estimated',
               'Test', 'Model', 'm', ?, ?, 'CNY', 100, 100, 100)`,
      ['log_del_test', Date.now(), first.conversationId, messages[1].id],
    );

    // Simulate PRAGMA foreign_keys = OFF on connection
    await db.execAsync('PRAGMA foreign_keys = OFF;');

    useChatStore.getState().deleteConversation(first.conversationId);
    await useChatStore.getState().flushPersistence();

    expect(await repository.listConversations()).toHaveLength(0);
    expect(await repository.listMessages(first.conversationId)).toHaveLength(0);

    // Ledger row is preserved with nulled weak references
    const logRow = await db.getFirstAsync(
      'SELECT id, conversation_id, message_id FROM api_usage_logs WHERE id = ?',
      ['log_del_test'],
    );
    expect(logRow).not.toBeNull();
    expect(logRow.conversation_id).toBeNull();
    expect(logRow.message_id).toBeNull();

    // Close & reopen DB and re-hydrate -> must NOT resurrect
    useChatStore.getState().reset();
    setChatRepository(null);
    await db.closeAsync();
    db = undefined;

    await openRepository();
    await useChatStore.getState().hydrate();

    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(useChatStore.getState().currentConversationId).toBeNull();
  });

  it('prevents resurrection if a conversation is deleted while hydrate is in flight', async () => {
    const first = await useChatStore.getState().sendMessage('hydrate 竞态删除');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await waitFor(() => !useChatStore.getState().isGenerating);
    await useChatStore.getState().flushPersistence();

    // Simulate restart where repository is temporarily unavailable until hydrate resolves
    useChatStore.getState().reset();
    let releaseSnapshot;
    const gate = new Promise((resolve) => {
      releaseSnapshot = resolve;
    });
    const origLoadSnapshot = repository.loadSnapshot.bind(repository);
    repository.loadSnapshot = async () => {
      await gate;
      return origLoadSnapshot();
    };

    const hydratePromise = useChatStore.getState().hydrate();
    // Simulate repo not yet set when delete fires during hydrate
    setChatRepository(null);
    useChatStore.getState().deleteConversation(first.conversationId);
    setChatRepository(repository);
    releaseSnapshot();

    await hydratePromise;
    await useChatStore.getState().flushPersistence();

    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(await repository.listConversations()).toHaveLength(0);
    expect(await repository.listMessages(first.conversationId)).toHaveLength(0);
  });
});
