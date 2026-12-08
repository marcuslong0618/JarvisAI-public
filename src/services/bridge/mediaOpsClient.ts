import type { DesktopLink } from '@/services/security/apiKeyStore';

export type MediaOpsFetch = (url: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_TIMEOUT_MS = 10_000;

export interface RemoteMediaFileEntry {
  file_id: string;
  name: string;
  kind: 'video' | 'audio' | 'image' | 'doc';
  mime_type: string;
  size_bytes: number;
  modified_at: string;
  root_label: string;
  can_direct_play: boolean;
  needs_transcode: boolean;
  readable?: boolean;
}

export interface BrowseRootEntry {
  root_id: string;
  label: string;
  readable: boolean;
}

export interface BrowseFolderEntry {
  name: string;
  path: string;
  modified_at: string;
}

export interface BrowseFilesResponse {
  mode: 'roots' | 'directory';
  root_id?: string;
  root_label?: string;
  path?: string;
  roots?: BrowseRootEntry[];
  folders: BrowseFolderEntry[];
  files: RemoteMediaFileEntry[];
}

export interface StreamTokenResponse {
  stream_token: string;
  file_id: string;
  name: string;
  kind: 'video' | 'audio' | 'image' | 'doc';
  mime_type: string;
  size_bytes: number;
  can_direct_play: boolean;
  needs_transcode: boolean;
  stream_url: string;
  hls_url: string | null;
  preview_url: string;
  expires_at: string;
}

export interface CleanupScanResponse {
  confirm_token: string;
  count: number;
  total_bytes: number;
  min_age_days: number;
  items: Array<{
    item_id: string;
    name: string;
    size_bytes: number;
    category: string;
    age_days: number;
  }>;
}

export interface CleanupExecuteResponse {
  moved_count: number;
  freed_bytes: number;
  failed_items: Array<{ item_id: string; reason: string }>;
  trash_mode: boolean;
}

export interface DownloadJobResponse {
  download_id: string;
  filename: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  downloaded_bytes: number;
  total_bytes: number | null;
  percent: number | null;
  error: string | null;
  created_at: string;
}

export interface InstallPlanResponse {
  package: string;
  brew_available: boolean;
  command: string;
  version: string | null;
  description: string;
}

export interface InstallExecuteResponse {
  package: string;
  ok: boolean;
  exit_code: number;
  output: string;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function resolveDesktopMediaUrl(baseUrl: string, pathOrUrl: string | null): string | null {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const cleanBase = normalizeBaseUrl(baseUrl);
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${cleanBase}${cleanPath}`;
}

export class MediaOpsClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: MediaOpsFetch;

  constructor(options: {
    link: DesktopLink;
    fetchImpl?: MediaOpsFetch;
  }) {
    this.baseUrl = normalizeBaseUrl(options.link.baseUrl);
    this.token = options.link.deviceToken.trim();
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request<T>(
    path: string,
    init?: RequestInit & { timeoutMs?: number },
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
      if (!resp.ok) {
        let msg = `电脑端请求失败 (${resp.status})`;
        try {
          const body = (await resp.json()) as { error?: { message?: string } };
          if (body?.error?.message) msg = body.error.message;
        } catch {
          /* ignore */
        }
        throw new Error(msg);
      }
      return (await resp.json()) as T;
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error('连接电脑端超时，请检查局域网连接。');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async searchFiles(
    query: string,
    kind: 'all' | 'video' | 'audio' | 'image' | 'doc' = 'all',
    limit = 15,
  ): Promise<{ query: string; kind: string; count: number; items: RemoteMediaFileEntry[] }> {
    const params = new URLSearchParams({
      q: query,
      kind,
      limit: String(limit),
    });
    return this.request(`/api/v1/files/search?${params.toString()}`, { method: 'GET' });
  }

  async browseFiles(options?: {
    rootId?: string;
    path?: string;
    kind?: 'all' | 'video' | 'audio' | 'image' | 'doc';
    sort?: 'time' | 'name' | 'size';
  }): Promise<BrowseFilesResponse> {
    const params = new URLSearchParams({
      root_id: options?.rootId ?? '',
      path: options?.path ?? '',
      kind: options?.kind ?? 'all',
      sort: options?.sort ?? 'time',
    });
    return this.request(`/api/v1/files/browse?${params.toString()}`, { method: 'GET' });
  }

  async issueStreamToken(fileId: string): Promise<StreamTokenResponse> {
    const raw = await this.request<StreamTokenResponse>('/api/v1/files/stream-token', {
      method: 'POST',
      body: JSON.stringify({ file_id: fileId }),
    });
    return {
      ...raw,
      stream_url: resolveDesktopMediaUrl(this.baseUrl, raw.stream_url) ?? raw.stream_url,
      hls_url: resolveDesktopMediaUrl(this.baseUrl, raw.hls_url),
      preview_url: resolveDesktopMediaUrl(this.baseUrl, raw.preview_url) ?? raw.preview_url,
    };
  }

  async scanCleanup(minAgeDays = 30): Promise<CleanupScanResponse> {
    return this.request('/api/v1/ops/cleanup/scan', {
      method: 'POST',
      body: JSON.stringify({ min_age_days: minAgeDays }),
    });
  }

  async executeCleanup(confirmToken: string, itemIds: string[]): Promise<CleanupExecuteResponse> {
    return this.request('/api/v1/ops/cleanup/execute', {
      method: 'POST',
      body: JSON.stringify({ confirm_token: confirmToken, item_ids: itemIds }),
    });
  }

  async startDownload(url: string, filename?: string): Promise<DownloadJobResponse> {
    return this.request('/api/v1/ops/downloads', {
      method: 'POST',
      body: JSON.stringify({ url, ...(filename ? { filename } : {}) }),
    });
  }

  async listDownloads(): Promise<{ count: number; downloads: DownloadJobResponse[] }> {
    return this.request('/api/v1/ops/downloads', { method: 'GET' });
  }

  async planInstall(pkg: string): Promise<InstallPlanResponse> {
    return this.request('/api/v1/ops/install/plan', {
      method: 'POST',
      body: JSON.stringify({ package: pkg }),
    });
  }

  async executeInstall(pkg: string): Promise<InstallExecuteResponse> {
    return this.request('/api/v1/ops/install/execute', {
      method: 'POST',
      body: JSON.stringify({ package: pkg }),
      timeoutMs: 120_000,
    });
  }
}
