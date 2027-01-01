export interface SandboxWorkspaceMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sizeBytes: number;
  fileCount: number;
  isActive?: boolean;
}

export interface SandboxWorkspaceListResult {
  ok: boolean;
  activeWorkspaceId: string;
  workspaces: readonly SandboxWorkspaceMeta[];
  errorMessage?: string | null;
}

export interface SandboxWorkspaceMutationResult {
  ok: boolean;
  activeWorkspaceId: string;
  workspace?: SandboxWorkspaceMeta | null;
  workspaces?: readonly SandboxWorkspaceMeta[];
  errorMessage?: string | null;
}

export interface SandboxFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  extension?: string;
  children?: readonly SandboxFileEntry[];
}

export interface SandboxFileReadResult {
  ok: boolean;
  path: string;
  content: string;
  totalBytes: number;
  totalLines: number;
  startLine?: number;
  endLine?: number;
  offsetBytes: number;
  readBytes: number;
  truncated: boolean;
  readOnlyLargeFile: boolean;
  errorMessage?: string | null;
}

export interface SandboxWriteResult {
  ok: boolean;
  path: string;
  bytes: number;
  totalBytes?: number;
}

export interface SandboxSearchMatch {
  path: string;
  line: number;
  snippet: string;
  matchType: 'filename' | 'content';
}

export interface SandboxSearchResult {
  ok: boolean;
  workspaceId: string;
  query: string;
  matches: readonly SandboxSearchMatch[];
  truncated?: boolean;
  errorMessage?: string | null;
}

export type PluginCapability =
  | 'workspaces'
  | 'file_ops'
  | 'streaming_v2'
  | 'process_group_cancel'
  | 'health_lkg'
  | 'git_env'
  | 'builtin'
  | 'ios_jsc';

export interface PluginCompatibilityReport {
  installed: boolean;
  mode: 'not_installed' | 'legacy_v0_1' | 'full_v0_2';
  pluginVersion: string | null;
  aidlVersion: number;
  capabilities: readonly PluginCapability[];
  upgradeRecommended: boolean;
  notice: string | null;
}

export type RuntimeHealthState = 'NORMAL' | 'STARTING' | 'PROBATION' | 'SAFE_MODE';

export interface LkgToolsSnapshot {
  python3: string | null;
  node: string | null;
  git: string | null;
}

export interface LkgKnownGoodRecord {
  pluginVersion: string | null;
  abi: string | null;
  verifiedAt: number;
  tools: LkgToolsSnapshot;
  bootStatus: 'healthy';
}

export interface LkgSnapshot {
  schemaVersion: 1;
  runtimeState: RuntimeHealthState;
  consecutiveCrashes: number;
  currentBootStartedAt: number | null;
  stabilityWindowMs: number;
  isCurrentBootStable: boolean;
  lastKnownGood: LkgKnownGoodRecord | null;
  lastFailureReason: string | null;
  lastFailureAt: number | null;
}

export interface SandboxKeepAliveStatus {
  foregroundServiceRunning: boolean;
  ignoringBatteryOptimizations: boolean;
  supported: boolean;
}

export interface SandboxExecV2Options {
  requestId?: string;
  command: string;
  workspaceId?: string;
  cwd?: string;
  timeoutMs?: number;
  env?: Record<string, string>;
}

export interface SandboxStreamChunkEvent {
  requestId: string;
  stream: 'stdout' | 'stderr' | 'meta';
  chunk: string;
}

export interface SandboxGitCredentialSummary {
  mode: 'none' | 'pat' | 'ssh';
  hasPat: boolean;
  maskedPat: string | null;
  hasSshKey: boolean;
  sshKeyFingerprint: string | null;
  authSource?: 'oauth_device' | 'pat' | 'ssh' | 'none';
  githubUsername?: string | null;
}

export const LARGE_FILE_READONLY_BYTES = 128 * 1024;
export const DEFAULT_FILE_CHUNK_BYTES = 64 * 1024;
export const BINDER_WRITE_CHUNK_BYTES = 192 * 1024;
export const RUNTIME_STABILITY_WINDOW_MS = 120_000;
export const RECONNECT_BACKOFF_DELAYS_MS = [5_000, 15_000, 45_000] as const;
