import { useCallback, useEffect, useMemo, useState } from "react";
import type { EmbeddedJmeImportReport, MemoryItem, MemoryStatus } from "../api/types";
import { useApp } from "../context";
import { formatNumber, shortTime, useAsync, usePolling } from "../hooks";
import { Badge, Banner, Card, Empty, Field, Modal, MonochromeSelect, Spinner } from "../components/ui";

const MEMORY_TYPES = ["PROFILE", "SEMANTIC", "EPISODIC", "PROJECT", "WORKING", "REFLECTION"];
const MEMORY_TYPE_LABELS: Record<string, string> = {
  PROFILE: "个人信息",
  SEMANTIC: "知识",
  EPISODIC: "经历",
  PROJECT: "项目",
  WORKING: "工作",
  REFLECTION: "反思",
};
const memoryTypeLabel = (type: string) => MEMORY_TYPE_LABELS[type] ?? type;
const PAGE_SIZE = 20;

export default function MemoryPage() {
  const { client, notify } = useApp();

  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [typeFilter, setTypeFilter] = useState("");

  const status = useAsync(() => client.jmeStatus(), [], {});
  const list = useAsync(
    () =>
      client.jmeList({
        q: committedQuery || undefined,
        limit: PAGE_SIZE,
        offset,
        memory_type: typeFilter || undefined,
      }),
    [committedQuery, offset, typeFilter],
    {},
  );

  const [selected, setSelected] = useState<MemoryItem | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editImportance, setEditImportance] = useState(5);
  const [saving, setSaving] = useState(false);

  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newType, setNewType] = useState("SEMANTIC");
  const [newContent, setNewContent] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [newImportance, setNewImportance] = useState(5);

  const [showImport, setShowImport] = useState(false);
  const [importPath, setImportPath] = useState("./jme/data/jme.db");
  const [importPreview, setImportPreview] = useState<EmbeddedJmeImportReport | null>(null);
  const [importing, setImporting] = useState(false);

  const [showExternal, setShowExternal] = useState(false);
  const [extUrl, setExtUrl] = useState("");
  const [extToken, setExtToken] = useState("");
  const [extStatus, setExtStatus] = useState<MemoryStatus | null>(null);
  const [extLoading, setExtLoading] = useState(false);

  const items = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const connected = status.data?.connected ?? false;

  useEffect(() => {
    if (!selected) return;
    setEditContent(selected.content);
    setEditSummary(selected.summary ?? "");
    setEditImportance(selected.importance);
  }, [selected]);

  usePolling(() => {
    status.reload();
  }, 20000);

  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const refresh = useCallback(() => {
    list.reload();
    status.reload();
  }, [list, status]);

  const saveEdit = useCallback(async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await client.jmeUpdate(selected.id, {
        content: editContent,
        summary: editSummary,
        importance: editImportance,
      });
      setSelected(updated.data);
      notify("ok", "记忆已更新");
      refresh();
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setSaving(false);
    }
  }, [client, editContent, editImportance, editSummary, notify, refresh, selected]);

  const createMemory = useCallback(async () => {
    if (!newContent.trim()) {
      notify("error", "内容不能为空");
      return;
    }
    setSaving(true);
    try {
      await client.jmeCreate({
        memory_type: newType,
        content: newContent.trim(),
        summary: newSummary.trim() || undefined,
        importance: newImportance,
      });
      notify("ok", "记忆已创建");
      setCreating(false);
      setNewContent("");
      setNewSummary("");
      refresh();
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setSaving(false);
    }
  }, [client, newContent, newImportance, newSummary, newType, notify, refresh]);

  const deleteMemory = useCallback(async () => {
    if (!selected) return;
    setDeleting(true);
    try {
      await client.jmeDelete(selected.id, { reason: "desktop_console" });
      notify("ok", "记忆已标记遗忘");
      setConfirmDelete(false);
      setSelected(null);
      refresh();
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setDeleting(false);
    }
  }, [client, notify, refresh, selected]);

  const previewLegacyImport = useCallback(async () => {
    if (!importPath.trim()) {
      notify("error", "请填写旧 jme.db 文件路径");
      return;
    }
    setImporting(true);
    try {
      const report = await client.jmeImport({ source_path: importPath.trim(), dry_run: true });
      setImportPreview(report);
    } catch (error) {
      setImportPreview(null);
      notify("error", (error as Error).message);
    } finally {
      setImporting(false);
    }
  }, [client, importPath, notify]);

  const runLegacyImport = useCallback(async () => {
    if (!importPath.trim()) {
      notify("error", "请填写旧 jme.db 文件路径");
      return;
    }
    setImporting(true);
    try {
      const report = await client.jmeImport({ source_path: importPath.trim(), dry_run: false });
      notify(
        "ok",
        `导入完成：新增 ${report.inserted} 条，更新 ${report.updated} 条，未变 ${report.unchanged} 条`,
      );
      setShowImport(false);
      setImportPreview(null);
      refresh();
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setImporting(false);
    }
  }, [client, importPath, notify, refresh]);

  const loadExternalSettings = useCallback(async () => {
    setExtLoading(true);
    try {
      const settings = await client.settings();
      setExtUrl(settings.jme_base_url);
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setExtLoading(false);
    }
  }, [client, notify]);

  const toggleExternal = useCallback(() => {
    setShowExternal((prev) => {
      const next = !prev;
      if (next && !extUrl) {
        void loadExternalSettings();
      }
      return next;
    });
  }, [extUrl, loadExternalSettings]);

  const testExternal = useCallback(async () => {
    setExtLoading(true);
    try {
      const res = await client.memoryStatus();
      setExtStatus(res);
    } catch (error) {
      notify("error", (error as Error).message);
    } finally {
      setExtLoading(false);
    }
  }, [client, notify]);

  const saveExternal = useCallback(async () => {
    try {
      await client.updateSettings({
        jme_base_url: extUrl.trim(),
        ...(extToken.trim() ? { jme_token: extToken.trim() } : {}),
      });
      notify("ok", "外部 JME 代理配置已保存");
      setExtToken("");
      void testExternal();
    } catch (error) {
      notify("error", (error as Error).message);
    }
  }, [client, extToken, extUrl, notify, testExternal]);

  const statusBadge = useMemo(() => {
    if (status.loading && !status.data) return <Spinner />;
    if (!status.data) return <Badge kind="neutral">未知</Badge>;
    return status.data.connected ? (
      <Badge kind="ok" dot>
        内置 JME 已就绪
      </Badge>
    ) : (
      <Badge kind="warn" dot>
        内置 JME 未就绪
      </Badge>
    );
  }, [status.data, status.loading]);

  return (
    <div className="stack">
      <Card
        title="桌面内置 JME"
        hint="默认使用本地 embedded.db，无需外部服务"
        actions={
          <>
            {statusBadge}
            <button
              className="btn btn-sm"
              onClick={async () => {
                try {
                  const rec = await client.runSchedule("daily_jme_backup");
                  notify(rec.status === "completed" ? "ok" : "error", rec.summary);
                } catch (err) {
                  notify("error", (err as Error).message);
                }
              }}
            >
              一键热备
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setImportPreview(null);
                setShowImport(true);
              }}
            >
              从旧 jme.db 只读导入
            </button>
            <button className="btn btn-sm" onClick={refresh}>
              刷新
            </button>
          </>
        }
      >
        <div className="grid grid-3">
          <div>
            <div className="stat-label">记忆总量（活跃）</div>
            <div className="mono">
              {formatNumber(status.data?.memory_count ?? 0)}（{formatNumber(status.data?.active_count ?? 0)}）
            </div>
          </div>
          <div>
            <div className="stat-label">存储引擎</div>
            <div className="mono">
              embedded v{status.data?.schema_version ?? "—"} · FTS: {status.data?.fts ?? "—"}
            </div>
          </div>
          <div>
            <div className="stat-label">数据库路径</div>
            <div className="mono" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
              {status.data?.db_path ?? "—"}
            </div>
          </div>
        </div>
        {status.error && <Banner kind="error">{status.error}</Banner>}
      </Card>

      <div className="split">
        <Card
          title="检索记忆"
          hint={`共 ${formatNumber(total)} 条`}
          actions={
            <button className="btn btn-sm btn-primary" onClick={() => setCreating(true)}>
              新增
            </button>
          }
        >
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              setOffset(0);
              setCommittedQuery(query.trim());
            }}
          >
            <input
              type="text"
              placeholder="搜索内容，回车检索"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <MonochromeSelect
              value={typeFilter}
              options={[
                { value: "", label: "全部类型" },
                ...MEMORY_TYPES.map((type) => ({ value: type, label: memoryTypeLabel(type) })),
              ]}
              onChange={(val) => {
                setOffset(0);
                setTypeFilter(val);
              }}
              ariaLabel="按记忆类型筛选"
            />
          </form>

          {list.loading && !list.data ? (
            <Spinner />
          ) : list.error ? (
            <Banner kind="error">{list.error}</Banner>
          ) : items.length === 0 ? (
            <Empty>{connected ? "没有匹配的记忆，点击右上角「新增」或导入旧库" : "内置 JME 暂不可用"}</Empty>
          ) : (
            <div className="stack" style={{ gap: 4 }}>
              {items.map((item) => (
                <div
                  key={item.id}
                  className="list-item"
                  aria-selected={selected?.id === item.id}
                  onClick={() => setSelected(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") setSelected(item);
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.summary || item.content.slice(0, 80)}
                    </div>
                    <div className="faint" style={{ fontSize: 10.5 }}>
                      {memoryTypeLabel(item.memory_type)} · {shortTime(item.updated_at)} · 重要度 {item.importance}
                    </div>
                  </div>
                  <Badge kind={item.status === "ACTIVE" ? "ok" : "neutral"}>{item.status}</Badge>
                </div>
              ))}
            </div>
          )}

          <div className="row" style={{ marginTop: 10, justifyContent: "space-between" }}>
            <button
              className="btn btn-sm"
              disabled={page <= 1}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              上一页
            </button>
            <span className="faint" style={{ fontSize: 11 }}>
              第 {page} / {pageCount} 页
            </span>
            <button
              className="btn btn-sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              下一页
            </button>
          </div>
        </Card>

        <Card
          title={selected ? "记忆详情" : "选择一条记忆"}
          hint={selected ? selected.id : "左侧列表中选择"}
          actions={
            selected ? (
              <>
                <button className="btn btn-sm" onClick={() => setConfirmDelete(true)}>
                  删除
                </button>
                <button className="btn btn-sm btn-primary" disabled={saving} onClick={saveEdit}>
                  {saving ? "保存中…" : "保存修改"}
                </button>
              </>
            ) : undefined
          }
        >
          {!selected ? (
            <Empty>从左侧选择一条记忆查看详情与编辑</Empty>
          ) : (
            <div className="stack">
              <div className="row" style={{ gap: 6 }}>
                <Badge kind="accent">{memoryTypeLabel(selected.memory_type)}</Badge>
                <Badge kind={selected.status === "ACTIVE" ? "ok" : "neutral"}>{selected.status}</Badge>
                <span className="faint" style={{ fontSize: 11 }}>
                  更新 {shortTime(selected.updated_at)} · 置信度 {selected.confidence}
                </span>
              </div>
              <Field label="内容" htmlFor="mem-content">
                <textarea
                  id="mem-content"
                  rows={8}
                  value={editContent}
                  onChange={(event) => setEditContent(event.target.value)}
                />
              </Field>
              <div className="grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
                <Field label="摘要" htmlFor="mem-summary">
                  <input
                    id="mem-summary"
                    type="text"
                    value={editSummary}
                    onChange={(event) => setEditSummary(event.target.value)}
                  />
                </Field>
                <Field label="重要度 (0-10)" htmlFor="mem-importance">
                  <input
                    id="mem-importance"
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={editImportance}
                    onChange={(event) => setEditImportance(Number(event.target.value))}
                  />
                </Field>
              </div>
              <span className="help">
                直接写入桌面内置 JME（embedded.db），并同步生成供手机端拉取的增量序号。
              </span>
            </div>
          )}
        </Card>
      </div>

      <Card
        title="高级：外部 JME 代理（可选）"
        hint="仅在需要连接远端 Linux JME 时展开；默认关闭，不会主动访问外部端口"
        actions={
          <button className="btn btn-sm" onClick={toggleExternal}>
            {showExternal ? "收起" : "展开"}
          </button>
        }
      >
        {showExternal && (
          <div className="stack">
            <div className="grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
              <Field label="外部 JME 基地址" htmlFor="ext-jme-url" hint="例如 http://192.168.1.10:8777">
                <input
                  id="ext-jme-url"
                  type="url"
                  value={extUrl}
                  onChange={(event) => setExtUrl(event.target.value)}
                />
              </Field>
              <Field label="外部 JME 访问令牌（留空不改）" htmlFor="ext-jme-token">
                <input
                  id="ext-jme-token"
                  type="password"
                  value={extToken}
                  onChange={(event) => setExtToken(event.target.value)}
                  placeholder="粘贴 JME_API_TOKEN"
                />
              </Field>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-sm" disabled={extLoading} onClick={testExternal}>
                {extLoading ? "探测中…" : "测试外部连接"}
              </button>
              <button className="btn btn-sm btn-primary" disabled={extLoading} onClick={saveExternal}>
                保存外部配置
              </button>
            </div>
            {extStatus && (
              <Banner kind={extStatus.connected ? "info" : "warn"}>
                {extStatus.connected
                  ? `外部 JME 已连接（${extStatus.target_url}，记忆 ${extStatus.stats?.total_memories ?? 0} 条）`
                  : `外部 JME 不可达（${extStatus.target_url}）：${extStatus.reason ?? "连接失败"}`}
              </Banner>
            )}
          </div>
        )}
      </Card>

      {confirmDelete && selected && (
        <Modal
          title="确认删除记忆"
          onClose={() => {
            if (!deleting) setConfirmDelete(false);
          }}
          footer={
            <>
              <button
                className="btn"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
              >
                取消
              </button>
              <button
                className="btn btn-danger"
                disabled={deleting}
                onClick={deleteMemory}
              >
                {deleting ? "删除中…" : "确认删除"}
              </button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 13 }}>
            确定要软删除（遗忘）这条记忆吗？
          </p>
          <div
            className="faint"
            style={{
              marginTop: 8,
              fontSize: 12,
              wordBreak: "break-word",
            }}
          >
            {selected.summary || selected.content.slice(0, 120)}
          </div>
        </Modal>
      )}

      {creating && (
        <Modal
          title="新增记忆"
          onClose={() => setCreating(false)}
          footer={
            <>
              <button className="btn" onClick={() => setCreating(false)}>
                取消
              </button>
              <button className="btn btn-primary" disabled={saving} onClick={createMemory}>
                {saving ? "提交中…" : "创建"}
              </button>
            </>
          }
        >
          <Field label="类型" htmlFor="new-type">
            <MonochromeSelect
              value={newType}
              options={MEMORY_TYPES.map((type) => ({ value: type, label: memoryTypeLabel(type) }))}
              onChange={setNewType}
              ariaLabel="选择记忆类型"
            />
          </Field>
          <Field label="内容" htmlFor="new-content">
            <textarea
              id="new-content"
              rows={6}
              value={newContent}
              onChange={(event) => setNewContent(event.target.value)}
              placeholder="要长期记住的事实…"
            />
          </Field>
          <div className="grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
            <Field label="摘要（可选）" htmlFor="new-summary">
              <input
                id="new-summary"
                type="text"
                value={newSummary}
                onChange={(event) => setNewSummary(event.target.value)}
              />
            </Field>
            <Field label="重要度" htmlFor="new-importance">
              <input
                id="new-importance"
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={newImportance}
                onChange={(event) => setNewImportance(Number(event.target.value))}
              />
            </Field>
          </div>
        </Modal>
      )}

      {showImport && (
        <Modal
          title="从旧 jme.db 只读导入"
          onClose={() => setShowImport(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowImport(false)}>
                取消
              </button>
              <button className="btn" disabled={importing} onClick={previewLegacyImport}>
                {importing ? "扫描中…" : "只读预览"}
              </button>
              <button
                className="btn btn-primary"
                disabled={importing || !importPreview}
                onClick={runLegacyImport}
              >
                {importing ? "导入中…" : "确认导入"}
              </button>
            </>
          }
        >
          <Field
            label="旧 jme.db 文件路径"
            htmlFor="import-path"
            hint="只读打开源库（mode=ro），绝不修改原文件；导入为幂等操作"
          >
            <input
              id="import-path"
              type="text"
              value={importPath}
              onChange={(event) => {
                setImportPath(event.target.value);
                setImportPreview(null);
              }}
              placeholder="/path/to/jme.db"
            />
          </Field>
          {importPreview && (
            <Banner kind="info">
              扫描 {importPreview.scanned} 条：预计新增 {importPreview.inserted} 条、更新{" "}
              {importPreview.updated} 条、未变 {importPreview.unchanged} 条、跳过 {importPreview.skipped} 条。
            </Banner>
          )}
        </Modal>
      )}
    </div>
  );
}
