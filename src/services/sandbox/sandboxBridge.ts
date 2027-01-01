import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import {
  BINDER_WRITE_CHUNK_BYTES,
  DEFAULT_FILE_CHUNK_BYTES,
  LARGE_FILE_READONLY_BYTES,
  RUNTIME_STABILITY_WINDOW_MS,
  type LkgSnapshot,
  type PluginCapability,
  type SandboxExecV2Options,
  type SandboxFileEntry,
  type SandboxFileReadResult,
  type SandboxKeepAliveStatus,
  type SandboxSearchResult,
  type SandboxStreamChunkEvent,
  type SandboxWorkspaceListResult,
  type SandboxWorkspaceMeta,
  type SandboxWorkspaceMutationResult,
  type SandboxWriteResult,
} from './sandboxTypes';

export type {
  LkgSnapshot,
  PluginCapability,
  SandboxExecV2Options,
  SandboxFileEntry,
  SandboxFileReadResult,
  SandboxKeepAliveStatus,
  SandboxSearchResult,
  SandboxStreamChunkEvent,
  SandboxWorkspaceListResult,
  SandboxWorkspaceMeta,
  SandboxWorkspaceMutationResult,
  SandboxWriteResult,
};

export interface SandboxRuntimeStatus {
  available: boolean;
  version: string | null;
}

export interface SandboxEnvConfig {
  schemaVersion?: number;
  workspacePath?: string;
  runtimes?: {
    python3?: SandboxRuntimeStatus;
    node?: SandboxRuntimeStatus;
    git?: SandboxRuntimeStatus;
  };
}

export interface SandboxStatus {
  supported: boolean;
  platform: string;
  primaryAbi: string;
  supportedAbis: readonly string[];
  isEmulatorAbi: boolean;
  pluginPackage: string;
  pluginInstalled: boolean;
  pluginBound?: boolean;
  rootfsReady?: boolean;
  pluginVersion: string | null;
  aidlVersion?: number;
  capabilities?: readonly PluginCapability[];
  activeWorkspaceId?: string;
  workspacePath: string;
  envConfig: SandboxEnvConfig;
  foregroundServiceRunning: boolean;
}

export interface PluginStatus {
  installed: boolean;
  bound: boolean;
  rootfsReady: boolean;
  pythonVersion: string | null;
  nodeVersion: string | null;
  gitVersion: string | null;
  pluginVersion?: string | null;
  aidlVersion?: number;
  capabilities?: readonly PluginCapability[];
  activeWorkspaceId?: string;
  abi?: string;
  nativeBinariesReady?: boolean;
}

export interface BootstrapResult {
  ok: boolean;
  exitCode: number;
  errorMessage: string | null;
}

export interface JarvisSandboxEvent {
  type: 'stdout' | 'stderr' | 'meta' | 'complete';
  requestId: string;
  stream?: 'stdout' | 'stderr' | 'meta';
  chunk?: string;
  exitCode?: number;
  errorMessage?: string | null;
}

export interface SandboxExecResult {
  status:
    | 'plugin_not_installed'
    | 'plugin_bridge_ready'
    | 'ok'
    | 'error'
    | 'unsupported_platform';
  exitCode: number;
  stdout: string;
  stderr: string;
  pluginPackage: string;
  primaryAbi: string;
  cwd: string;
  requestId?: string;
  workspaceName?: string;
  durationMs?: number;
  timedOut?: boolean;
  cancelled?: boolean;
}

interface NativeJarvisSandboxSpec {
  getSandboxStatus(): Promise<{
    primaryAbi: string;
    supportedAbis: string[];
    isEmulatorAbi: boolean;
    pluginPackage: string;
    pluginInstalled: boolean;
    pluginBound?: boolean;
    rootfsReady?: boolean;
    pluginVersion: string | null;
    aidlVersion?: number;
    capabilities?: PluginCapability[];
    activeWorkspaceId?: string;
    workspacePath: string;
    envConfig: SandboxEnvConfig;
    foregroundServiceRunning: boolean;
  }>;
  getPluginStatus(): Promise<PluginStatus>;
  bootstrapRuntime(): Promise<BootstrapResult>;
  execCommand(command: string, workspaceName: string): Promise<SandboxExecResult>;
  execCommandV2?(requestId: string, optionsJson: string): Promise<SandboxExecResult>;
  cancelCommand(): Promise<boolean>;
  cancelCommandById?(requestId: string): Promise<boolean>;
  manageWorkspaces?(actionJson: string): Promise<string>;
  workspaceFileOp?(opJson: string): Promise<string>;
  exportWorkspaceFileToCache?(workspaceId: string | null, relPath: string): Promise<string>;
  manageRuntimeHealth?(actionJson: string): Promise<string>;
  getKeepAliveStatus?(): Promise<SandboxKeepAliveStatus>;
  openBatteryOptimizationSettings?(): Promise<boolean>;
  listWorkspaceFiles(relPath: string): Promise<SandboxFileEntry[]>;
  readWorkspaceFile(relPath: string): Promise<string>;
  writeWorkspaceFile(relPath: string, content: string): Promise<SandboxWriteResult>;
  execInPlugin(command: string, cwd: string | null): Promise<SandboxExecResult>;
  startAgentForegroundService(taskTitle: string | null): Promise<boolean>;
  stopAgentForegroundService(): Promise<boolean>;
}

export const MINI_LINUX_PLUGIN_PACKAGE = 'cn.trumpcard.jarvis.minilinux';
export const MINI_LINUX_RELEASES_URL =
  'https://github.com/marcuslong0618/jarvis-minilinux-plugin/releases';
/** 可选直链（预留后续指向 https://dl.trumpcard.cn/releases/plugins/jarvis-minilinux-plugin-v0.2.0-arm64-v8a.apk），留空时自动回退到 MINI_LINUX_RELEASES_URL。 */
export const MINI_LINUX_DIRECT_APK_URL = '';

export function getMiniLinuxDownloadUrl(): string {
  const direct = MINI_LINUX_DIRECT_APK_URL.trim();
  return direct.length > 0 ? direct : MINI_LINUX_RELEASES_URL;
}

function getNativeModule(): NativeJarvisSandboxSpec | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  const mod = NativeModules.JarvisSandbox as NativeJarvisSandboxSpec | undefined;
  return mod ?? null;
}

function createUnsupportedStatus(): SandboxStatus {
  return {
    supported: false,
    platform: Platform.OS,
    primaryAbi: Platform.OS === 'android' ? 'unavailable' : Platform.OS,
    supportedAbis: [],
    isEmulatorAbi: false,
    pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
    pluginInstalled: false,
    pluginBound: false,
    rootfsReady: false,
    pluginVersion: null,
    aidlVersion: 0,
    capabilities: [],
    activeWorkspaceId: 'default',
    workspacePath: '/workspace (仅 Android 原生工程可用)',
    envConfig: {
      schemaVersion: 1,
      runtimes: {
        python3: { available: false, version: null },
        node: { available: false, version: null },
        git: { available: false, version: null },
      },
    },
    foregroundServiceRunning: false,
  };
}

function createDefaultHealthSnapshot(): LkgSnapshot {
  return {
    schemaVersion: 1,
    runtimeState: 'NORMAL',
    consecutiveCrashes: 0,
    currentBootStartedAt: null,
    stabilityWindowMs: RUNTIME_STABILITY_WINDOW_MS,
    isCurrentBootStable: true,
    lastKnownGood: null,
    lastFailureReason: null,
    lastFailureAt: null,
  };
}

function defaultWorkspaceMeta(): SandboxWorkspaceMeta {
  const now = Date.now();
  return {
    id: 'default',
    name: 'default',
    createdAt: now,
    updatedAt: now,
    sizeBytes: 0,
    fileCount: 0,
    isActive: true,
  };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getSandboxStatus(): Promise<SandboxStatus> {
  const mod = getNativeModule();
  if (!mod) {
    return createUnsupportedStatus();
  }
  const raw = await mod.getSandboxStatus();
  return {
    supported: true,
    platform: 'android',
    primaryAbi: raw.primaryAbi,
    supportedAbis: raw.supportedAbis ?? [],
    isEmulatorAbi: Boolean(raw.isEmulatorAbi),
    pluginPackage: raw.pluginPackage || MINI_LINUX_PLUGIN_PACKAGE,
    pluginInstalled: Boolean(raw.pluginInstalled),
    pluginBound: Boolean(raw.pluginBound),
    rootfsReady: Boolean(raw.rootfsReady),
    pluginVersion: raw.pluginVersion ?? null,
    aidlVersion: typeof raw.aidlVersion === 'number' ? raw.aidlVersion : raw.pluginInstalled ? 1 : 0,
    capabilities: Array.isArray(raw.capabilities) ? raw.capabilities : [],
    activeWorkspaceId: raw.activeWorkspaceId || 'default',
    workspacePath: raw.workspacePath,
    envConfig: raw.envConfig ?? {},
    foregroundServiceRunning: Boolean(raw.foregroundServiceRunning),
  };
}

export async function getPluginStatus(): Promise<PluginStatus> {
  const mod = getNativeModule();
  if (!mod || typeof mod.getPluginStatus !== 'function') {
    return {
      installed: false,
      bound: false,
      rootfsReady: false,
      pythonVersion: null,
      nodeVersion: null,
      gitVersion: null,
      aidlVersion: 0,
      capabilities: [],
      activeWorkspaceId: 'default',
    };
  }
  return mod.getPluginStatus();
}

export async function bootstrapRuntime(): Promise<BootstrapResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.bootstrapRuntime !== 'function') {
    throw new Error('当前平台不支持 Android 原生 Mini-Linux 插件初始化。');
  }
  return mod.bootstrapRuntime();
}

export async function execCommand(
  command: string,
  workspaceName = 'default',
): Promise<SandboxExecResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.execCommand !== 'function') {
    return {
      status: 'unsupported_platform',
      exitCode: -1,
      stdout: '',
      stderr: '当前运行环境不支持 Android 原生沙盒插件调用。',
      pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
      primaryAbi: Platform.OS,
      cwd: workspaceName,
    };
  }
  return mod.execCommand(command, workspaceName);
}

export async function execCommandStream(
  options: SandboxExecV2Options,
  onChunk?: (event: SandboxStreamChunkEvent) => void,
): Promise<SandboxExecResult> {
  const mod = getNativeModule();
  const workspaceId = options.workspaceId?.trim() || 'default';
  if (!mod) {
    return {
      status: 'unsupported_platform',
      exitCode: -1,
      stdout: '',
      stderr: '当前运行环境不支持 Android 原生沙盒插件调用。',
      pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
      primaryAbi: Platform.OS,
      cwd: options.cwd ?? workspaceId,
      workspaceName: workspaceId,
      durationMs: 0,
    };
  }

  const requestId =
    options.requestId?.trim() ||
    `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const unsubscribe = onChunk
    ? subscribeSandboxEvents((event) => {
        if (event.requestId !== requestId) return;
        if (
          (event.type === 'stdout' || event.type === 'stderr' || event.type === 'meta') &&
          typeof event.chunk === 'string'
        ) {
          onChunk({
            requestId,
            stream: event.type,
            chunk: event.chunk,
          });
        }
      })
    : null;

  const startedAt = Date.now();
  try {
    if (typeof mod.execCommandV2 === 'function') {
      const payload = JSON.stringify({
        command: options.command,
        workspaceId,
        cwd: options.cwd ?? '',
        timeoutMs: options.timeoutMs ?? 60_000,
        envJson: options.env ? JSON.stringify(options.env) : null,
      });
      const res = await mod.execCommandV2(requestId, payload);
      return {
        ...res,
        requestId: res.requestId ?? requestId,
        durationMs: typeof res.durationMs === 'number' ? res.durationMs : Date.now() - startedAt,
      };
    }

    // Legacy v0.1.0 fallback
    const res = await mod.execCommand(options.command, workspaceId);
    return {
      ...res,
      requestId: res.requestId ?? requestId,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    unsubscribe?.();
  }
}

export async function cancelCommand(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod || typeof mod.cancelCommand !== 'function') {
    return false;
  }
  return mod.cancelCommand();
}

export async function cancelCommandById(requestId?: string | null): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  const trimmed = requestId?.trim();
  if (trimmed && typeof mod.cancelCommandById === 'function') {
    return mod.cancelCommandById(trimmed);
  }
  if (typeof mod.cancelCommand === 'function') {
    return mod.cancelCommand();
  }
  return false;
}

export async function listWorkspaces(): Promise<SandboxWorkspaceListResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageWorkspaces !== 'function') {
    return {
      ok: true,
      activeWorkspaceId: 'default',
      workspaces: [defaultWorkspaceMeta()],
    };
  }
  const raw = await mod.manageWorkspaces(JSON.stringify({ action: 'list' }));
  return safeJsonParse<SandboxWorkspaceListResult>(raw, {
    ok: false,
    activeWorkspaceId: 'default',
    workspaces: [defaultWorkspaceMeta()],
    errorMessage: '解析工作区列表失败',
  });
}

export async function createWorkspace(name: string): Promise<SandboxWorkspaceMutationResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageWorkspaces !== 'function') {
    throw new Error('当前环境不支持多工作区管理。');
  }
  const raw = await mod.manageWorkspaces(JSON.stringify({ action: 'create', name }));
  const parsed = safeJsonParse<SandboxWorkspaceMutationResult>(raw, {
    ok: false,
    activeWorkspaceId: 'default',
    errorMessage: '创建工作区响应解析失败',
  });
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '创建工作区失败');
  }
  return parsed;
}

export async function switchWorkspace(idOrName: string): Promise<SandboxWorkspaceMutationResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageWorkspaces !== 'function') {
    return {
      ok: true,
      activeWorkspaceId: idOrName.trim() || 'default',
    };
  }
  const raw = await mod.manageWorkspaces(JSON.stringify({ action: 'switch', id: idOrName }));
  const parsed = safeJsonParse<SandboxWorkspaceMutationResult>(raw, {
    ok: false,
    activeWorkspaceId: 'default',
    errorMessage: '切换工作区响应解析失败',
  });
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '切换工作区失败');
  }
  return parsed;
}

export async function renameWorkspace(
  id: string,
  newName: string,
): Promise<SandboxWorkspaceMutationResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageWorkspaces !== 'function') {
    throw new Error('当前环境不支持重命名工作区。');
  }
  const raw = await mod.manageWorkspaces(
    JSON.stringify({ action: 'rename', id, newName }),
  );
  const parsed = safeJsonParse<SandboxWorkspaceMutationResult>(raw, {
    ok: false,
    activeWorkspaceId: 'default',
    errorMessage: '重命名工作区响应解析失败',
  });
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '重命名工作区失败');
  }
  return parsed;
}

export async function deleteWorkspace(id: string): Promise<SandboxWorkspaceMutationResult> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageWorkspaces !== 'function') {
    throw new Error('当前环境不支持删除工作区。');
  }
  const raw = await mod.manageWorkspaces(JSON.stringify({ action: 'delete', id }));
  const parsed = safeJsonParse<SandboxWorkspaceMutationResult>(raw, {
    ok: false,
    activeWorkspaceId: 'default',
    errorMessage: '删除工作区响应解析失败',
  });
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '删除工作区失败');
  }
  return parsed;
}

export function subscribeSandboxEvents(
  onEvent: (event: JarvisSandboxEvent) => void,
): () => void {
  const mod = getNativeModule();
  if (!mod) {
    return () => undefined;
  }
  const emitter = new NativeEventEmitter(NativeModules.JarvisSandbox);
  const sub = emitter.addListener('JarvisSandboxEvent', (raw) => {
    onEvent(raw as JarvisSandboxEvent);
  });
  return () => sub.remove();
}

export function subscribeSandboxDisconnected(
  onDisconnected: (reason: string) => void,
): () => void {
  const mod = getNativeModule();
  if (!mod) {
    return () => undefined;
  }
  const emitter = new NativeEventEmitter(NativeModules.JarvisSandbox);
  const sub = emitter.addListener('JarvisSandboxDisconnected', (raw) => {
    const reason =
      typeof raw === 'string'
        ? raw
        : typeof (raw as { reason?: unknown } | null)?.reason === 'string'
          ? String((raw as { reason: string }).reason)
          : 'service_disconnected';
    onDisconnected(reason);
  });
  return () => sub.remove();
}

export async function listWorkspaceFiles(relPath = ''): Promise<SandboxFileEntry[]> {
  const mod = getNativeModule();
  if (!mod) {
    return [];
  }
  return mod.listWorkspaceFiles(relPath);
}

export async function listWorkspaceFilesV2(params: {
  workspaceId?: string;
  path?: string;
  recursive?: boolean;
  maxDepth?: number;
} = {}): Promise<SandboxFileEntry[]> {
  const mod = getNativeModule();
  if (!mod) {
    return [];
  }
  if (typeof mod.workspaceFileOp === 'function') {
    const raw = await mod.workspaceFileOp(
      JSON.stringify({
        action: 'list',
        workspaceId: params.workspaceId ?? 'default',
        path: params.path ?? '',
        recursive: Boolean(params.recursive),
        maxDepth: params.maxDepth ?? 3,
      }),
    );
    const parsed = safeJsonParse<{
      ok?: boolean;
      entries?: SandboxFileEntry[];
      errorMessage?: string;
    }>(raw, {});
    if (parsed.ok === false) {
      throw new Error(parsed.errorMessage || '读取工作区目录失败');
    }
    return parsed.entries ?? [];
  }
  return mod.listWorkspaceFiles(params.path ?? '');
}

export async function readWorkspaceFile(relPath: string): Promise<string> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('当前平台不支持 Android 原生沙盒工作区。');
  }
  return mod.readWorkspaceFile(relPath);
}

export async function readWorkspaceFileChunk(params: {
  workspaceId?: string;
  path: string;
  offsetBytes?: number;
  maxBytes?: number;
  startLine?: number;
  endLine?: number;
}): Promise<SandboxFileReadResult> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('当前平台不支持 Android 原生沙盒工作区。');
  }
  if (typeof mod.workspaceFileOp === 'function') {
    const raw = await mod.workspaceFileOp(
      JSON.stringify({
        action: 'read',
        workspaceId: params.workspaceId ?? 'default',
        path: params.path,
        offsetBytes: params.offsetBytes ?? 0,
        maxBytes: params.maxBytes ?? DEFAULT_FILE_CHUNK_BYTES,
        ...(typeof params.startLine === 'number' ? { startLine: params.startLine } : {}),
        ...(typeof params.endLine === 'number' ? { endLine: params.endLine } : {}),
      }),
    );
    const parsed = safeJsonParse<SandboxFileReadResult>(raw, {
      ok: false,
      path: params.path,
      content: '',
      totalBytes: 0,
      totalLines: 0,
      offsetBytes: 0,
      readBytes: 0,
      truncated: false,
      readOnlyLargeFile: false,
      errorMessage: '读取文件响应解析失败',
    });
    if (!parsed.ok) {
      throw new Error(parsed.errorMessage || '读取文件失败');
    }
    return parsed;
  }

  // Fallback for legacy native module
  const full = await mod.readWorkspaceFile(params.path);
  const allLines = full.split(/\r?\n/);
  const totalBytes = full.length;
  let content = full;
  let truncated = false;
  if (typeof params.startLine === 'number' || typeof params.endLine === 'number') {
    const start = Math.max(1, params.startLine ?? 1);
    const end = Math.min(allLines.length, params.endLine ?? allLines.length);
    content = allLines.slice(start - 1, end).join('\n');
    truncated = start > 1 || end < allLines.length;
  } else {
    const offset = Math.max(0, params.offsetBytes ?? 0);
    const maxBytes = Math.max(1024, params.maxBytes ?? DEFAULT_FILE_CHUNK_BYTES);
    content = full.slice(offset, offset + maxBytes);
    truncated = offset + content.length < totalBytes;
  }
  return {
    ok: true,
    path: params.path,
    content,
    totalBytes,
    totalLines: allLines.length,
    ...(typeof params.startLine === 'number' ? { startLine: params.startLine } : {}),
    ...(typeof params.endLine === 'number' ? { endLine: params.endLine } : {}),
    offsetBytes: params.offsetBytes ?? 0,
    readBytes: content.length,
    truncated,
    readOnlyLargeFile: totalBytes > LARGE_FILE_READONLY_BYTES,
  };
}

export async function writeWorkspaceFile(
  relPath: string,
  content: string,
): Promise<SandboxWriteResult> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('当前平台不支持 Android 原生沙盒工作区。');
  }
  return mod.writeWorkspaceFile(relPath, content);
}

export async function writeWorkspaceFileV2(params: {
  workspaceId?: string;
  path: string;
  content: string;
}): Promise<SandboxWriteResult> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('当前平台不支持 Android 原生沙盒工作区。');
  }
  if (typeof mod.workspaceFileOp !== 'function') {
    return mod.writeWorkspaceFile(params.path, params.content);
  }

  const workspaceId = params.workspaceId ?? 'default';
  const content = params.content;
  if (content.length <= BINDER_WRITE_CHUNK_BYTES) {
    const raw = await mod.workspaceFileOp(
      JSON.stringify({
        action: 'write',
        workspaceId,
        path: params.path,
        content,
        append: false,
      }),
    );
    const parsed = safeJsonParse<SandboxWriteResult & { errorMessage?: string }>(raw, {
      ok: false,
      path: params.path,
      bytes: 0,
      errorMessage: '写入文件响应解析失败',
    });
    if (!parsed.ok) {
      throw new Error(parsed.errorMessage || '写入文件失败');
    }
    return parsed;
  }

  // Chunk large files across Binder to prevent TransactionTooLargeException
  let offset = 0;
  let totalWritten = 0;
  let finalPath = params.path;
  while (offset < content.length) {
    const slice = content.slice(offset, offset + BINDER_WRITE_CHUNK_BYTES);
    const raw = await mod.workspaceFileOp(
      JSON.stringify({
        action: 'write',
        workspaceId,
        path: params.path,
        content: slice,
        append: offset > 0,
      }),
    );
    const parsed = safeJsonParse<SandboxWriteResult & { errorMessage?: string }>(raw, {
      ok: false,
      path: params.path,
      bytes: 0,
      errorMessage: '分片写入文件失败',
    });
    if (!parsed.ok) {
      throw new Error(parsed.errorMessage || '分片写入文件失败');
    }
    totalWritten += parsed.bytes;
    finalPath = parsed.path;
    offset += BINDER_WRITE_CHUNK_BYTES;
  }
  return {
    ok: true,
    path: finalPath,
    bytes: totalWritten,
    totalBytes: totalWritten,
  };
}

export async function createWorkspaceDirectory(
  relPath: string,
  workspaceId = 'default',
): Promise<{ ok: boolean; path: string }> {
  const mod = getNativeModule();
  if (!mod || typeof mod.workspaceFileOp !== 'function') {
    throw new Error('当前环境不支持创建工作区目录。');
  }
  const raw = await mod.workspaceFileOp(
    JSON.stringify({ action: 'mkdir', workspaceId, path: relPath }),
  );
  const parsed = safeJsonParse<{ ok?: boolean; path?: string; errorMessage?: string }>(raw, {});
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '创建目录失败');
  }
  return { ok: true, path: parsed.path ?? relPath };
}

export async function deleteWorkspaceEntry(
  relPath: string,
  workspaceId = 'default',
): Promise<{ ok: boolean; path: string }> {
  const mod = getNativeModule();
  if (!mod || typeof mod.workspaceFileOp !== 'function') {
    throw new Error('当前环境不支持删除工作区条目。');
  }
  const raw = await mod.workspaceFileOp(
    JSON.stringify({ action: 'delete', workspaceId, path: relPath }),
  );
  const parsed = safeJsonParse<{ ok?: boolean; path?: string; errorMessage?: string }>(raw, {});
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '删除失败');
  }
  return { ok: true, path: parsed.path ?? relPath };
}

export async function renameWorkspaceEntry(
  oldPath: string,
  newPath: string,
  workspaceId = 'default',
): Promise<{ ok: boolean; path: string }> {
  const mod = getNativeModule();
  if (!mod || typeof mod.workspaceFileOp !== 'function') {
    throw new Error('当前环境不支持重命名工作区条目。');
  }
  const raw = await mod.workspaceFileOp(
    JSON.stringify({ action: 'rename', workspaceId, path: oldPath, newPath }),
  );
  const parsed = safeJsonParse<{ ok?: boolean; path?: string; errorMessage?: string }>(raw, {});
  if (!parsed.ok) {
    throw new Error(parsed.errorMessage || '重命名失败');
  }
  return { ok: true, path: parsed.path ?? newPath };
}

export async function searchWorkspaceFiles(params: {
  workspaceId?: string;
  query: string;
  path?: string;
  glob?: string;
  maxResults?: number;
}): Promise<SandboxSearchResult> {
  const mod = getNativeModule();
  const workspaceId = params.workspaceId ?? 'default';
  if (!mod || typeof mod.workspaceFileOp !== 'function') {
    return {
      ok: true,
      workspaceId,
      query: params.query,
      matches: [],
    };
  }
  const raw = await mod.workspaceFileOp(
    JSON.stringify({
      action: 'search',
      workspaceId,
      query: params.query,
      path: params.path ?? '',
      glob: params.glob ?? '',
      maxResults: params.maxResults ?? 50,
    }),
  );
  return safeJsonParse<SandboxSearchResult>(raw, {
    ok: false,
    workspaceId,
    query: params.query,
    matches: [],
    errorMessage: '搜索响应解析失败',
  });
}

export async function exportAndShareWorkspaceFile(
  relPath: string,
  workspaceId = 'default',
): Promise<string> {
  const mod = getNativeModule();
  if (!mod || typeof mod.exportWorkspaceFileToCache !== 'function') {
    throw new Error('当前平台不支持导出工作区文件。');
  }
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('当前设备不支持系统分享菜单。');
  }
  const localUri = await mod.exportWorkspaceFileToCache(workspaceId, relPath);
  await Sharing.shareAsync(localUri, {
    dialogTitle: relPath.split('/').pop() ?? relPath,
  });
  return localUri;
}

export async function getRuntimeHealth(): Promise<LkgSnapshot> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageRuntimeHealth !== 'function') {
    return createDefaultHealthSnapshot();
  }
  const raw = await mod.manageRuntimeHealth(JSON.stringify({ action: 'status' }));
  return safeJsonParse<LkgSnapshot>(raw, createDefaultHealthSnapshot());
}

export async function recoverRuntime(
  action: 'retry' | 'rebuild',
): Promise<LkgSnapshot> {
  const mod = getNativeModule();
  if (!mod || typeof mod.manageRuntimeHealth !== 'function') {
    return createDefaultHealthSnapshot();
  }
  const raw = await mod.manageRuntimeHealth(
    JSON.stringify({ action: action === 'retry' ? 'recover_retry' : 'recover_rebuild' }),
  );
  return safeJsonParse<LkgSnapshot>(raw, createDefaultHealthSnapshot());
}

export async function getKeepAliveStatus(): Promise<SandboxKeepAliveStatus> {
  const mod = getNativeModule();
  if (!mod || typeof mod.getKeepAliveStatus !== 'function') {
    return {
      foregroundServiceRunning: false,
      ignoringBatteryOptimizations: false,
      supported: false,
    };
  }
  return mod.getKeepAliveStatus();
}

export async function openBatteryOptimizationSettings(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod || typeof mod.openBatteryOptimizationSettings !== 'function') {
    return false;
  }
  return mod.openBatteryOptimizationSettings();
}

export async function execInPlugin(
  command: string,
  cwd: string | null = '',
): Promise<SandboxExecResult> {
  const mod = getNativeModule();
  if (!mod) {
    return {
      status: 'unsupported_platform',
      exitCode: -1,
      stdout: '',
      stderr: '当前运行环境不支持 Android 原生沙盒插件调用。',
      pluginPackage: MINI_LINUX_PLUGIN_PACKAGE,
      primaryAbi: Platform.OS,
      cwd: cwd ?? '',
    };
  }
  return mod.execInPlugin(command, cwd);
}

export async function startAgentForegroundService(taskTitle?: string): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  return mod.startAgentForegroundService(taskTitle ?? null);
}

export async function stopAgentForegroundService(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) {
    return false;
  }
  return mod.stopAgentForegroundService();
}

export function subscribeAgentStopped(onStopped: () => void): () => void {
  const mod = getNativeModule();
  if (!mod) {
    return () => undefined;
  }
  const emitter = new NativeEventEmitter(NativeModules.JarvisSandbox);
  const sub = emitter.addListener('JarvisSandboxAgentStopped', onStopped);
  return () => sub.remove();
}
