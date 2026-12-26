/**
 * Typed mirror of the daemon's frozen contract (`/api/v1/*`).
 * Keep this file in sync with the daemon's API modules (`daemon/app/api/*`) — it is the single
 * source of truth the pages compile against.
 */

export type Json = Record<string, unknown>;

export interface DetectedApp {
  name: string;
  label: string;
  available: boolean;
  version: string | null;
  status: string;
}

export interface Health {
  status: string;
  version: string;
  platform: string;
  node_id: string;
  device_name: string;
  jme_connected: boolean;
  jme_backend?: string;
  jme_memory_count?: number;
  cc_switch_available: boolean;
  paired_devices?: number;
  active_runs_count?: number;
  today_cost_usd?: number;
  today_cost_cny?: number;
  morning_briefing_enabled?: boolean;
  latest_briefing_at?: string | null;
  detected_apps: DetectedApp[];
  listen: { host: string; port: number };
}

export interface WorkspaceSetting {
  id: string;
  name: string;
  path: string;
  default_agent: string;
}

export interface Settings {
  device_name: string;
  node_id: string;
  listen_host: string;
  listen_port: number;
  jme_base_url: string;
  jme_token_masked: string;
  cloud_base_url?: string;
  linux_hub_url: string;
  allowed_workspaces: WorkspaceSetting[];
  allowed_media_roots?: string[];
  budget_daily_usd: number;
  budget_monthly_usd: number;
  usd_to_cny_rate: number;
  cc_switch_db_path: string;
  desktop_home: string;
  pinned_project_ids?: string[];
  hidden_project_ids?: string[];
  jai_default_model_id?: string;
  jai_fast_model_id?: string;
  jai_web_search_mode?: "auto" | "force" | "off";
  jai_reasoning_effort?: "minimal" | "low" | "medium" | "high" | "xhigh";
}

export interface MemoryItem {
  id: string;
  memory_type: string;
  content: string;
  summary: string | null;
  importance: number;
  confidence: number;
  status: string;
  source_id: string | null;
  created_at: string;
  updated_at: string;
  accessed_at: string | null;
  expires_at: string | null;
  metadata: Json | null;
  forgotten_at: string | null;
  forget_reason: string | null;
  merged_into: string | null;
}

export interface MemoryStatus {
  connected: boolean;
  reason: string | null;
  target_url: string;
  upstream?: Json;
  stats: { total_memories?: number; listing_error?: string };
}

export interface MemoryList {
  connected: boolean;
  reason: string | null;
  target_url: string;
  items: MemoryItem[];
  limit: number;
  offset: number;
  total: number;
  page: number;
  page_size: number;
  query: string;
}

export interface EmbeddedJmeStatus {
  mode: string;
  connected: boolean;
  backend: string;
  db_path: string;
  schema_version: number;
  fts: string;
  memory_count: number;
  active_count: number;
  last_sync_at: string | null;
  pendingSyncCount: number;
  memoryCount: number;
}

export interface EmbeddedJmeList {
  data: MemoryItem[];
  meta: { limit: number; offset: number; total: number };
}

export interface EmbeddedJmeImportReport {
  source: string;
  fts: string;
  dry_run?: boolean;
  scanned: number;
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
  source_stats?: {
    readable: boolean;
    reason?: string;
    total?: number;
    jme_schema_v6?: boolean | null;
  };
}

export interface CostTotals {
  request_count: number;
  success_count: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_cost_usd: number;
  total_cost_cny: number;
}

export interface CostTrendPoint {
  date: string;
  request_count: number;
  success_count: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost_usd: number;
  cost_cny: number;
}

export interface CostByApp {
  app_type: string;
  request_count: number;
  total_tokens: number;
  cost_usd: number;
  cost_cny: number;
}

export interface CostByProvider {
  provider_id: string;
  provider_name: string;
  app_type: string;
  request_count: number;
  cost_usd: number;
  cost_cny: number;
}

export interface CostByModel {
  model: string;
  provider_id: string;
  request_count: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  cost_cny: number;
}

export interface CostBudget {
  daily_limit_usd: number;
  monthly_limit_usd: number;
  today_cost_usd: number;
  month_cost_usd: number;
  today_cost_cny?: number;
  month_cost_cny?: number;
  daily_ratio: number;
  monthly_ratio: number;
  alert_level: "ok" | "warn" | "exceeded";
}

export interface CostSummary {
  available: boolean;
  reason: string | null;
  db_path: string;
  days: number;
  usd_to_cny_rate: number;
  totals: CostTotals;
  daily_trend: CostTrendPoint[];
  by_app: CostByApp[];
  by_provider: CostByProvider[];
  by_model: CostByModel[];
  budget: CostBudget;
  generated_at: string;
}

export interface CostLog {
  request_id: string;
  provider_id: string;
  provider_name: string;
  app_type: string;
  model: string;
  request_model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  input_cost_usd: number;
  output_cost_usd: number;
  total_cost_usd: number;
  latency_ms: number;
  status_code: number;
  is_streaming: boolean;
  created_at: string;
  created_at_ts: number;
}

export interface CostLogs {
  available: boolean;
  reason: string | null;
  db_path: string;
  limit?: number;
  logs: CostLog[];
}

export interface SyncRecord {
  device_id: string;
  request_id: string;
  provider_id: string;
  app_type: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_cost_usd: number;
  created_at: number;
}

export interface SyncPayload {
  device_id: string;
  schema: string;
  idempotency_key: string;
  since_ts: number;
  next_since_ts: number;
  has_more: boolean;
  records: SyncRecord[];
  record_count?: number;
  available?: boolean;
  reason?: string | null;
  target_hub_url?: string;
}

export interface ModelEntry {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  input_cost_per_million: number;
  output_cost_per_million: number;
  cache_read_cost_per_million: number;
  context_window: number;
  reasoning_efforts: string[];
  enabled: boolean;
  tags: string[];
  source?: string;
  created_at: string;
  updated_at: string;
}

export interface Provider {
  id: string;
  name: string;
  api_type: string;
  base_url: string;
  api_key_env: string;
  has_api_key: boolean;
  api_key_masked: string;
  enabled: boolean;
  cost_multiplier: number;
  source?: string;
  created_at: string;
  updated_at: string;
  models: ModelEntry[];
}

export interface ProviderList {
  schema_version: number;
  version?: number;
  last_sync_at?: string | null;
  provider_count: number;
  model_count: number;
  providers: Provider[];
}

export interface BridgeApp extends DetectedApp {
  path: string | null;
  reason: string | null;
  binary_names: string[];
  notes: string;
  /**
   * True when the CLI can resume a conversation itself. The console shows the
   * continuity hint from this flag instead of guessing, because a fake `--resume`
   * would make the run fail outright.
   */
  supports_resume?: boolean;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  path: string;
  default_agent: string;
  status: "ok" | "unavailable";
  reason?: string;
  real_path?: string;
  locked: boolean;
  locked_by?: string | null;
  git?: { branch: string; dirty_count: number } | null;
}

export type RunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export interface RunEvent {
  seq: number;
  at: string;
  type: "status" | "stdout" | "stderr" | "progress" | "approval_required" | "exit" | "heartbeat" | "gap";
  data: {
    line?: string;
    status?: string;
    stage?: string;
    percent?: number;
    exit_code?: number | null;
    error_code?: string | null;
    duration_seconds?: number;
    approval_id?: string;
    risk_hits?: string[];
    message?: string;
    [key: string]: unknown;
  };
}

export interface RunSnapshot {
  run_id: string;
  workspace_id: string;
  workspace_path: string;
  agent: string;
  model: string | null;
  status: RunStatus;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  exit_code: number | null;
  error_code: string | null;
  cancel_requested: boolean;
  timed_out: boolean;
  approval_id: string | null;
  approval_decision: string | null;
  approval_reason: string | null;
  risk_hits: string[];
  prompt_preview: string;
  prompt_length: number;
  event_count: number;
  line_count: number;
  changed_count: number;
  changed_files: string[];
  duration_seconds: number | null;
  events?: RunEvent[];
}

export interface RunList {
  runs: RunSnapshot[];
  count: number;
}

// ---------------------------------------------------------------- QR pairing
// Shapes match ``daemon/app/api/pairing.py`` exactly. Nothing here ever
// carries a long-lived token except ``PairingBundle.services[*].token``, which only
// the phone receives — the console types below deliberately have no token field.

export interface NetworkCandidate {
  ip: string;
  kind: "lan" | "tailscale" | "other" | string;
  label: string;
  recommended: boolean;
  base_url: string;
}

export interface NetworkCandidates {
  candidates: NetworkCandidate[];
  listen: { host: string; port: number };
  lan_enabled: boolean;
  platform: string;
  hint: string;
}

export interface PairingPreview {
  pair_id: string;
  device_name: string;
  platform: string;
  base_url: string;
  jme_url: string | null;
  jkg_url: string | null;
  bridge_url: string | null;
  services: { jme: boolean; jkg: boolean; bridge: boolean };
  desktop_url?: string;
  listen_host?: string;
}

export interface PairingQr {
  pair_id: string;
  expires_at: string;
  expires_in: number;
  ttl_seconds: number;
  pair_uri: string;
  qr_uri: string;
  qr_svg: string;
  preview: PairingPreview;
}

export interface PairingStatus {
  pair_id: string;
  status: "waiting" | "claimed" | "expired" | "locked";
  expires_at: string | null;
  expires_in: number;
  claimed_by: string | null;
  locked_seconds?: number;
}

// ------------------------------------------------ discovery + device pairing
// Shapes match ``daemon/app/api/discovery.py``. The only response that ever carries a
// token is ``/pairing/respond`` — and that one belongs to the phone, so no type here
// has a token field.

export interface DiscoveryPhone {
  phone_id: string;
  device_name: string;
  os: string;
  app_version: string;
  ip: string;
  first_seen: string;
  last_seen: string;
  online: boolean;
  seconds_since_seen: number;
  paired?: boolean;
  device_id?: string | null;
}

export interface PairingChallenge {
  pair_id: string;
  phone_id: string;
  /** Displayed as ``482-910``; the dash is presentation only. */
  code: string;
  status: "pending" | "approved" | "rejected" | "expired";
  expires_at: string;
  expires_in: number;
  attempts_left: number;
  device_name?: string;
  platform?: string;
  platform_label?: string;
}

export interface DiscoveryDevices {
  phones: DiscoveryPhone[];
  pending_challenges: PairingChallenge[];
  paired_count: number;
  presence_ttl: number;
  challenge_ttl: number;
  device_name: string;
  platform: string;
  platform_label: string;
  lan_enabled: boolean;
}

export interface PairedDevice {
  device_id: string;
  phone_id: string;
  name: string;
  os: string;
  app_version: string;
  created_at: string;
  last_seen_at: string;
  revoked: boolean;
  revoked_at: string | null;
  online: boolean;
}

export interface PairedDeviceList {
  devices: PairedDevice[];
  count: number;
  active_count: number;
}

// ---------------------------------------------------- remote projects / sessions

export interface RemoteProject {
  project_id: string;
  id: string;
  name: string;
  path: string;
  default_agent: string | null;
  status: "ok" | "unavailable";
  reason?: string;
  real_path?: string;
  locked?: boolean;
  locked_by?: string | null;
  git?: { branch: string; dirty_count: number } | null;
  agents: BridgeApp[];
  available_agents: string[];
  runnable: boolean;
  last_session_id: string | null;
  source?: "workspace" | "discovered";
  source_agents?: string[];
  last_active_at?: string | null;
  pinned?: boolean;
  hidden?: boolean;
  active_runs?: RunSnapshot[];
  sessions?: SessionSummary[];
}

export interface SessionTurn {
  role: "user" | "agent";
  text: string;
  at: string;
  run_id: string | null;
  status: string | null;
}

export interface SessionSummary {
  session_id: string;
  project_id: string;
  agent: string;
  title: string;
  created_at: string;
  updated_at: string;
  turn_count: number;
  last_run_id: string | null;
}

export interface SessionDetail extends SessionSummary {
  turns: SessionTurn[];
  last_run: RunSnapshot | null;
}

export interface RemoteProjectList {
  projects: RemoteProject[];
  count: number;
  hidden_count?: number;
  runnable_count: number;
  agents: BridgeApp[];
  available_agents: string[];
  device_name: string;
  platform: string | null;
}

export interface ProjectGitDiff {
  project_id: string;
  is_git_repo: boolean;
  branch: string;
  diff_stat: string;
  changed_files: string[];
  summary: string;
}

export interface NativeSessionSummary {
  session_id: string;
  agent: string;
  title: string;
  updated_at?: string;
  message_count?: number;
}

export type SandboxMode = "read-only" | "workspace-write" | "danger-full-access";

export interface ChatStep {
  id: string;
  title: string;
  status: "done" | "awaiting_approval" | "rejected" | "running";
  approval_id?: string;
  tool?: string;
  duration_ms?: number;
  args_preview?: string;
  result_preview?: string;
}

export interface CodexStatus {
  available: boolean;
  path: string | null;
  source: string | null;
  sandboxed: boolean;
  version?: string | null;
  install_hint?: string | null;
  message?: string;
  codex_home: string;
  config_exists: boolean;
}

export interface CodexSyncResult {
  codex_home: string;
  config_path: string;
  provider: {
    provider_id: string;
    name: string;
    base_url: string;
    model: string;
    wire_api: string;
  };
  sandbox_mode: SandboxMode;
  approval_policy: string;
  mcp_servers: string[];
}

export interface WorkspaceDiffFile {
  path: string;
  status: "M" | "A" | "D" | "R" | "?";
  added: number;
  removed: number;
}

export interface WorkspaceDiffResponse {
  workspace: string;
  is_git_repo: boolean;
  branch: string;
  files: WorkspaceDiffFile[];
  selected_file: string | null;
  diff: string;
}

export interface PluginItem {
  id: string;
  name: string;
  version: string;
  kind: "skill" | "mcp_stdio" | "mcp_http";
  description: string;
  permission: string;
  permissions: string[];
  source: string;
  author: string;
  enabled?: boolean;
  installed?: boolean;
  config: Record<string, unknown>;
  warnings?: string[];
  original_name?: string;
  last_test?: {
    ok: boolean;
    latency_ms: number;
    tool_count: number;
    error?: string | null;
    tested_at: string;
  };
}

export interface PluginTestResult {
  ok: boolean;
  kind: string;
  latency_ms: number;
  tools: { name: string; description: string }[];
  message?: string;
  error?: string | null;
}

export interface CodexImportResult {
  found: boolean;
  path: string;
  candidates: PluginItem[];
  dry_run: boolean;
  imported: PluginItem[];
  errors?: { id: string; error: string }[];
  message?: string;
  error?: string;
}

export interface SkillsCatalogResponse {
  prompt: string;
  total_skills: number;
  included_skills: number;
  used_bytes: number;
  budget_bytes: number;
  truncated: boolean;
  skills: {
    name: string;
    slug: string;
    description: string;
    permission: string;
    source: string;
  }[];
}

export interface AgentsMdResponse {
  sources: { path: string; name: string; chars: number }[];
  combined: string;
  truncated: boolean;
  total_chars: number;
  max_chars: number;
}

export interface ChatAttachmentInput {
  kind: "image" | "document";
  name: string;
  content: string;
  is_base64?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments?: { kind: string; name: string }[];
  steps?: ChatStep[];
  route?: string | null;
  model_id?: string | null;
  created_at: string;
}

export interface ChatSessionSummary {
  session_id: string;
  title: string;
  pinned: boolean;
  model_id: string;
  reasoning_effort: string;
  web_search_mode: string;
  message_count: number;
  last_preview: string;
  created_at: string;
  updated_at: string;
}

export interface ChatSessionDetail {
  session_id: string;
  title: string;
  pinned: boolean;
  model_id: string;
  reasoning_effort: string;
  web_search_mode: string;
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface ScheduleItem {
  id: string;
  name: string;
  kind: "briefing" | "jme_backup" | string;
  description: string;
  time_hhmm: string;
  enabled: boolean;
  last_run_at: string | null;
  last_run_date: string | null;
  last_status: string | null;
}

export interface ScheduleRunRecord {
  id: string;
  schedule_id: string;
  kind: string;
  status: string;
  summary: string;
  ran_at: string;
}

export interface BriefingReport {
  id: string;
  date: string;
  generated_at: string;
  title: string;
  markdown: string;
  summary: string;
}

export interface JmeBackupFile {
  filename: string;
  path: string;
  size_bytes: number;
  created_at: string;
}

export interface OpsStatus {
  platform?: "windows" | "macos" | "linux" | string;
  tools: {
    mdfind: boolean;
    ffmpeg: boolean;
    brew: boolean;
    winget?: boolean;
    package_manager?: "winget" | "brew" | null;
    trash_backend?: "recycle_bin" | "trash" | string;
  };
  allowed_media_roots: string[];
  recent_audit: Array<Record<string, unknown> & { ts?: string; action?: string }>;
}

export interface PermissionItem {
  id: string;
  title: string;
  description: string;
  optional: boolean;
  status: "granted" | "missing" | "manual";
  pane_uri: string;
}

export interface PermissionsStatus {
  is_macos: boolean;
  build_id: string;
  should_show_guide: boolean;
  resumed_after_restart: boolean;
  items: PermissionItem[];
}

export interface CloudStatus {
  logged_in: boolean;
  connected: boolean;
  cloud_base_url: string;
  user_id: string | null;
  email: string | null;
  nickname: string | null;
  membership_tier?: string;
  membership_tier_label?: string;
  can_access_admin?: boolean;
  admin_role?: string;
  balance_credits: number;
  total_used_credits: number;
  signup_bonus_claimed: boolean;
  last_sync_at: string | null;
}

export interface CloudSendOtpResponse {
  sent: boolean;
  email: string;
  purpose: string;
  cooldown_seconds: number;
  expires_in_seconds: number;
  dev_code?: string;
}

export interface CloudRegisterResponse {
  logged_in: boolean;
  bonus_granted: boolean;
  bonus_credits: number;
  message: string;
  status: CloudStatus;
}

export interface CloudQuota {
  user_id: string;
  email: string;
  nickname: string;
  status: string;
  membership_tier?: string;
  membership_tier_label?: string;
  can_access_admin?: boolean;
  admin_role?: string;
  balance_credits: number;
  total_used_credits: number;
  signup_bonus_claimed: boolean;
  created_at: string;
}

export interface CloudLedgerItem {
  id: string;
  delta_credits: number;
  balance_after: number;
  kind: string;
  kind_label: string;
  ref_id: string;
  model_id: string;
  note: string;
  created_at: string;
}

export interface CloudLedgerResponse {
  items: CloudLedgerItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CloudModel {
  id: string;
  display_name: string;
  tier: string;
  credits_per_1k_input: number;
  credits_per_1k_output: number;
  description: string;
}

export interface CloudSyncResult {
  synced: boolean;
  last_sync_at: string;
  latest_seq: number;
  records: Array<{
    record_key: string;
    payload: Record<string, unknown>;
    seq: number;
    deleted: boolean;
    updated_at: string;
  }>;
}

export interface FastSearchVersionItem {
  path: string;
  name: string;
  source: string;
  mtime_str: string;
  size_bytes: number;
}

export interface FastSearchHit {
  file_id?: string;
  path: string;
  name: string;
  kind?: string;
  source: string;
  ext: string;
  size_bytes: number;
  mtime?: number;
  mtime_str: string;
  snippet: string;
  match_via: string;
  score: number;
  sha256?: string;
  version_stem?: string;
  duplicate_paths: string[];
  duplicate_sources: string[];
  content_status?: string;
  other_versions: FastSearchVersionItem[];
}

export interface FastSearchResponse {
  query: string;
  kind: string;
  count: number;
  items: FastSearchHit[];
  hits: FastSearchHit[];
  elapsed_ms: number;
  parsed_labels: string[];
}

export interface SearchRootItem {
  path: string;
  exists: boolean;
  source: string;
}

export interface FastIndexStatus {
  total_files: number;
  unique_hashes: number;
  by_source: Record<string, number>;
  platform: string;
  phase: string;
  phase1_ms: number;
  total_discovered: number;
  content_done: number;
  content_pending: number;
}

export interface FileDiffResponse {
  file_a: string;
  file_b: string;
  diff: string;
}

export interface FileActionResponse {
  ok: boolean;
  message: string;
  path?: string;
}
