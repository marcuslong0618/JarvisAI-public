import { useCallback, useEffect, useRef, useState } from "react";
import type {
  FastIndexStatus,
  FastSearchHit,
  FileDiffResponse,
  SearchRootItem,
} from "../api/types";
import { useApp } from "../context";
import { Empty, Modal, Spinner } from "./ui";

const SOURCE_FILTERS = ["全部", "企微", "微信", "QQ", "钉钉", "桌面", "下载", "文档"];

export default function FastSearchPanel() {
  const { client, notify } = useApp();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("全部");
  const [dedupe, setDedupe] = useState(true);
  const [clusterVersions, setClusterVersions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<FastSearchHit[]>([]);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [parsedLabels, setParsedLabels] = useState<string[]>([]);

  const [status, setStatus] = useState<FastIndexStatus | null>(null);
  const [rootsOpen, setRootsOpen] = useState(false);
  const [roots, setRoots] = useState<SearchRootItem[]>([]);
  const [newRoot, setNewRoot] = useState("");

  const [expandedVersions, setExpandedVersions] = useState<Record<string, boolean>>({});
  const [diffModal, setDiffModal] = useState<FileDiffResponse | null>(null);

  const debounceRef = useRef<number | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const s = await client.fileIndexStatus();
      setStatus(s);
    } catch {
      /* ignore */
    }
  }, [client]);

  const loadRoots = useCallback(async () => {
    try {
      const res = await client.fileRoots();
      setRoots(res.roots ?? []);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [client, notify]);

  useEffect(() => {
    void loadStatus();
    void loadRoots();
  }, [loadRoots, loadStatus]);

  useEffect(() => {
    if (!status || status.phase === "done" || status.phase === "idle") return;
    const id = window.setTimeout(() => void loadStatus(), 1200);
    return () => window.clearTimeout(id);
  }, [loadStatus, status]);

  const runSearch = useCallback(
    async (qText: string, src: string, dd: boolean, cv: boolean) => {
      const clean = qText.trim();
      if (!clean && src === "全部") {
        setHits([]);
        setElapsedMs(null);
        setParsedLabels([]);
        return;
      }
      setLoading(true);
      try {
        const res = await client.searchFiles({
          q: clean,
          kind: "doc",
          limit: 30,
          source: src === "全部" ? "" : src,
          dedupe: dd,
          cluster_versions: cv,
        });
        setHits(res.hits ?? res.items ?? []);
        setElapsedMs(res.elapsed_ms ?? 0);
        setParsedLabels(res.parsed_labels ?? []);
      } catch (err) {
        notify("error", (err as Error).message);
      } finally {
        setLoading(false);
        void loadStatus();
      }
    },
    [client, loadStatus, notify],
  );

  useEffect(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void runSearch(query, source, dedupe, clusterVersions);
    }, 180);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [clusterVersions, dedupe, query, runSearch, source]);

  const handleAddRoot = async () => {
    const clean = newRoot.trim();
    if (!clean) return;
    try {
      const res = await client.addFileRoot(clean);
      setRoots(res.roots ?? []);
      setNewRoot("");
      notify("ok", res.message || "已添加搜索目录");
      await loadStatus();
      await runSearch(query, source, dedupe, clusterVersions);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const handleRemoveRoot = async (path: string) => {
    try {
      const res = await client.removeFileRoot(path);
      setRoots(res.roots ?? []);
      notify("ok", res.message || "已移除搜索目录");
      await loadStatus();
      await runSearch(query, source, dedupe, clusterVersions);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const handleRescan = async () => {
    try {
      const res = await client.rescanFileRoots();
      notify("ok", `已重扫：发现 ${res.discovered} 个文档（${res.elapsed_ms} ms）`);
      await loadStatus();
      await runSearch(query, source, dedupe, clusterVersions);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const handleAction = async (kind: "copy" | "open" | "locate", path: string) => {
    try {
      const res =
        kind === "copy"
          ? await client.copyFile(path)
          : kind === "open"
            ? await client.openFile(path)
            : await client.locateFile(path);
      notify("ok", res.message || "操作完成");
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const handleDiff = async (pathA: string, pathB: string) => {
    try {
      setDiffModal(await client.diffFiles(pathA, pathB));
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const phaseText = !status
    ? "索引状态加载中…"
    : status.phase === "phase1_scanning"
      ? "正在扫描文件名…"
      : status.phase === "phase2_extracting" || status.phase === "phase1_ready"
        ? `后台提正文中 (${status.content_done}/${status.total_files})`
        : `索引就绪 · ${status.total_files} 文件 / ${status.unique_hashes} 独立内容`;

  return (
    <div className="fs-root">
      <div className="fs-head">
        <div>
          <strong className="fs-title">极速搜文件</strong>
          <span className="fs-sub">
            办公文档白名单 · 中文 2-gram 正文穿透 · 拼音首字母 · 内容去重与版本折叠
          </span>
        </div>
        <div className="fs-head-actions">
          <span className="fs-status mono">{phaseText}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setRootsOpen((v) => !v)}
          >
            管理搜索目录 ({roots.length})
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void handleRescan()}>
            重新扫描
          </button>
        </div>
      </div>

      {rootsOpen && (
        <div className="fs-roots-panel">
          <div className="fs-roots-add">
            <input
              type="text"
              className="input"
              placeholder="输入文件夹路径，例如 D:\\WXWork 或 C:\\Users\\你的名字\\Documents"
              value={newRoot}
              onChange={(e) => setNewRoot(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleAddRoot();
              }}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleAddRoot()}
            >
              添加并扫描
            </button>
          </div>
          <div className="fs-roots-list">
            {roots.map((r) => (
              <div key={r.path} className="fs-root-item">
                <div className="fs-root-meta">
                  <span className="fs-pill">{r.source}</span>
                  <span className="mono fs-root-path">{r.path}</span>
                  {!r.exists && <span className="fs-missing">(目录不存在)</span>}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleRemoveRoot(r.path)}
                >
                  移除
                </button>
              </div>
            ))}
            {roots.length === 0 && <Empty>尚未添加任何搜索目录</Empty>}
          </div>
        </div>
      )}

      <div className="fs-search-row">
        <input
          type="search"
          className="input fs-search-input"
          placeholder="试试：bjd / 今天 企微 / 1980 / 报销 excel / 华东区"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runSearch(query, source, dedupe, clusterVersions);
          }}
        />
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void runSearch(query, source, dedupe, clusterVersions)}
        >
          秒搜
        </button>
      </div>

      <div className="fs-filter-bar">
        <div className="fs-chips">
          {SOURCE_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              className={`fs-chip ${source === item ? "is-active" : ""}`}
              onClick={() => setSource(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="fs-toggles">
          <label className="fs-toggle">
            <input
              type="checkbox"
              checked={dedupe}
              onChange={(e) => setDedupe(e.target.checked)}
            />
            <span>内容去重</span>
          </label>
          <label className="fs-toggle">
            <input
              type="checkbox"
              checked={clusterVersions}
              onChange={(e) => setClusterVersions(e.target.checked)}
            />
            <span>版本折叠</span>
          </label>
        </div>
      </div>

      <div className="fs-meta-bar">
        {elapsedMs !== null ? (
          <span>
            召回 {hits.length} 条 · 耗时 <span className="mono">{elapsedMs} ms</span>
          </span>
        ) : (
          <span>输入文件名、拼音首字母、正文关键词或时间筛选词（今天/上周/近7天）开始搜索</span>
        )}
        {parsedLabels.map((lb) => (
          <span key={lb} className="fs-parsed-tag">
            {lb}
          </span>
        ))}
      </div>

      {loading && hits.length === 0 ? (
        <Spinner />
      ) : hits.length === 0 && (query.trim() || source !== "全部") ? (
        <Empty>未命中匹配文档，可尝试切换来源或添加更多搜索目录</Empty>
      ) : (
        <div className="fs-results">
          {hits.map((hit) => {
            const verOpen = Boolean(expandedVersions[hit.path]);
            const sources = hit.duplicate_sources?.length ? hit.duplicate_sources : [hit.source];
            const dupCount = hit.duplicate_paths?.length ?? 1;
            return (
              <article key={hit.path} className="fs-card">
                <div className="fs-card-top">
                  <div className="fs-card-title-row">
                    {sources.map((src) => (
                      <span key={src} className="fs-pill fs-pill-solid">
                        {src}
                      </span>
                    ))}
                    {dupCount > 1 && (
                      <span className="fs-pill">已合并 {dupCount} 份副本</span>
                    )}
                    <strong className="fs-filename">{hit.name}</strong>
                  </div>
                  <span className="fs-via mono">
                    {hit.match_via} · {hit.mtime_str}
                  </span>
                </div>

                <div className="fs-path mono">{hit.path}</div>
                <div className="fs-snippet">{hit.snippet}</div>

                <div className="fs-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleAction("copy", hit.path)}
                  >
                    复制文件直发
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleAction("open", hit.path)}
                  >
                    直接打开
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleAction("locate", hit.path)}
                  >
                    定位文件夹
                  </button>
                  {hit.other_versions && hit.other_versions.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        setExpandedVersions((prev) => ({
                          ...prev,
                          [hit.path]: !prev[hit.path],
                        }))
                      }
                    >
                      {verOpen
                        ? "收起历史版本"
                        : `展开历史版本 (${hit.other_versions.length})`}
                    </button>
                  )}
                </div>

                {verOpen && hit.other_versions?.length > 0 && (
                  <div className="fs-versions">
                    {hit.other_versions.map((ver) => (
                      <div key={ver.path} className="fs-version-row">
                        <span className="fs-version-name">
                          [{ver.source}] {ver.name}{" "}
                          <span className="faint mono">({ver.mtime_str})</span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleDiff(ver.path, hit.path)}
                        >
                          对比差异
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {diffModal && (
        <Modal
          title={`版本差异对比：${diffModal.file_a} → ${diffModal.file_b}`}
          onClose={() => setDiffModal(null)}
        >
          <pre className="fs-diff-pre mono">{diffModal.diff}</pre>
        </Modal>
      )}
    </div>
  );
}
