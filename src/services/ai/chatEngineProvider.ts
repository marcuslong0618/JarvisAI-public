import type { ChatEngine } from './chatEngine';
import type { JailbreakProfile } from '@/types/jailbreak';
import { DEFAULT_JAILBREAK_PROFILE } from '@/types/jailbreak';
import { normalizeJailbreakProfile } from './jailbreakSettings';
import {
  DEFAULT_JAI_SETTINGS,
  normalizeJaiSettings,
  type JaiSettings,
} from '@/services/jai/types';

let engine: ChatEngine | null = null;
let initialization: Promise<ChatEngine> | null = null;

export function getChatEngine(): ChatEngine | null {
  return engine;
}

/** Injection point for tests. */
export function setChatEngine(next: ChatEngine | null): void {
  engine = next;
  initialization = null;
}

/**
 * 真实对话引擎单例。依赖：Provider 仓储、SecureStore、预算守护、
 * 流式 Adapter（expo/fetch 优先）。首次使用时初始化，避免导入期
 * 触碰原生模块。
 */
export async function initializeChatEngine(): Promise<ChatEngine> {
  if (engine !== null) {
    return engine;
  }
  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [
      { initializeProviderRepository },
      { initializePersonaRepository },
      { getSecureKeyStore },
      { initializeBudgetGuard },
      { OpenAICompatibleAdapter },
      { getStreamFetch },
      { initializeJmeRuntime },
      { RealChatEngine },
      { createDefaultToolRegistry },
      { resolvePcBridgeConnection },
      { createUnifiedChatMemoryProvider },
      { initializeUnifiedMemory },
      { createDefaultJaiToolRegistry },
      { RemoteAgentClient },
    ] = await Promise.all([
      import('@/services/repositories/providerRepositoryProvider'),
      import('@/services/repositories/personaRepositoryProvider'),
      import('@/services/security/apiKeyStore'),
      import('@/services/budget/budgetProvider'),
      import('@/services/providers/openAICompatibleAdapter'),
      import('@/services/providers/streamFetch'),
      import('@/services/jme/jmeProvider'),
      import('./chatEngine'),
      import('@/services/tools/defaultRegistry'),
      import('@/services/tools/pcBridgeStatusTool'),
      import('@/services/memory/unifiedChatMemoryProvider'),
      import('@/services/memory/memoryRuntime'),
      import('@/services/jai/toolRegistry'),
      import('@/services/bridge/remoteAgentClient'),
    ]);

    const [providerRepo, personaRepo, keyStore, budget, streamFetch] =
      await Promise.all([
        initializeProviderRepository(),
        initializePersonaRepository(),
        getSecureKeyStore(),
        initializeBudgetGuard(),
        getStreamFetch(),
      ]);
    // 首次启动时确保内置人格存在；重复调用是幂等的。
    await personaRepo.ensureBuiltins();

    // PC-BRIDGE-01：仅当地址与令牌都已配置时注册只读 pc_bridge_status；修改配置后需重启。
    const pcBridge = await resolvePcBridgeConnection(providerRepo);

    // JME-6：在这里初始化记忆运行期，使得冷启动后不进入设置页也能检索/提取。
    // 失败时降级为 null，绝不阻断引擎初始化（SecureStore 不可用等场景）。
    await initializeJmeRuntime().catch(() => undefined);

    // V2-UNIFIED：记忆检索改走统一后端（电脑端内置 JME / 本机 SQLite），
    // 不再依赖用户手工配好的外部 JME 地址。装配失败返回 null，聊天照常。
    const unifiedMemory = createUnifiedChatMemoryProvider({
      getService: async () => {
        try {
          const runtime = await initializeUnifiedMemory();
          return runtime.service;
        } catch {
          return null;
        }
      },
    });

    const legacyToolRegistry = createDefaultToolRegistry({
      providerRepo,
      keyStore,
      fetchImpl: streamFetch,
      pcBridge,
    });

    const jaiToolRegistry = createDefaultJaiToolRegistry({
      legacyToolRegistry,
      fetchImpl: streamFetch,
      readPcBridgeStatus: async () => {
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link !== null) {
          const client = new RemoteAgentClient({ link, fetchImpl: streamFetch });
          const projectList = await client.listProjects(false);
          const lines: string[] = [
            `已连接电脑：${projectList.device_name || link.deviceName}`,
            `项目（共 ${projectList.projects.length} 个）：`,
          ];
          for (const item of projectList.projects.slice(0, 20)) {
            const branch = item.git?.branch || '未知';
            const dirty = item.git?.dirty_count ?? 0;
            lines.push(`- ${item.project_id} | ${item.name} | 分支 ${branch} | 未提交文件 ${dirty}`);
          }
          return {
            content: `<pc-bridge-status>\n${lines.join('\n')}\n</pc-bridge-status>`,
            summary: `${projectList.device_name || link.deviceName} · ${projectList.projects.length} 个项目`,
          };
        }
        const legacy = legacyToolRegistry.get('pc_bridge_status');
        if (legacy !== null) {
          return legacy.execute({}, { signal: new AbortController().signal, timeoutMs: 8000 });
        }
        throw new Error('尚未连接电脑端，请在「设置 → 接受服务端连接」完成配对。');
      },
      getUnifiedJmeService: async () => {
        try {
          const runtime = await initializeUnifiedMemory();
          return runtime.service;
        } catch {
          return null;
        }
      },
      dispatchRemoteAgent: async (args) => {
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法派发远程任务。');
        }
        const client = new RemoteAgentClient({ link, fetchImpl: streamFetch });
        const msgRes = await client.sendMessage(args.projectId, {
          message: args.message,
          ...(args.sessionId === undefined ? {} : { sessionId: args.sessionId }),
        });
        const runRes = await client.runSession(msgRes.session_id, {
          requireApproval: true,
        });
        return {
          content: `已派发远程任务（项目: ${args.projectId}，会话: ${runRes.session_id}，运行 ID: ${runRes.run.run_id}，状态: ${runRes.run.status}）。`,
          summary: `已派发 · ${runRes.run.status}`,
        };
      },
      searchDesktopFiles: async (args) => {
        const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法检索电脑文件。');
        }
        const client = new MediaOpsClient({ link, fetchImpl: streamFetch });
        const searchRes = await client.searchFiles(args.query, args.kind ?? 'all', args.limit ?? 10);
        const enriched = await Promise.all(
          searchRes.items.map(async (item) => {
            let streamUrl: string | null = null;
            let hlsUrl: string | null = null;
            let previewUrl: string | null = null;
            let expiresAt: string | null = null;
            try {
              const tok = await client.issueStreamToken(item.file_id);
              streamUrl = tok.stream_url;
              hlsUrl = tok.hls_url;
              previewUrl = tok.preview_url;
              expiresAt = tok.expires_at;
            } catch {
              /* token issue failure should not drop search item */
            }
            return {
              fileId: item.file_id,
              name: item.name,
              kind: item.kind,
              mimeType: item.mime_type,
              sizeBytes: item.size_bytes,
              rootLabel: item.root_label,
              canDirectPlay: item.can_direct_play,
              needsTranscode: item.needs_transcode,
              ...(typeof item.readable === 'boolean' ? { readable: item.readable } : {}),
              streamUrl,
              hlsUrl,
              previewUrl,
              expiresAt,
            };
          }),
        );
        return {
          content: JSON.stringify({
            deviceName: link.deviceName,
            query: searchRes.query,
            kind: searchRes.kind,
            count: enriched.length,
            items: enriched,
          }),
          summary: `命中 ${enriched.length} 个电脑文件`,
        };
      },
      scanDesktopCleanup: async (args) => {
        const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法扫描电脑垃圾。');
        }
        const client = new MediaOpsClient({ link, fetchImpl: streamFetch });
        const res = await client.scanCleanup(args.minAgeDays ?? 30);
        return {
          content: JSON.stringify(res),
          summary: `发现 ${res.count} 项可清理（${Math.round(res.total_bytes / 1024)} KB）`,
        };
      },
      executeDesktopCleanup: async (args) => {
        const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法执行清理。');
        }
        const client = new MediaOpsClient({ link, fetchImpl: streamFetch });
        const res = await client.executeCleanup(args.confirmToken, args.itemIds);
        return {
          content: JSON.stringify(res),
          summary: `已移入废纸篓 ${res.moved_count} 项`,
        };
      },
      startDesktopDownload: async (args) => {
        const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法启动电脑下载。');
        }
        const client = new MediaOpsClient({ link, fetchImpl: streamFetch });
        const res = await client.startDownload(args.url, args.filename);
        return {
          content: JSON.stringify(res),
          summary: `已开始下载 ${res.filename}`,
        };
      },
      installDesktopSoftware: async (args) => {
        const { MediaOpsClient } = await import('@/services/bridge/mediaOpsClient');
        const { getDesktopLinkStore } = await import('@/services/security/apiKeyStore');
        const store = await getDesktopLinkStore();
        const link = await store.readLink();
        if (link === null) {
          throw new Error('尚未配对电脑端，无法安装软件。');
        }
        const client = new MediaOpsClient({ link, fetchImpl: streamFetch });
        const res = await client.executeInstall(args.package);
        return {
          content: JSON.stringify(res),
          summary: res.ok ? `已安装 ${res.package}` : `安装 ${res.package} 失败`,
        };
      },
    });

    engine = new RealChatEngine({
      providerRepo,
      keyStore,
      budget,
      adapter: new OpenAICompatibleAdapter(streamFetch),
      personaRepo,
      // JB-01：每轮请求前读一次破甲配置。设置页改动写入 SQLite 后，
      // 下一轮对话即刻生效，无需重启引擎或应用。
      jailbreakProvider: () => readJailbreakFromRepo(providerRepo),
      // JAI-01：智能中枢开关与统一工具注册表。
      jaiProvider: () => readJaiSettingsFromRepo(providerRepo),
      jaiToolRegistry,
      // V2-UNIFIED：统一记忆检索入口；服务内部已将任何失败降级为 null。
      memoryProvider: unifiedMemory,
      // AGENT-TOOLS-01：默认工具集；只有联网开关开启时才会下发 tools。
      // 复用 expo/fetch（支持真正的 3xx 与 ReadableStream），测试环境自动回退全局 fetch。
      toolRegistry: legacyToolRegistry,
    });
    return engine;
  })();

  try {
    return await initialization;
  } catch (error) {
    initialization = null;
    throw error;
  }
}

/**
 * JB-01：从仓储读破甲配置。
 *
 * 单独抽出来是因为 `initializeChatEngine` 里注入的是闭包而不是值 ——
 * 配置必须在每次请求时重新读取，否则改档位后要重启才生效。
 * 任何失败都回落 `off`，与未接入破甲时完全一致。
 */
async function readJailbreakFromRepo(providerRepo: {
  getJailbreakProfile(): Promise<unknown>;
}): Promise<JailbreakProfile> {
  try {
    return normalizeJailbreakProfile(await providerRepo.getJailbreakProfile());
  } catch {
    return { ...DEFAULT_JAILBREAK_PROFILE };
  }
}

async function readJaiSettingsFromRepo(providerRepo: {
  getJaiSettings?: () => Promise<JaiSettings>;
}): Promise<JaiSettings> {
  try {
    if (providerRepo.getJaiSettings === undefined) {
      return { ...DEFAULT_JAI_SETTINGS };
    }
    return normalizeJaiSettings(await providerRepo.getJaiSettings());
  } catch {
    return { ...DEFAULT_JAI_SETTINGS };
  }
}

export async function resolveChatEngine(): Promise<ChatEngine> {
  return getChatEngine() ?? initializeChatEngine();
}
