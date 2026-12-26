import { create } from 'zustand';
import {
  execInPlugin,
  getSandboxStatus,
  listWorkspaceFiles,
  readWorkspaceFile,
  startAgentForegroundService,
  stopAgentForegroundService,
  writeWorkspaceFile,
  type SandboxExecResult,
  type SandboxFileEntry,
  type SandboxStatus,
} from '@/services/sandbox/sandboxBridge';

export interface SandboxStoreState {
  codingModeEnabled: boolean;
  status: SandboxStatus | null;
  currentRelPath: string;
  files: readonly SandboxFileEntry[];
  selectedFilePath: string | null;
  selectedFileContent: string | null;
  loading: boolean;
  error: string | null;
  setCodingModeEnabled: (enabled: boolean) => void;
  refreshStatus: () => Promise<SandboxStatus>;
  loadFiles: (relPath?: string) => Promise<void>;
  openFile: (relPath: string) => Promise<void>;
  saveFile: (relPath: string, content: string) => Promise<void>;
  runPluginCommand: (command: string, cwd?: string | null) => Promise<SandboxExecResult>;
  startForegroundTask: (title?: string) => Promise<boolean>;
  stopForegroundTask: () => Promise<boolean>;
  clearSelectedFile: () => void;
}

export const useSandboxStore = create<SandboxStoreState>((set, get) => ({
  codingModeEnabled: false,
  status: null,
  currentRelPath: '',
  files: [],
  selectedFilePath: null,
  selectedFileContent: null,
  loading: false,
  error: null,

  setCodingModeEnabled: (codingModeEnabled) => {
    set({ codingModeEnabled });
  },

  refreshStatus: async () => {
    set({ loading: true, error: null });
    try {
      const status = await getSandboxStatus();
      set({ status, loading: false });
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
      const files = await listWorkspaceFiles(relPath);
      set({ currentRelPath: relPath, files, loading: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取工作区目录失败';
      set({ loading: false, error: message });
    }
  },

  openFile: async (relPath) => {
    set({ loading: true, error: null });
    try {
      const content = await readWorkspaceFile(relPath);
      set({
        selectedFilePath: relPath,
        selectedFileContent: content,
        loading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取文件失败';
      set({ loading: false, error: message });
    }
  },

  saveFile: async (relPath, content) => {
    set({ loading: true, error: null });
    try {
      await writeWorkspaceFile(relPath, content);
      const files = await listWorkspaceFiles(get().currentRelPath);
      set({
        files,
        selectedFilePath: relPath,
        selectedFileContent: content,
        loading: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '写入文件失败';
      set({ loading: false, error: message });
      throw error;
    }
  },

  runPluginCommand: async (command, cwd = get().currentRelPath) => {
    return execInPlugin(command, cwd);
  },

  startForegroundTask: async (title) => {
    const started = await startAgentForegroundService(title);
    const status = await getSandboxStatus();
    set({ status });
    return started;
  },

  stopForegroundTask: async () => {
    const stopped = await stopAgentForegroundService();
    const status = await getSandboxStatus();
    set({ status });
    return stopped;
  },

  clearSelectedFile: () => {
    set({ selectedFilePath: null, selectedFileContent: null });
  },
}));
