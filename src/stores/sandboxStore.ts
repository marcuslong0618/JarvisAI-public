import { create } from 'zustand';
import * as sandboxBridge from '@/services/sandbox/sandboxBridge';
import type { SandboxExecResult, SandboxStatus } from '@/services/sandbox/sandboxBridge';
import {
  DEFAULT_FILE_CHUNK_BYTES,
  type LkgSnapshot,
  type PluginCompatibilityReport,
  type SandboxFileEntry,
  type SandboxFileReadResult,
  type SandboxKeepAliveStatus,
  type SandboxWorkspaceMeta,
  type SandboxWorkspaceMutationResult,
} from '@/services/sandbox/sandboxTypes';
import { evaluatePluginCompatibility } from '@/services/sandbox/sandboxSupervisor';

function createDefaultWorkspaceMeta(): SandboxWorkspaceMeta {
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

function resolveWorkspaceName(
  workspaces: readonly SandboxWorkspaceMeta[],
  workspaceId: string,
): string {
  const matched = workspaces.find((item) => item.id === workspaceId);
  return matched?.name ?? (workspaceId || 'default');
}

export interface SandboxStoreState {
  // Existing v0.1.0 state
  codingModeEnabled: boolean;
  status: SandboxStatus | null;
  currentRelPath: string;
  files: readonly SandboxFileEntry[];
  selectedFilePath: string | null;
  selectedFileContent: string | null;
  loading: boolean;
  error: string | null;

  // Phase 2 state
  workspaces: readonly SandboxWorkspaceMeta[];
  activeWorkspaceId: string;
  activeWorkspaceName: string;
  compatibility: PluginCompatibilityReport | null;
  health: LkgSnapshot | null;
  keepAlive: SandboxKeepAliveStatus | null;
  viewMode: 'list' | 'tree';
  sortBy: 'name' | 'modifiedAt';
  expandedDirs: Readonly<Record<string, boolean>>;
  selectedFileReadMeta: SandboxFileReadResult | null;
  activeCommandRequestId: string | null;

  // Existing v0.1.0 actions
  setCodingModeEnabled: (enabled: boolean) => void;
  refreshStatus: () => Promise<SandboxStatus>;
  loadFiles: (relPath?: string) => Promise<void>;
  openFile: (relPath: string) => Promise<void>;
  saveFile: (relPath: string, content: string) => Promise<void>;
  runPluginCommand: (command: string, cwd?: string | null) => Promise<SandboxExecResult>;
  startForegroundTask: (title?: string) => Promise<boolean>;
  stopForegroundTask: () => Promise<boolean>;
  clearSelectedFile: () => void;

  // Phase 2 actions
  loadWorkspaces: () => Promise<void>;
  createNewWorkspace: (name: string) => Promise<SandboxWorkspaceMutationResult | null>;
  switchActiveWorkspace: (idOrName: string) => Promise<void>;
  renameExistingWorkspace: (id: string, newName: string) => Promise<void>;
  deleteExistingWorkspace: (id: string) => Promise<void>;
  setViewMode: (mode: 'list' | 'tree') => void;
  setSortBy: (sortBy: 'name' | 'modifiedAt') => void;
  toggleDirExpanded: (path: string) => void;
  loadNextFileChunk: () => Promise<void>;
  createFolder: (relPath: string) => Promise<void>;
  deleteEntry: (relPath: string) => Promise<void>;
  renameEntry: (oldPath: string, newPath: string) => Promise<void>;
  shareFile: (relPath: string) => Promise<string | null>;
  refreshHealth: () => Promise<LkgSnapshot | null>;
  triggerHealthRecovery: (action: 'retry' | 'rebuild') => Promise<LkgSnapshot | null>;
  refreshKeepAlive: () => Promise<SandboxKeepAliveStatus | null>;
  openBatteryWhitelistGuide: () => Promise<boolean>;
  setActiveCommandRequestId: (id: string | null) => void;
  abortActiveCommand: () => Promise<boolean>;
}

const INITIAL_WORKSPACE = createDefaultWorkspaceMeta();

export const useSandboxStore = create<SandboxStoreState>((set, get) => ({
  // Existing v0.1.0 defaults
  codingModeEnabled: false,
  status: null,
  currentRelPath: '',
  files: [],
  selectedFilePath: null,
  selectedFileContent: null,
  loading: false,
  error: null,

  // Phase 2 defaults
  workspaces: [INITIAL_WORKSPACE],
  activeWorkspaceId: 'default',
  activeWorkspaceName: 'default',
  compatibility: null,
  health: null,
  keepAlive: null,
  viewMode: 'list',
  sortBy: 'name',
  expandedDirs: {},
  selectedFileReadMeta: null,
  activeCommandRequestId: null,

  setCodingModeEnabled: (codingModeEnabled) => {
    set({ codingModeEnabled });
  },

  refreshStatus: async () => {
    set({ loading: true, error: null });
    try {
      const status = await sandboxBridge.getSandboxStatus();
      const compatibility =
        typeof evaluatePluginCompatibility === 'function'
          ? evaluatePluginCompatibility({
              installed: status.pluginInstalled,
              pluginVersion: status.pluginVersion,
              aidlVersion: status.aidlVersion,
              capabilities: status.capabilities,
              platform: status.platform,
            })
          : null;
      const nextWorkspaceId = status.activeWorkspaceId || get().activeWorkspaceId || 'default';
      const nextWorkspaceName = resolveWorkspaceName(get().workspaces, nextWorkspaceId);
      set({
        status,
        compatibility,
        activeWorkspaceId: nextWorkspaceId,
        activeWorkspaceName: nextWorkspaceName,
        loading: false,
      });
      return status;
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取沙盒状态失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  loadFiles: async (relPath = get().currentRelPath) => {
    set({ loading: true, error: null });
    try {
      const { viewMode, activeWorkspaceId } = get();
      const targetPath = viewMode === 'tree' ? '' : relPath;
      const files =
        typeof sandboxBridge.listWorkspaceFilesV2 === 'function'
          ? await sandboxBridge.listWorkspaceFilesV2({
              workspaceId: activeWorkspaceId,
              path: targetPath,
              recursive: viewMode === 'tree',
              maxDepth: 4,
            })
          : await sandboxBridge.listWorkspaceFiles(relPath);
      set({ currentRelPath: targetPath, files, loading: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取工作区目录失败';
      set({ loading: false, error: message });
    }
  },

  openFile: async (relPath) => {
    set({ loading: true, error: null });
    try {
      if (typeof sandboxBridge.readWorkspaceFileChunk === 'function') {
        const result = await sandboxBridge.readWorkspaceFileChunk({
          workspaceId: get().activeWorkspaceId,
          path: relPath,
          offsetBytes: 0,
          maxBytes: DEFAULT_FILE_CHUNK_BYTES,
        });
        set({
          selectedFilePath: relPath,
          selectedFileContent: result.content,
          selectedFileReadMeta: result,
          loading: false,
        });
        return;
      }
      const content = await sandboxBridge.readWorkspaceFile(relPath);
      set({
        selectedFilePath: relPath,
        selectedFileContent: content,
        selectedFileReadMeta: null,
        loading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取文件失败';
      set({ loading: false, error: message });
    }
  },

  loadNextFileChunk: async () => {
    const { selectedFilePath, selectedFileContent, selectedFileReadMeta, activeWorkspaceId } =
      get();
    if (!selectedFilePath || !selectedFileReadMeta || !selectedFileReadMeta.truncated) {
      return;
    }
    if (typeof sandboxBridge.readWorkspaceFileChunk !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      const nextOffset = selectedFileReadMeta.offsetBytes + selectedFileReadMeta.readBytes;
      const nextChunk = await sandboxBridge.readWorkspaceFileChunk({
        workspaceId: activeWorkspaceId,
        path: selectedFilePath,
        offsetBytes: nextOffset,
        maxBytes: DEFAULT_FILE_CHUNK_BYTES,
      });
      const mergedContent = (selectedFileContent ?? '') + nextChunk.content;
      const mergedMeta: SandboxFileReadResult = {
        ...nextChunk,
        offsetBytes: selectedFileReadMeta.offsetBytes,
        readBytes: selectedFileReadMeta.readBytes + nextChunk.readBytes,
        content: mergedContent,
      };
      set({
        selectedFileContent: mergedContent,
        selectedFileReadMeta: mergedMeta,
        loading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '加载文件下一分片失败';
      set({ loading: false, error: message });
    }
  },

  saveFile: async (relPath, content) => {
    set({ loading: true, error: null });
    try {
      const { activeWorkspaceId, viewMode, currentRelPath } = get();
      if (typeof sandboxBridge.writeWorkspaceFileV2 === 'function') {
        await sandboxBridge.writeWorkspaceFileV2({
          workspaceId: activeWorkspaceId,
          path: relPath,
          content,
        });
      } else {
        await sandboxBridge.writeWorkspaceFile(relPath, content);
      }
      const files =
        typeof sandboxBridge.listWorkspaceFilesV2 === 'function'
          ? await sandboxBridge.listWorkspaceFilesV2({
              workspaceId: activeWorkspaceId,
              path: viewMode === 'tree' ? '' : currentRelPath,
              recursive: viewMode === 'tree',
              maxDepth: 4,
            })
          : await sandboxBridge.listWorkspaceFiles(currentRelPath);
      set({
        files,
        selectedFilePath: relPath,
        selectedFileContent: content,
        selectedFileReadMeta: null,
        loading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '写入文件失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  runPluginCommand: async (command, cwd = get().currentRelPath) => {
    return sandboxBridge.execInPlugin(command, cwd);
  },

  startForegroundTask: async (title) => {
    const started = await sandboxBridge.startAgentForegroundService(title);
    const status = await sandboxBridge.getSandboxStatus();
    set({ status });
    if (typeof sandboxBridge.getKeepAliveStatus === 'function') {
      const keepAlive = await sandboxBridge.getKeepAliveStatus().catch(() => null);
      if (keepAlive) {
        set({ keepAlive });
      }
    }
    return started;
  },

  stopForegroundTask: async () => {
    const stopped = await sandboxBridge.stopAgentForegroundService();
    const status = await sandboxBridge.getSandboxStatus();
    set({ status });
    if (typeof sandboxBridge.getKeepAliveStatus === 'function') {
      const keepAlive = await sandboxBridge.getKeepAliveStatus().catch(() => null);
      if (keepAlive) {
        set({ keepAlive });
      }
    }
    return stopped;
  },

  clearSelectedFile: () => {
    set({
      selectedFilePath: null,
      selectedFileContent: null,
      selectedFileReadMeta: null,
    });
  },

  loadWorkspaces: async () => {
    if (typeof sandboxBridge.listWorkspaces !== 'function') {
      return;
    }
    try {
      const result = await sandboxBridge.listWorkspaces();
      const list =
        Array.isArray(result.workspaces) && result.workspaces.length > 0
          ? result.workspaces
          : [createDefaultWorkspaceMeta()];
      const activeId = result.activeWorkspaceId || list[0]?.id || 'default';
      set({
        workspaces: list,
        activeWorkspaceId: activeId,
        activeWorkspaceName: resolveWorkspaceName(list, activeId),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取工作区列表失败';
      set({ error: message });
    }
  },

  createNewWorkspace: async (name) => {
    if (typeof sandboxBridge.createWorkspace !== 'function') {
      return null;
    }
    set({ loading: true, error: null });
    try {
      const result = await sandboxBridge.createWorkspace(name);
      if (Array.isArray(result.workspaces) && result.workspaces.length > 0) {
        const activeId = result.activeWorkspaceId || get().activeWorkspaceId;
        set({
          workspaces: result.workspaces,
          activeWorkspaceId: activeId,
          activeWorkspaceName: resolveWorkspaceName(result.workspaces, activeId),
          loading: false,
        });
      } else {
        await get().loadWorkspaces();
        set({ loading: false });
      }
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : '创建工作区失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  switchActiveWorkspace: async (idOrName) => {
    set({ loading: true, error: null });
    try {
      let nextActiveId = idOrName.trim() || 'default';
      if (typeof sandboxBridge.switchWorkspace === 'function') {
        const result = await sandboxBridge.switchWorkspace(idOrName);
        nextActiveId = result.activeWorkspaceId || nextActiveId;
        if (Array.isArray(result.workspaces) && result.workspaces.length > 0) {
          set({ workspaces: result.workspaces });
        }
      }
      const nextName = resolveWorkspaceName(get().workspaces, nextActiveId);
      set({
        activeWorkspaceId: nextActiveId,
        activeWorkspaceName: nextName,
        currentRelPath: '',
        selectedFilePath: null,
        selectedFileContent: null,
        selectedFileReadMeta: null,
        expandedDirs: {},
        loading: false,
      });
      await get().loadWorkspaces();
      await get().loadFiles('');
    } catch (error) {
      const message = error instanceof Error ? error.message : '切换工作区失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  renameExistingWorkspace: async (id, newName) => {
    if (typeof sandboxBridge.renameWorkspace !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      const result = await sandboxBridge.renameWorkspace(id, newName);
      if (Array.isArray(result.workspaces) && result.workspaces.length > 0) {
        const activeId = result.activeWorkspaceId || get().activeWorkspaceId;
        set({
          workspaces: result.workspaces,
          activeWorkspaceId: activeId,
          activeWorkspaceName: resolveWorkspaceName(result.workspaces, activeId),
          loading: false,
        });
      } else {
        await get().loadWorkspaces();
        set({ loading: false });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '重命名工作区失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  deleteExistingWorkspace: async (id) => {
    if (typeof sandboxBridge.deleteWorkspace !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      const prevActiveId = get().activeWorkspaceId;
      const result = await sandboxBridge.deleteWorkspace(id);
      const nextActiveId = result.activeWorkspaceId || 'default';
      if (Array.isArray(result.workspaces) && result.workspaces.length > 0) {
        set({
          workspaces: result.workspaces,
          activeWorkspaceId: nextActiveId,
          activeWorkspaceName: resolveWorkspaceName(result.workspaces, nextActiveId),
        });
      } else {
        await get().loadWorkspaces();
      }
      if (prevActiveId !== nextActiveId || id === prevActiveId) {
        set({
          currentRelPath: '',
          selectedFilePath: null,
          selectedFileContent: null,
          selectedFileReadMeta: null,
          expandedDirs: {},
        });
        await get().loadFiles('');
      }
      set({ loading: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : '删除工作区失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  setViewMode: (viewMode) => {
    set({ viewMode });
  },

  setSortBy: (sortBy) => {
    set({ sortBy });
  },

  toggleDirExpanded: (path) => {
    set((state) => ({
      expandedDirs: {
        ...state.expandedDirs,
        [path]: !state.expandedDirs[path],
      },
    }));
  },

  createFolder: async (relPath) => {
    if (typeof sandboxBridge.createWorkspaceDirectory !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      await sandboxBridge.createWorkspaceDirectory(relPath, get().activeWorkspaceId);
      await get().loadFiles(get().currentRelPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : '创建目录失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  deleteEntry: async (relPath) => {
    if (typeof sandboxBridge.deleteWorkspaceEntry !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      await sandboxBridge.deleteWorkspaceEntry(relPath, get().activeWorkspaceId);
      if (get().selectedFilePath === relPath) {
        set({
          selectedFilePath: null,
          selectedFileContent: null,
          selectedFileReadMeta: null,
        });
      }
      await get().loadFiles(get().currentRelPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : '删除条目失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  renameEntry: async (oldPath, newPath) => {
    if (typeof sandboxBridge.renameWorkspaceEntry !== 'function') {
      return;
    }
    set({ loading: true, error: null });
    try {
      await sandboxBridge.renameWorkspaceEntry(oldPath, newPath, get().activeWorkspaceId);
      if (get().selectedFilePath === oldPath) {
        set({ selectedFilePath: newPath });
      }
      await get().loadFiles(get().currentRelPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : '重命名条目失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  shareFile: async (relPath) => {
    if (typeof sandboxBridge.exportAndShareWorkspaceFile !== 'function') {
      return null;
    }
    try {
      return await sandboxBridge.exportAndShareWorkspaceFile(relPath, get().activeWorkspaceId);
    } catch (error) {
      const message = error instanceof Error ? error.message : '分享文件失败';
      set({ error: message });
      throw error;
    }
  },

  refreshHealth: async () => {
    if (typeof sandboxBridge.getRuntimeHealth !== 'function') {
      return null;
    }
    try {
      const health = await sandboxBridge.getRuntimeHealth();
      set({ health });
      return health;
    } catch {
      return null;
    }
  },

  triggerHealthRecovery: async (action) => {
    if (typeof sandboxBridge.recoverRuntime !== 'function') {
      return null;
    }
    set({ loading: true, error: null });
    try {
      const health = await sandboxBridge.recoverRuntime(action);
      set({ health, loading: false });
      return health;
    } catch (error) {
      const message = error instanceof Error ? error.message : '恢复沙盒运行环境失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  refreshKeepAlive: async () => {
    if (typeof sandboxBridge.getKeepAliveStatus !== 'function') {
      return null;
    }
    try {
      const keepAlive = await sandboxBridge.getKeepAliveStatus();
      set({ keepAlive });
      return keepAlive;
    } catch {
      return null;
    }
  },

  openBatteryWhitelistGuide: async () => {
    if (typeof sandboxBridge.openBatteryOptimizationSettings !== 'function') {
      return false;
    }
    const opened = await sandboxBridge.openBatteryOptimizationSettings();
    await get().refreshKeepAlive();
    return opened;
  },

  setActiveCommandRequestId: (activeCommandRequestId) => {
    set({ activeCommandRequestId });
  },

  abortActiveCommand: async () => {
    const requestId = get().activeCommandRequestId;
    let cancelled = false;
    if (typeof sandboxBridge.cancelCommandById === 'function') {
      cancelled = await sandboxBridge.cancelCommandById(requestId);
    } else if (typeof sandboxBridge.cancelCommand === 'function') {
      cancelled = await sandboxBridge.cancelCommand();
    }
    set({ activeCommandRequestId: null });
    return cancelled;
  },
}));
