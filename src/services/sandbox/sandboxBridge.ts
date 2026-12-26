import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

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
  pluginVersion: string | null;
  workspacePath: string;
  envConfig: SandboxEnvConfig;
  foregroundServiceRunning: boolean;
}

export interface SandboxFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
}

export interface SandboxWriteResult {
  ok: boolean;
  path: string;
  bytes: number;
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
}

interface NativeJarvisSandboxSpec {
  getSandboxStatus(): Promise<{
    primaryAbi: string;
    supportedAbis: string[];
    isEmulatorAbi: boolean;
    pluginPackage: string;
    pluginInstalled: boolean;
    pluginVersion: string | null;
    workspacePath: string;
    envConfig: SandboxEnvConfig;
    foregroundServiceRunning: boolean;
  }>;
  listWorkspaceFiles(relPath: string): Promise<SandboxFileEntry[]>;
  readWorkspaceFile(relPath: string): Promise<string>;
  writeWorkspaceFile(relPath: string, content: string): Promise<SandboxWriteResult>;
  execInPlugin(command: string, cwd: string | null): Promise<SandboxExecResult>;
  startAgentForegroundService(taskTitle: string | null): Promise<boolean>;
  stopAgentForegroundService(): Promise<boolean>;
}

export const MINI_LINUX_PLUGIN_PACKAGE = 'cn.trumpcard.jarvis.minilinux';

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
    pluginVersion: null,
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
    pluginVersion: raw.pluginVersion ?? null,
    workspacePath: raw.workspacePath,
    envConfig: raw.envConfig ?? {},
    foregroundServiceRunning: Boolean(raw.foregroundServiceRunning),
  };
}

export async function listWorkspaceFiles(relPath = ''): Promise<SandboxFileEntry[]> {
  const mod = getNativeModule();
  if (!mod) {
    return [];
  }
  return mod.listWorkspaceFiles(relPath);
}

export async function readWorkspaceFile(relPath: string): Promise<string> {
  const mod = getNativeModule();
  if (!mod) {
    throw new Error('当前平台不支持 Android 原生沙盒工作区。');
  }
  return mod.readWorkspaceFile(relPath);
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
