/**
 * Typed API client for the local daemon.
 *
 * The bearer token lives in `localStorage` only; it is never put in a URL, so it
 * cannot leak through access logs or a Referer header. The SSE stream is read
 * with `fetch` (not `EventSource`) precisely so the token can travel in a header
 * and `Last-Event-ID` can be set for reconnect-resume.
 */
import type {
  AgentsMdResponse,
  BridgeApp,
  BriefingReport,
  ChatAttachmentInput,
  ChatSessionDetail,
  ChatSessionSummary,
  CloudLedgerResponse,
  CloudModel,
  CloudQuota,
  CloudRegisterResponse,
  CloudSendOtpResponse,
  CloudStatus,
  CloudSyncResult,
  CodexImportResult,
  CodexStatus,
  CodexSyncResult,
  CostLogs,
  CostSummary,
  DiscoveryDevices,
  EmbeddedJmeImportReport,
  EmbeddedJmeList,
  EmbeddedJmeStatus,
  FastIndexStatus,
  FastSearchResponse,
  FileActionResponse,
  FileDiffResponse,
  Health,
  JmeBackupFile,
  MemoryItem,
  MemoryList,
  MemoryStatus,
  ModelEntry,
  NativeSessionSummary,
  NetworkCandidates,
  OpsStatus,
  PairedDeviceList,
  PairingChallenge,
  PairingQr,
  PairingStatus,
  PermissionsStatus,
  PluginItem,
  PluginTestResult,
  ProjectGitDiff,
  Provider,
  ProviderList,
  RemoteProject,
  SandboxMode,
  SearchRootItem,
  RemoteProjectList,
  RunSnapshot,
  RunStatus,
  ScheduleItem,
  ScheduleRunRecord,
  SessionDetail,
  SessionSummary,
  Settings,
  SkillsCatalogResponse,
  SyncPayload,
  WorkspaceDiffResponse,
  WorkspaceInfo,
} from "./types";

export const TOKEN_KEY = "jarvis.desktop.token";
const API = "/api/v1";

declare global {
  interface Window {
    __JARVIS_LOCAL_TOKEN__?: string;
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;

  constructor(status: number, code: string, message: string, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Hydrate the local bearer token from Tauri's injected global (`window.__JARVIS_LOCAL_TOKEN__`)
 * or URL `#token=...` hash (immediately scrubbing the hash from history), then fall back to localStorage.
 */
export function hydrateLocalToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const injected =
      typeof window.__JARVIS_LOCAL_TOKEN__ === "string"
        ? window.__JARVIS_LOCAL_TOKEN__.trim()
        : "";
    if (injected.length > 0) {
      window.localStorage.setItem(TOKEN_KEY, injected);
      return injected;
    }

    const hash = window.location?.hash ?? "";
    if (hash.startsWith("#")) {
      const hashToken = new URLSearchParams(hash.slice(1)).get("token")?.trim() ?? "";
      if (hashToken.length > 0) {
        window.localStorage.setItem(TOKEN_KEY, hashToken);
        const cleanUrl = `${window.location.pathname}${window.location.search}`;
        window.history.replaceState(null, "", cleanUrl);
        return hashToken;
      }
    }

    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

if (typeof window !== "undefined") {
  hydrateLocalToken();
}

export function getToken(): string | null {
  return hydrateLocalToken();
}

export function setToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode: token simply is not persisted */
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export interface ProviderInput {
  id?: string;
  name: string;
  api_type: string;
  base_url: string;
  api_key?: string;
  api_key_env?: string;
  enabled?: boolean;
  cost_multiplier?: number;
}

export interface ModelInput {
  id?: string;
  provider_id: string;
  model_id: string;
  display_name?: string;
  input_cost_per_million?: number;
  output_cost_per_million?: number;
  cache_read_cost_per_million?: number;
  context_window?: number;
  reasoning_efforts?: string[];
  enabled?: boolean;
  tags?: string[];
}

export interface CreateRunInput {
  workspace_id: string;
  prompt: string;
  agent?: string;
  model?: string;
  require_approval?: boolean;
  timeout_seconds?: number;
}

export class ApiClient {
  private onUnauthorized?: () => void;

  constructor(onUnauthorized?: () => void) {
    this.onUnauthorized = onUnauthorized;
  }

  private headers(extra?: HeadersInit): HeadersInit {
    const token = getToken();
    return {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extra ?? {}),
    };
  }

  async request<T>(path: string, init?: RequestInit & { query?: Query }): Promise<T> {
    const { query, ...rest } = init ?? {};
    const url = withQuery(`${API}${path}`, query);
    let response: Response;
    try {
      response = await fetch(url, {
        ...rest,
        headers: this.headers({
          ...(rest.body ? { "Content-Type": "application/json" } : {}),
          ...(rest.headers ?? {}),
        }),
      });
    } catch (error) {
      throw new ApiError(0, "network_error", `无法连接守护进程：${(error as Error).message}`);
    }
    if (response.status === 401) {
      this.onUnauthorized?.();
    }
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { error: { code: "bad_response", message: text.slice(0, 200) } };
      }
    }
    if (!response.ok) {
      const parsed = payload as { error?: { code?: string; message?: string; detail?: unknown } } | null;
      throw new ApiError(
        response.status,
        parsed?.error?.code ?? `http_${response.status}`,
        parsed?.error?.message ?? `请求失败（HTTP ${response.status}）`,
        parsed?.error?.detail,
      );
    }
    return payload as T;
  }

  // ------------------------------------------------------------------ system
  health(): Promise<Health> {
    return this.request<Health>("/health");
  }

  settings(): Promise<Settings> {
    return this.request<Settings>("/settings");
  }

  updateSettings(patch: Partial<Settings> & { jme_token?: string }): Promise<Settings> {
    return this.request<Settings>("/settings", { method: "PUT", body: JSON.stringify(patch) });
  }

  opsStatus(): Promise<OpsStatus> {
    return this.request<OpsStatus>("/ops/status");
  }

  permissionsStatus(): Promise<PermissionsStatus> {
    return this.request<PermissionsStatus>("/permissions/status");
  }

  openPermissionPane(permissionId: string): Promise<{ opened: boolean; uri: string; in_progress: boolean }> {
    return this.request("/permissions/open-pane", {
      method: "POST",
      body: JSON.stringify({ permission_id: permissionId }),
    });
  }

  completePermissionsGuide(): Promise<PermissionsStatus> {
    return this.request<PermissionsStatus>("/permissions/complete", {
      method: "POST",
    });
  }

  // ------------------------------------------------------------------ embedded jme
  jmeStatus(): Promise<EmbeddedJmeStatus> {
    return this.request<EmbeddedJmeStatus>("/jme/status");
  }

  jmeList(params: {
    q?: string;
    limit?: number;
    offset?: number;
    memory_type?: string;
    status?: string;
  }): Promise<EmbeddedJmeList> {
    return this.request<EmbeddedJmeList>("/jme/memories", { query: params });
  }

  jmeCreate(body: {
    memory_type: string;
    content: string;
    summary?: string;
    importance?: number;
    confidence?: number;
  }): Promise<{ data: MemoryItem }> {
    return this.request<{ data: MemoryItem }>("/jme/memories", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  jmeUpdate(id: string, patch: Record<string, unknown>): Promise<{ data: MemoryItem }> {
    return this.request<{ data: MemoryItem }>(`/jme/memories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  jmeDelete(id: string, options?: { reason?: string; hard?: boolean }): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/jme/memories/${encodeURIComponent(id)}`, {
      method: "DELETE",
      query: options,
    });
  }

  jmeImport(body: { source_path: string; dry_run?: boolean }): Promise<EmbeddedJmeImportReport> {
    return this.request<EmbeddedJmeImportReport>("/jme/import", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // ------------------------------------------------------------------ memory
  memoryStatus(): Promise<MemoryStatus> {
    return this.request<MemoryStatus>("/memory/status");
  }

  memoryList(params: {
    q?: string;
    limit?: number;
    offset?: number;
    memory_type?: string;
    status?: string;
  }): Promise<MemoryList> {
    return this.request<MemoryList>("/memory/items", { query: params });
  }

  memoryGet(id: string): Promise<{ connected: boolean; item: MemoryItem }> {
    return this.request<{ connected: boolean; item: MemoryItem }>(`/memory/items/${encodeURIComponent(id)}`);
  }

  memoryCreate(body: {
    memory_type: string;
    content: string;
    summary?: string;
    importance?: number;
    confidence?: number;
  }): Promise<{ connected: boolean; item: MemoryItem }> {
    return this.request<{ connected: boolean; item: MemoryItem }>("/memory/items", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  memoryUpdate(id: string, patch: Record<string, unknown>): Promise<{ connected: boolean; item: MemoryItem }> {
    return this.request<{ connected: boolean; item: MemoryItem }>(
      `/memory/items/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
  }

  memoryDelete(
    id: string,
    options?: { forget_request_id?: string; confirmation_token?: string },
  ): Promise<{ connected: boolean; item: MemoryItem }> {
    return this.request<{ connected: boolean; item: MemoryItem }>(
      `/memory/items/${encodeURIComponent(id)}`,
      { method: "DELETE", query: options },
    );
  }

  // -------------------------------------------------------------------- cost
  costSummary(days: number): Promise<CostSummary> {
    return this.request<CostSummary>("/cost/summary", { query: { days } });
  }

  costLogs(params: { limit?: number; app_type?: string; provider_id?: string }): Promise<CostLogs> {
    return this.request<CostLogs>("/cost/logs", { query: params });
  }

  costSyncPayload(sinceTs: number): Promise<SyncPayload> {
    return this.request<SyncPayload>("/cost/sync-payload", { query: { since_ts: sinceTs } });
  }

  // ------------------------------------------------------------------ models
  providers(): Promise<ProviderList> {
    return this.request<ProviderList>("/models");
  }

  createProvider(input: ProviderInput): Promise<Provider> {
    return this.request<Provider>("/models/providers", { method: "POST", body: JSON.stringify(input) });
  }

  updateProvider(id: string, input: Partial<ProviderInput>): Promise<Provider> {
    return this.request<Provider>(`/models/providers/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  deleteProvider(id: string, cascade = false): Promise<{ deleted: boolean; id: string; cascaded_models: number }> {
    return this.request(`/models/providers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      query: { cascade },
    });
  }

  createModel(input: ModelInput): Promise<ModelEntry> {
    return this.request<ModelEntry>("/models/items", { method: "POST", body: JSON.stringify(input) });
  }

  updateModel(id: string, input: Partial<ModelInput>): Promise<ModelEntry> {
    return this.request<ModelEntry>(`/models/items/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  deleteModel(id: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/models/items/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  exportClientConfig(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>("/models/export-client-config");
  }

  // ------------------------------------------------------------------ pairing
  //
  // ``/pairing/claim`` is deliberately absent: only the phone redeems a code, and
  // a console that could claim would be a second way to spend it.
  networkCandidates(): Promise<NetworkCandidates> {
    return this.request<NetworkCandidates>("/pairing/network-candidates");
  }

  createPairingQr(input: {
    host_ip: string;
    include_jme?: boolean;
    include_jkg?: boolean;
    include_bridge?: boolean;
    jme_url?: string;
    jkg_url?: string;
    ttl_seconds?: number;
  }): Promise<PairingQr> {
    return this.request<PairingQr>("/pairing/qr", { method: "POST", body: JSON.stringify(input) });
  }

  pairingStatus(pairId: string): Promise<PairingStatus> {
    return this.request<PairingStatus>(`/pairing/status/${encodeURIComponent(pairId)}`);
  }

  cancelPairing(pairId: string): Promise<{ cancelled: boolean; pair_id: string }> {
    return this.request(`/pairing/session/${encodeURIComponent(pairId)}`, { method: "DELETE" });
  }

  // ------------------------------------------------------------------ bridge
  apps(refresh = false): Promise<{ apps: BridgeApp[]; available_count: number; platform: string }> {
    return this.request("/bridge/apps", { query: { refresh } });
  }

  workspaces(): Promise<{ workspaces: WorkspaceInfo[]; count: number }> {
    return this.request("/bridge/workspaces");
  }

  // --------------------------------------------------------------- discovery
  //
  // The console's half of module C: see which phones are on the LAN, mint a
  // 6-digit code, then poll the decision. The code is shown here *and* pushed to
  // the phone, so the operator compares the two screens — that comparison is the
  // security property, not the digits alone.
  discoveryDevices(): Promise<DiscoveryDevices> {
    return this.request<DiscoveryDevices>("/discovery/devices");
  }

  startPairing(phoneId: string): Promise<PairingChallenge> {
    return this.request<PairingChallenge>("/discovery/pair", {
      method: "POST",
      body: JSON.stringify({ phone_id: phoneId }),
    });
  }

  pairingChallenge(pairId: string): Promise<PairingChallenge> {
    return this.request<PairingChallenge>(`/discovery/pair/${encodeURIComponent(pairId)}`);
  }

  cancelChallenge(pairId: string): Promise<{ cancelled: boolean; pair_id: string }> {
    return this.request(`/discovery/pair/${encodeURIComponent(pairId)}`, { method: "DELETE" });
  }

  pairedDevices(): Promise<PairedDeviceList> {
    return this.request<PairedDeviceList>("/discovery/paired");
  }

  revokeDevice(deviceId: string): Promise<{ revoked: boolean; device_id: string }> {
    return this.request(`/discovery/paired/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    });
  }

  // ---------------------------------------------------------------- projects
  remoteProjects(refresh = false, includeHidden = false): Promise<RemoteProjectList> {
    return this.request<RemoteProjectList>("/bridge/projects", {
      query: { refresh, include_hidden: includeHidden || undefined },
    });
  }

  putProjectVisibility(
    projectId: string,
    body: { pinned?: boolean; hidden?: boolean },
  ): Promise<{ project_id: string; pinned: boolean; hidden: boolean }> {
    return this.request(`/bridge/projects/${encodeURIComponent(projectId)}/visibility`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  projectGitDiff(projectId: string): Promise<ProjectGitDiff> {
    return this.request<ProjectGitDiff>(`/bridge/projects/${encodeURIComponent(projectId)}/git-diff`);
  }

  nativeSessions(projectId: string, limit = 20): Promise<{ sessions: NativeSessionSummary[]; count: number }> {
    return this.request(`/bridge/projects/${encodeURIComponent(projectId)}/native-sessions`, {
      query: { limit },
    });
  }

  remoteProject(projectId: string): Promise<RemoteProject> {
    return this.request<RemoteProject>(`/bridge/projects/${encodeURIComponent(projectId)}`);
  }

  sendProjectMessage(
    projectId: string,
    body: { message: string; session_id?: string; agent?: string },
  ): Promise<{ session_id: string; project_id: string; agent: string; accepted: boolean; turn_count: number }> {
    return this.request(`/bridge/projects/${encodeURIComponent(projectId)}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  sessions(projectId?: string, limit = 20): Promise<{ sessions: SessionSummary[]; count: number }> {
    return this.request("/bridge/sessions", { query: { project_id: projectId, limit } });
  }

  session(sessionId: string): Promise<SessionDetail> {
    return this.request<SessionDetail>(`/bridge/sessions/${encodeURIComponent(sessionId)}`);
  }

  deleteSession(sessionId: string): Promise<{ deleted: boolean; session_id: string }> {
    return this.request(`/bridge/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
  }

  runSession(
    sessionId: string,
    body: { model?: string; timeout_seconds?: number; require_approval?: boolean } = {},
  ): Promise<{ session_id: string; project_id: string; agent: string; supports_resume: boolean; run: RunSnapshot }> {
    return this.request(`/bridge/sessions/${encodeURIComponent(sessionId)}/runs`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  createRun(input: CreateRunInput): Promise<RunSnapshot> {
    return this.request<RunSnapshot>("/bridge/runs", { method: "POST", body: JSON.stringify(input) });
  }

  runs(limit = 50): Promise<{ runs: RunSnapshot[]; count: number }> {
    return this.request("/bridge/runs", { query: { limit } });
  }

  run(runId: string): Promise<RunSnapshot> {
    return this.request<RunSnapshot>(`/bridge/runs/${encodeURIComponent(runId)}`);
  }

  approve(
    runId: string,
    approvalId: string,
    decision: "approve" | "reject",
    reason?: string,
  ): Promise<RunSnapshot> {
    return this.request<RunSnapshot>(`/bridge/runs/${encodeURIComponent(runId)}/approve`, {
      method: "POST",
      body: JSON.stringify({ approval_id: approvalId, decision, reason }),
    });
  }

  cancelRun(runId: string): Promise<RunSnapshot> {
    return this.request<RunSnapshot>(`/bridge/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
  }

  // ------------------------------------------------------------------ chat (JAI)
  chatSessions(q = "", limit = 50): Promise<{ sessions: ChatSessionSummary[]; count: number }> {
    return this.request("/chat/sessions", { query: { q: q || undefined, limit } });
  }

  createChatSession(body: {
    title?: string;
    model_id?: string;
    reasoning_effort?: string;
    web_search_mode?: string;
  } = {}): Promise<{ session: ChatSessionDetail }> {
    return this.request("/chat/sessions", { method: "POST", body: JSON.stringify(body) });
  }

  chatSession(sessionId: string): Promise<{ session: ChatSessionDetail }> {
    return this.request(`/chat/sessions/${encodeURIComponent(sessionId)}`);
  }

  updateChatSession(
    sessionId: string,
    patch: {
      title?: string;
      pinned?: boolean;
      model_id?: string;
      reasoning_effort?: string;
      web_search_mode?: string;
    },
  ): Promise<{ session: ChatSessionDetail }> {
    return this.request(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  deleteChatSession(sessionId: string): Promise<{ deleted: boolean; session_id: string }> {
    return this.request(`/chat/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
  }

  approveChatRun(
    runId: string,
    approvalId: string,
    decision: "approve" | "reject",
  ): Promise<{ run_id: string; approval_id: string; decision: string }> {
    return this.request(`/chat/${encodeURIComponent(runId)}/approve`, {
      method: "POST",
      body: JSON.stringify({ approval_id: approvalId, decision }),
    });
  }

  cancelChatRun(runId: string): Promise<{ run_id: string; cancelled: boolean }> {
    return this.request(`/chat/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
  }

  streamChatSend(
    body: {
      session_id?: string;
      message: string;
      model_id?: string;
      reasoning_effort?: string;
      web_search_mode?: string;
      attachments?: ChatAttachmentInput[];
      sandbox_mode?: SandboxMode;
      workspace_path?: string;
    },
    options: {
      onEvent: (event: { id?: number; type: string; data: Record<string, unknown> }) => void;
      onDone?: () => void;
      onError?: (error: ApiError) => void;
    },
  ): () => void {
    const controller = new AbortController();
    const token = getToken();
    const headers: Record<string, string> = {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    void (async () => {
      try {
        const response = await fetch(`${API}/chat/send`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (response.status === 401) {
          this.onUnauthorized?.();
          throw new ApiError(401, "unauthorized", "令牌无效或已过期");
        }
        if (!response.ok || !response.body) {
          throw new ApiError(response.status, "stream_failed", `对话流打开失败（HTTP ${response.status}）`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const parsed = parseFrame(frame);
            if (parsed) options.onEvent(parsed);
            boundary = buffer.indexOf("\n\n");
          }
        }
        options.onDone?.();
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        options.onError?.(
          error instanceof ApiError
            ? error
            : new ApiError(0, "stream_failed", (error as Error).message),
        );
      }
    })();

    return () => controller.abort();
  }

  // ---------------------------------------------------------------- schedules
  schedules(): Promise<{ schedules: ScheduleItem[]; count: number }> {
    return this.request("/schedules");
  }

  updateSchedule(
    scheduleId: string,
    patch: { enabled?: boolean; time_hhmm?: string; name?: string },
  ): Promise<ScheduleItem> {
    return this.request(`/schedules/${encodeURIComponent(scheduleId)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  }

  runSchedule(scheduleId: string): Promise<ScheduleRunRecord> {
    return this.request(`/schedules/${encodeURIComponent(scheduleId)}/run`, { method: "POST" });
  }

  scheduleHistory(limit = 30): Promise<{ history: ScheduleRunRecord[]; count: number }> {
    return this.request("/schedules/history", { query: { limit } });
  }

  latestBriefing(): Promise<{ available: boolean; briefing: BriefingReport | null }> {
    return this.request("/schedules/briefings/latest");
  }

  scheduleBackups(): Promise<{ backups: JmeBackupFile[]; count: number; backup_dir: string }> {
    return this.request("/schedules/backups");
  }

  // ------------------------------------------------------------------ cloud account
  cloudStatus(): Promise<CloudStatus> {
    return this.request<CloudStatus>("/cloud/status");
  }

  updateCloudConfig(cloudBaseUrl: string): Promise<CloudStatus> {
    return this.request<CloudStatus>("/cloud/config", {
      method: "PUT",
      body: JSON.stringify({ cloud_base_url: cloudBaseUrl }),
    });
  }

  cloudSendOtp(email: string, purpose: "register" | "login" | "reset" | "delete" = "register"): Promise<CloudSendOtpResponse> {
    return this.request<CloudSendOtpResponse>("/cloud/send-otp", {
      method: "POST",
      body: JSON.stringify({ email, purpose }),
    });
  }

  cloudRegister(body: {
    email: string;
    otp_code: string;
    password: string;
    nickname?: string;
  }): Promise<CloudRegisterResponse> {
    return this.request<CloudRegisterResponse>("/cloud/register", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  cloudLogin(body: {
    email: string;
    password?: string;
    otp_code?: string;
  }): Promise<{ logged_in: boolean; status: CloudStatus }> {
    return this.request("/cloud/login", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  cloudLogout(): Promise<{ logged_out: boolean }> {
    return this.request("/cloud/logout", { method: "POST" });
  }

  cloudDeleteAccount(body: { password?: string; otp_code?: string }): Promise<{ deleted: boolean; email: string }> {
    return this.request("/cloud/account", {
      method: "DELETE",
      body: JSON.stringify(body),
    });
  }

  cloudQuota(): Promise<CloudQuota> {
    return this.request<CloudQuota>("/cloud/quota");
  }

  cloudLedger(limit = 30, offset = 0): Promise<CloudLedgerResponse> {
    return this.request<CloudLedgerResponse>("/cloud/ledger", { query: { limit, offset } });
  }

  cloudRedeem(code: string): Promise<{ redeemed_credits: number; balance_credits: number; code: string }> {
    return this.request("/cloud/redeem", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
  }

  cloudModels(): Promise<{ models: CloudModel[]; reachable: boolean }> {
    return this.request("/cloud/models");
  }

  cloudSyncNow(preferences?: Record<string, unknown>): Promise<CloudSyncResult> {
    return this.request<CloudSyncResult>("/cloud/sync/now", {
      method: "POST",
      body: JSON.stringify({ preferences }),
    });
  }

  /**
   * Follow a run's SSE stream. Returns an abort function.
   * `onEvent` receives every frame; `onDone` fires when the server closes the
   * stream (run reached a terminal state or the poll window elapsed).
   */
  streamRun(
    runId: string,
    options: {
      lastEventId?: number;
      onEvent: (event: { id?: number; type: string; data: Record<string, unknown> }) => void;
      onDone?: () => void;
      onError?: (error: ApiError) => void;
    },
  ): () => void {
    const controller = new AbortController();
    const token = getToken();
    const headers: Record<string, string> = { Accept: "text/event-stream" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.lastEventId) headers["Last-Event-ID"] = String(options.lastEventId);

    void (async () => {
      try {
        const response = await fetch(`${API}/bridge/runs/${encodeURIComponent(runId)}/events`, {
          headers,
          signal: controller.signal,
        });
        if (response.status === 401) {
          this.onUnauthorized?.();
          throw new ApiError(401, "unauthorized", "令牌无效或已过期");
        }
        if (!response.ok || !response.body) {
          throw new ApiError(response.status, "stream_failed", `事件流打开失败（HTTP ${response.status}）`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const parsed = parseFrame(frame);
            if (parsed) options.onEvent(parsed);
            boundary = buffer.indexOf("\n\n");
          }
        }
        options.onDone?.();
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        options.onError?.(
          error instanceof ApiError
            ? error
            : new ApiError(0, "stream_failed", (error as Error).message),
        );
      }
    })();

    return () => controller.abort();
  }

  // ------------------------------------------------------------------ fast file search V2
  searchFiles(params: {
    q?: string;
    kind?: string;
    limit?: number;
    source?: string;
    dedupe?: boolean;
    cluster_versions?: boolean;
  }): Promise<FastSearchResponse> {
    return this.request<FastSearchResponse>("/files/search", {
      query: {
        q: params.q ?? "",
        kind: params.kind ?? "all",
        limit: params.limit ?? 30,
        source: params.source ?? "",
        dedupe: params.dedupe ?? true,
        cluster_versions: params.cluster_versions ?? true,
      },
    });
  }

  fileRoots(): Promise<{ roots: SearchRootItem[] }> {
    return this.request<{ roots: SearchRootItem[] }>("/files/roots");
  }

  addFileRoot(path: string): Promise<{ ok: boolean; message: string; roots: SearchRootItem[] }> {
    return this.request("/files/roots/add", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  }

  removeFileRoot(path: string): Promise<{ ok: boolean; message: string; roots: SearchRootItem[] }> {
    return this.request("/files/roots/remove", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  }

  rescanFileRoots(): Promise<{ ok: boolean; discovered: number; updated: number; elapsed_ms: number }> {
    return this.request("/files/roots/rescan", { method: "POST", body: "{}" });
  }

  fileIndexStatus(): Promise<FastIndexStatus> {
    return this.request<FastIndexStatus>("/files/index-status");
  }

  locateFile(path: string): Promise<FileActionResponse> {
    return this.request<FileActionResponse>("/files/locate", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  }

  openFile(path: string): Promise<FileActionResponse> {
    return this.request<FileActionResponse>("/files/open", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  }

  copyFile(path: string): Promise<FileActionResponse> {
    return this.request<FileActionResponse>("/files/copy", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  }

  diffFiles(a: string, b: string): Promise<FileDiffResponse> {
    return this.request<FileDiffResponse>("/files/diff", {
      query: { a, b },
    });
  }

  // ------------------------------------------------------------------ plugins & Codex ecosystem
  pluginsMarketplace(): Promise<{ items: PluginItem[]; count: number }> {
    return this.request("/plugins/marketplace");
  }

  pluginsInstalled(): Promise<{ items: PluginItem[]; count: number }> {
    return this.request("/plugins/installed");
  }

  installPlugin(payload: {
    manifest: Record<string, unknown>;
    skill_content?: string;
  }): Promise<{ plugin: PluginItem }> {
    return this.request("/plugins/install", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  togglePlugin(pluginId: string, enabled?: boolean): Promise<{ plugin: PluginItem }> {
    return this.request(`/plugins/${encodeURIComponent(pluginId)}/toggle`, {
      method: "POST",
      body: JSON.stringify(enabled === undefined ? {} : { enabled }),
    });
  }

  testPlugin(pluginId: string): Promise<PluginTestResult> {
    return this.request(`/plugins/${encodeURIComponent(pluginId)}/test`, {
      method: "POST",
      body: "{}",
    });
  }

  uninstallPlugin(pluginId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/plugins/${encodeURIComponent(pluginId)}`, {
      method: "DELETE",
    });
  }

  importCodexConfig(payload: {
    config_path?: string;
    selected_ids?: string[];
    dry_run?: boolean;
  }): Promise<CodexImportResult> {
    return this.request("/plugins/import-codex", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  abortPluginRun(runId: string): Promise<{ run_id: string; cancelled: boolean }> {
    return this.request(`/plugins/runs/${encodeURIComponent(runId)}/abort`, {
      method: "POST",
      body: "{}",
    });
  }

  approvePluginRun(
    runId: string,
    approvalId: string,
    decision: "approve" | "reject",
  ): Promise<{ run_id: string; approval_id: string; decision: string }> {
    return this.request(`/plugins/runs/${encodeURIComponent(runId)}/approve`, {
      method: "POST",
      body: JSON.stringify({ approval_id: approvalId, decision }),
    });
  }

  pluginSkills(workspacePath = ""): Promise<SkillsCatalogResponse> {
    return this.request("/plugins/skills", {
      query: { workspace_path: workspacePath },
    });
  }

  pluginAgentsMd(workspacePath = ""): Promise<AgentsMdResponse> {
    return this.request("/plugins/agents-md", {
      query: { workspace_path: workspacePath },
    });
  }

  // ------------------------------------------------------------------ true Codex sidecar
  codexStatus(): Promise<CodexStatus> {
    return this.request<CodexStatus>("/codex/status");
  }

  codexWorkspaceDiff(workspacePath: string, file = ""): Promise<WorkspaceDiffResponse> {
    return this.request<WorkspaceDiffResponse>("/codex/workspace-diff", {
      query: { workspace_path: workspacePath, file },
    });
  }

  codexSyncConfig(payload: {
    sandbox_mode?: SandboxMode;
    approval_policy?: "untrusted" | "on-request" | "never";
    model_id?: string;
  }): Promise<CodexSyncResult> {
    return this.request<CodexSyncResult>("/codex/config/sync", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  approveCodexTurn(
    runId: string,
    approvalId: string,
    decision: "approve" | "decline",
  ): Promise<{ run_id: string; approval_id: string; decision: string }> {
    return this.request(`/codex/turns/${encodeURIComponent(runId)}/approve`, {
      method: "POST",
      body: JSON.stringify({ approval_id: approvalId, decision }),
    });
  }

  interruptCodexTurn(runId: string): Promise<{ run_id: string; interrupted: boolean }> {
    return this.request(`/codex/turns/${encodeURIComponent(runId)}/interrupt`, {
      method: "POST",
      body: "{}",
    });
  }

  streamCodexTurn(
    body: {
      workspace_path: string;
      message: string;
      sandbox_mode?: SandboxMode;
      approval_policy?: "untrusted" | "on-request" | "never";
      model_id?: string;
      thread_id?: string;
    },
    options: {
      onEvent: (event: { id?: number; type: string; data: Record<string, unknown> }) => void;
      onDone?: () => void;
      onError?: (error: ApiError) => void;
    },
  ): () => void {
    const controller = new AbortController();
    const token = getToken();
    const headers: Record<string, string> = {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    void (async () => {
      try {
        const response = await fetch(`${API}/codex/turns`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (response.status === 401) {
          this.onUnauthorized?.();
          throw new ApiError(401, "unauthorized", "令牌无效或已过期");
        }
        if (!response.ok || !response.body) {
          throw new ApiError(response.status, "stream_failed", `Codex 事件流打开失败（HTTP ${response.status}）`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const parsed = parseFrame(frame);
            if (parsed) options.onEvent(parsed);
            boundary = buffer.indexOf("\n\n");
          }
        }
        options.onDone?.();
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        options.onError?.(
          error instanceof ApiError
            ? error
            : new ApiError(0, "stream_failed", (error as Error).message),
        );
      }
    })();

    return () => controller.abort();
  }
}

function parseFrame(frame: string): { id?: number; type: string; data: Record<string, unknown> } | null {
  let id: number | undefined;
  let type = "message";
  const dataLines: string[] = [];
  for (const rawLine of frame.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("id:")) {
      const parsed = Number(line.slice(3).trim());
      if (!Number.isNaN(parsed)) id = parsed;
    } else if (line.startsWith("event:")) {
      type = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }
  if (!dataLines.length) return null;
  let data: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(dataLines.join("\n"));
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    data = { raw: dataLines.join("\n") };
  }
  return { id, type, data };
}

export const isActiveStatus = (status: RunStatus): boolean =>
  status === "queued" || status === "running" || status === "awaiting_approval";

export const TERMINAL_STATUSES: RunStatus[] = ["completed", "failed", "cancelled"];
