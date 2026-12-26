import { useCallback, useEffect, useState } from "react";
import type {
  AgentsMdResponse,
  CodexImportResult,
  CodexStatus,
  PluginItem,
  PluginTestResult,
  SkillsCatalogResponse,
} from "../api/types";
import { Badge, Banner, Empty, Modal } from "../components/ui";
import { useApp } from "../context";

type PluginTab = "installed" | "marketplace";
type ManualKind = "skill" | "mcp_stdio" | "mcp_http";

const KIND_LABEL: Record<string, string> = {
  skill: "SKILL",
  mcp_stdio: "MCP stdio",
  mcp_http: "MCP HTTP",
};

export default function PluginsPage() {
  const { client, notify } = useApp();
  const [tab, setTab] = useState<PluginTab>("installed");
  const [installed, setInstalled] = useState<PluginItem[]>([]);
  const [marketplace, setMarketplace] = useState<PluginItem[]>([]);
  const [skillsInfo, setSkillsInfo] = useState<SkillsCatalogResponse | null>(null);
  const [agentsInfo, setAgentsInfo] = useState<AgentsMdResponse | null>(null);
  const [codexStatus, setCodexStatus] = useState<CodexStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, PluginTestResult>>({});
  const [ecoExpanded, setEcoExpanded] = useState(false);

  // Import modal (fixed read-only ~/.codex/config.toml)
  const [importOpen, setImportOpen] = useState(false);
  const [importScan, setImportScan] = useState<CodexImportResult | null>(null);
  const [selectedImportIds, setSelectedImportIds] = useState<Record<string, boolean>>({});
  const [importBusy, setImportBusy] = useState(false);

  // Manual add modal
  const [addOpen, setAddOpen] = useState(false);
  const [manualKind, setManualKind] = useState<ManualKind>("skill");
  const [manualId, setManualId] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualDesc, setManualDesc] = useState("");
  const [manualPerm, setManualPerm] = useState("L0");
  const [manualCmd, setManualCmd] = useState("");
  const [manualArgs, setManualArgs] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [manualHosts, setManualHosts] = useState("");
  const [manualSkillBody, setManualSkillBody] = useState(
    "---\nname: my-skill\ndescription: 示例技能\npermission: L0\n---\n\n# 技能说明\n",
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [inst, mkt, sk, ag, cdx] = await Promise.all([
        client.pluginsInstalled(),
        client.pluginsMarketplace(),
        client.pluginSkills(),
        client.pluginAgentsMd(),
        client.codexStatus(),
      ]);
      setInstalled(inst.items || []);
      setMarketplace(mkt.items || []);
      setSkillsInfo(sk);
      setAgentsInfo(ag);
      setCodexStatus(cdx);
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [client, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSyncCodexHome = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await client.codexSyncConfig({});
      notify("ok", `已同步 ${res.mcp_servers.length} 个 MCP 至 CODEX_HOME`);
      await loadAll();
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [client, loadAll, notify]);

  const handleInstallMarket = useCallback(
    async (item: PluginItem) => {
      try {
        await client.installPlugin({ manifest: { id: item.id } });
        notify("ok", `已安装 ${item.name}`);
        await loadAll();
        setTab("installed");
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, loadAll, notify],
  );

  const handleToggle = useCallback(
    async (item: PluginItem) => {
      try {
        const nextEnabled = !(item.enabled ?? true);
        await client.togglePlugin(item.id, nextEnabled);
        notify("ok", `${item.name} 已${nextEnabled ? "启用" : "停用"}`);
        await loadAll();
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, loadAll, notify],
  );

  const handleTest = useCallback(
    async (item: PluginItem) => {
      setTestingId(item.id);
      try {
        const res = await client.testPlugin(item.id);
        setTestResults((prev) => ({ ...prev, [item.id]: res }));
        if (res.ok) notify("ok", `${item.name} 连通正常（${res.latency_ms}ms）`);
        else notify("error", res.error || "连通测试失败");
        await loadAll();
      } catch (err) {
        notify("error", (err as Error).message);
      } finally {
        setTestingId(null);
      }
    },
    [client, loadAll, notify],
  );

  const handleUninstall = useCallback(
    async (item: PluginItem) => {
      if (!window.confirm(`确认卸载「${item.name}」（${item.id}）？仅清理插件目录。`)) return;
      try {
        await client.uninstallPlugin(item.id);
        notify("ok", `已卸载 ${item.name}`);
        await loadAll();
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, loadAll, notify],
  );

  const scanCodex = useCallback(async () => {
    setImportBusy(true);
    try {
      const res = await client.importCodexConfig({ dry_run: true });
      setImportScan(res);
      const defaults: Record<string, boolean> = {};
      for (const c of res.candidates || []) {
        defaults[c.id] = true;
      }
      setSelectedImportIds(defaults);
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setImportBusy(false);
    }
  }, [client, notify]);

  const confirmCodexImport = useCallback(async () => {
    const ids = Object.entries(selectedImportIds)
      .filter(([, checked]) => checked)
      .map(([id]) => id);
    if (ids.length === 0) {
      notify("info", "请先勾选要导入的条目");
      return;
    }
    setImportBusy(true);
    try {
      const res = await client.importCodexConfig({
        selected_ids: ids,
        dry_run: false,
      });
      notify("ok", `已导入 ${res.imported?.length ?? 0} 个插件（默认停用，请核验后启用）`);
      setImportOpen(false);
      await loadAll();
      setTab("installed");
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setImportBusy(false);
    }
  }, [client, loadAll, notify, selectedImportIds]);

  const handleManualSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const id = manualId.trim().toLowerCase();
      if (!id) {
        notify("error", "请填写合法的插件 ID");
        return;
      }
      const config: Record<string, unknown> =
        manualKind === "mcp_stdio"
          ? {
              command: manualCmd.trim(),
              args: manualArgs.trim() ? manualArgs.trim().split(/\s+/) : [],
              env: {},
            }
          : manualKind === "mcp_http"
            ? {
                url: manualUrl.trim(),
                allowed_hosts: manualHosts
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                allow_localhost: false,
              }
            : { entry: "SKILL.md" };

      try {
        await client.installPlugin({
          manifest: {
            id,
            name: manualName.trim() || id,
            version: "1.0.0",
            kind: manualKind,
            description: manualDesc.trim(),
            permission: manualPerm,
            permissions: [manualPerm],
            source: "manual",
            config,
          },
          skill_content: manualKind === "skill" ? manualSkillBody : undefined,
        });
        notify("ok", `已添加 ${manualName.trim() || id}`);
        setAddOpen(false);
        setManualId("");
        setManualName("");
        setManualDesc("");
        await loadAll();
        setTab("installed");
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [
      client,
      loadAll,
      manualArgs,
      manualCmd,
      manualDesc,
      manualHosts,
      manualId,
      manualKind,
      manualName,
      manualPerm,
      manualSkillBody,
      manualUrl,
      notify,
    ],
  );

  const budgetPct = skillsInfo
    ? Math.min(100, Math.round((skillsInfo.used_bytes / Math.max(1, skillsInfo.budget_bytes)) * 100))
    : 0;

  return (
    <div className="plugins-page">
      {codexStatus && (
        <Banner kind={codexStatus.available ? "info" : "warn"}>
          {codexStatus.available ? (
            <>
              <strong>Jarvis Agent 引擎（Powered by OpenAI Codex Open-Source Core）</strong>已就绪
              {codexStatus.version ? ` · ${codexStatus.version}` : ""} · 隔离目录：
              <code>{codexStatus.codex_home}</code>
            </>
          ) : (
            <>
              未检测到 Codex 开源核心二进制（<code>sandboxed: false</code>）。请运行{" "}
              <code>{codexStatus.install_hint || "node desktop/scripts/fetch-codex-bin.mjs"}</code>{" "}
              一键下载预编译核心（约 30MB，免本地编译）。
            </>
          )}
        </Banner>
      )}

      <div className="plugins-toolbar">
        <div className="plugins-tabs" role="tablist" aria-label="插件视图">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "installed"}
            className={`plugins-tab ${tab === "installed" ? "is-active" : ""}`}
            onClick={() => setTab("installed")}
          >
            已安装 ({installed.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "marketplace"}
            className={`plugins-tab ${tab === "marketplace" ? "is-active" : ""}`}
            onClick={() => setTab("marketplace")}
          >
            插件市场 ({marketplace.length})
          </button>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={syncing}
            onClick={() => void handleSyncCodexHome()}
          >
            {syncing ? "同步中…" : "同步至 CODEX_HOME"}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setImportOpen(true);
              void scanCodex();
            }}
          >
            从 ~/.codex/config.toml 只读导入 MCP
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddOpen(true)}>
            手动添加 MCP / SKILL.md
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadAll()}>
            {loading ? "加载中…" : "刷新"}
          </button>
        </div>
      </div>

      {tab === "installed" && (
        <section className="plugins-grid">
          {installed.length === 0 ? (
            <Empty>
              尚未安装插件。前往「插件市场」一键安装内置 Skill / MCP 模板，或点击「从 ~/.codex/config.toml 只读导入 MCP」迁移现有服务器。
            </Empty>
          ) : (
            installed.map((item) => {
              const testRes = testResults[item.id];
              const enabled = item.enabled ?? false;
              const headersObj =
                item.config && typeof item.config.headers === "object" && item.config.headers
                  ? (item.config.headers as Record<string, string>)
                  : null;
              return (
                <article key={item.id} className={`plugin-card ${enabled ? "" : "is-disabled"}`}>
                  <div className="plugin-card-head">
                    <div>
                      <div className="plugin-card-title">{item.name}</div>
                      <div className="plugin-card-id">
                        {item.id} · v{item.version}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <Badge kind="neutral">{KIND_LABEL[item.kind] ?? item.kind}</Badge>
                      <Badge kind={item.permission === "L0" ? "ok" : item.permission === "L1" ? "neutral" : "warn"}>
                        {item.permission}
                      </Badge>
                    </div>
                  </div>
                  <p className="plugin-card-desc">{item.description || "无简介"}</p>
                  {headersObj && Object.keys(headersObj).length > 0 && (
                    <div className="help" style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                      Headers:{" "}
                      {Object.entries(headersObj)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(", ")}
                    </div>
                  )}
                  {testRes && (
                    <div className={`plugin-test-note ${testRes.ok ? "is-ok" : "is-err"}`}>
                      {testRes.ok
                        ? `连通正常 · ${testRes.latency_ms}ms · ${testRes.tools?.length ?? 0} 个工具`
                        : `测试失败：${testRes.error || "未知错误"}`}
                    </div>
                  )}
                  <div className="plugin-card-foot">
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-sm" onClick={() => void handleToggle(item)}>
                        {enabled ? "已启用" : "已停用"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={testingId === item.id}
                        onClick={() => void handleTest(item)}
                      >
                        {testingId === item.id ? "测试中…" : "连通测试"}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void handleUninstall(item)}
                    >
                      卸载
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {tab === "marketplace" && (
        <section className="plugins-grid">
          {marketplace.map((item) => (
            <article key={item.id} className="plugin-card">
              <div className="plugin-card-head">
                <div>
                  <div className="plugin-card-title">{item.name}</div>
                  <div className="plugin-card-id">
                    {item.id} · v{item.version} · {item.author}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Badge kind="neutral">{KIND_LABEL[item.kind] ?? item.kind}</Badge>
                  <Badge kind={item.permission === "L0" ? "ok" : item.permission === "L1" ? "neutral" : "warn"}>
                    {item.permission}
                  </Badge>
                </div>
              </div>
              <p className="plugin-card-desc">{item.description}</p>
              <div className="plugin-card-foot">
                <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                  {(item.permissions || []).slice(0, 3).map((p) => (
                    <span key={p} className="plugin-perm-chip">
                      {p}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className={item.installed ? "btn btn-sm" : "btn btn-primary btn-sm"}
                  onClick={() => void handleInstallMarket(item)}
                >
                  {item.installed ? "重新安装" : "安装"}
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="plugin-eco-panel">
        <button
          type="button"
          className="plugin-eco-toggle"
          onClick={() => setEcoExpanded((v) => !v)}
        >
          <span>
            生态兼容性概览 · AGENTS.md ({agentsInfo?.sources.length ?? 0}) · Skills (
            {skillsInfo?.total_skills ?? 0})
          </span>
          <span>{ecoExpanded ? "收起" : "展开"}</span>
        </button>

        {ecoExpanded && (
          <div className="plugin-eco-body">
            <div className="plugin-eco-block">
              <h4>级联 AGENTS.md 命中链</h4>
              {agentsInfo && agentsInfo.sources.length > 0 ? (
                <ul>
                  {agentsInfo.sources.map((s) => (
                    <li key={s.path}>
                      <code>{s.path}</code>（{s.chars} 字符）
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="help">未检测到 AGENTS.md，可在 ~/.jarvis/AGENTS.md 或工作区根目录创建。</p>
              )}
            </div>

            <div className="plugin-eco-block">
              <h4>
                渐进式 Skills 目录（元数据预算 {skillsInfo?.used_bytes ?? 0} /{" "}
                {skillsInfo?.budget_bytes ?? 8192} B · {budgetPct}%）
              </h4>
              <div className="plugin-budget-track">
                <div className="plugin-budget-fill" style={{ width: `${budgetPct}%` }} />
              </div>
              {skillsInfo && skillsInfo.skills.length > 0 ? (
                <ul>
                  {skillsInfo.skills.map((sk) => (
                    <li key={`${sk.source}-${sk.slug}`}>
                      <strong>${sk.slug}</strong> · {sk.source} · {sk.permission} — {sk.description || "无简介"}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="help">暂无已发现 Skill。</p>
              )}
            </div>
          </div>
        )}
      </section>

      {importOpen && (
        <Modal title="从 ~/.codex/config.toml 只读导入 MCP" onClose={() => setImportOpen(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Banner kind="info">
              固定只读解析 <code>~/.codex/config.toml</code> 的 <code>[mcp_servers.*]</code>
              ，绝不会修改原文件；导入条目默认停用（<code>enabled=false</code>），敏感 Header 令牌已脱敏为{" "}
              <code>***</code>。
            </Banner>

            {importScan?.error && <Banner kind="error">{importScan.error}</Banner>}
            {importScan && !importScan.found && (
              <p className="help">{importScan.message || "未找到 ~/.codex/config.toml"}</p>
            )}
            {importScan?.found && importScan.candidates.length === 0 && !importScan.error && (
              <p className="help">{importScan.message || "未发现可导入的 MCP 条目"}</p>
            )}

            {importScan && importScan.candidates.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 280, overflowY: "auto" }}>
                {importScan.candidates.map((cand) => (
                  <label key={cand.id} className="plugin-import-row">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedImportIds[cand.id])}
                      onChange={(e) =>
                        setSelectedImportIds((prev) => ({
                          ...prev,
                          [cand.id]: e.target.checked,
                        }))
                      }
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>
                        {cand.name} <span className="help">({KIND_LABEL[cand.kind] ?? cand.kind})</span>
                      </div>
                      <div className="help">{cand.description}</div>
                      {(cand.warnings || []).map((w, idx) => (
                        <div key={idx} className="plugin-import-warn">
                          {w}
                        </div>
                      ))}
                    </div>
                  </label>
                ))}
              </div>
            )}

            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImportOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={importBusy || !(importScan?.candidates?.length)}
                onClick={() => void confirmCodexImport()}
              >
                导入所选条目（默认停用）
              </button>
            </div>
          </div>
        </Modal>
      )}

      {addOpen && (
        <Modal title="手动添加 MCP / SKILL.md" onClose={() => setAddOpen(false)}>
          <form onSubmit={handleManualSubmit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ gap: 6 }}>
              {(["skill", "mcp_stdio", "mcp_http"] as ManualKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`btn btn-sm ${manualKind === k ? "btn-primary" : ""}`}
                  onClick={() => {
                    setManualKind(k);
                    setManualPerm(k === "skill" ? "L0" : "L2");
                  }}
                >
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>

            <div className="row" style={{ gap: 8 }}>
              <div className="field" style={{ flex: 1 }}>
                <label>插件 ID（小写字母/数字/-/_）</label>
                <input
                  value={manualId}
                  onChange={(e) => setManualId(e.target.value)}
                  placeholder="my-plugin"
                  required
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>显示名称</label>
                <input
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="我的插件"
                />
              </div>
            </div>

            <div className="field">
              <label>简介</label>
              <input
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="一句话描述用途"
              />
            </div>

            {manualKind === "skill" && (
              <div className="field">
                <label>SKILL.md 内容</label>
                <textarea
                  rows={6}
                  value={manualSkillBody}
                  onChange={(e) => setManualSkillBody(e.target.value)}
                  style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
                />
              </div>
            )}

            {manualKind === "mcp_stdio" && (
              <>
                <div className="field">
                  <label>启动命令（强制无 shell 执行）</label>
                  <input
                    value={manualCmd}
                    onChange={(e) => setManualCmd(e.target.value)}
                    placeholder="npx"
                    required
                  />
                </div>
                <div className="field">
                  <label>参数（空格分隔）</label>
                  <input
                    value={manualArgs}
                    onChange={(e) => setManualArgs(e.target.value)}
                    placeholder="-y @modelcontextprotocol/server-filesystem ."
                  />
                </div>
              </>
            )}

            {manualKind === "mcp_http" && (
              <>
                <div className="field">
                  <label>Streamable HTTP URL</label>
                  <input
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    placeholder="https://example.com/mcp"
                    required
                  />
                </div>
                <div className="field">
                  <label>allowed_hosts 白名单（逗号分隔）</label>
                  <input
                    value={manualHosts}
                    onChange={(e) => setManualHosts(e.target.value)}
                    placeholder="example.com"
                  />
                </div>
              </>
            )}

            <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddOpen(false)}>
                取消
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                保存并安装
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
