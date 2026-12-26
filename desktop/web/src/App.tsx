import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiClient, getToken, setToken } from "./api/client";
import type { CloudStatus, Health, PermissionsStatus } from "./api/types";
import CloudAuthModal from "./components/CloudAuthModal";
import PairingPanel from "./components/PairingPanel";
import PermissionsGuideModal from "./components/PermissionsGuideModal";
import { Badge, Modal } from "./components/ui";
import { AppContext, type ToastKind } from "./context";
import { formatCny } from "./hooks";
import ChatPage from "./pages/ChatPage";
import CostPage from "./pages/CostPage";
import MemoryPage from "./pages/MemoryPage";
import PluginsPage from "./pages/PluginsPage";
import SettingsPage, { type SettingsTab, type ThemePreference } from "./pages/SettingsPage";
import WorkbenchPage from "./pages/WorkbenchPage";

type PageKey = "chat" | "workbench" | "plugins" | "memory" | "cost" | "settings";

const THEME_KEY = "jarvis.desktop.theme";

const PLATFORM_LABEL: Record<string, string> = {
  win32: "Windows",
  darwin: "macOS",
  linux: "Linux",
};

const PAGES: { key: PageKey; label: string; icon: string; title: string; subtitle: string }[] = [
  {
    key: "chat",
    label: "对话",
    icon: "●",
    title: "Jarvis 对话",
    subtitle: "桌面 JAI 智能中枢 · 记忆 / 联网 / 可视化卡片",
  },
  {
    key: "workbench",
    label: "工作台",
    icon: "⌘",
    title: "工作台",
    subtitle: "统一项目指挥中心 · 多 Agent 实时派发与 Git 变更摘要",
  },
  {
    key: "plugins",
    label: "插件",
    icon: "⊞",
    title: "插件市场",
    subtitle: "开放 Agent 生态 · Skills / MCP / Hooks / Subagents",
  },
  {
    key: "memory",
    label: "记忆",
    icon: "◈",
    title: "JME 记忆",
    subtitle: "内置检索、编辑、旧库导入与热备",
  },
  {
    key: "cost",
    label: "成本",
    icon: "◎",
    title: "成本",
    subtitle: "CC Switch 用量看板与预算概览",
  },
  {
    key: "settings",
    label: "设置",
    icon: "⚙",
    title: "设置",
    subtitle: "设备配对 · 智能中枢 JAI · 模型管理 · 定时任务 · 系统与局域网",
  },
];

interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

function getSystemTheme(): "dark" | "light" {
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

export default function App() {
  const [tokenReady, setTokenReady] = useState<boolean>(() => Boolean(getToken()));
  const [tokenInput, setTokenInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [page, setPage] = useState<PageKey>("chat");
  const [health, setHealth] = useState<Health | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [permissionsInitial, setPermissionsInitial] = useState<PermissionsStatus | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus | null>(null);
  const [cloudAuthOpen, setCloudAuthOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>(undefined);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
      /* ignore */
    }
    return "dark";
  });
  const [systemTheme, setSystemTheme] = useState<"dark" | "light">(getSystemTheme);
  const toastSeq = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    if (!mq) return;
    const onChange = () => setSystemTheme(mq.matches ? "light" : "dark");
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const resolvedTheme: "dark" | "light" = themePref === "system" ? systemTheme : themePref;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  const handleChangeTheme = useCallback((pref: ThemePreference) => {
    setThemePref(pref);
    try {
      window.localStorage.setItem(THEME_KEY, pref);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onFocusChat = () => setPage("chat");
    window.addEventListener("jarvis:focus-chat", onFocusChat);
    return () => window.removeEventListener("jarvis:focus-chat", onFocusChat);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key === "\\") {
        event.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }
      const idx = Number(event.key) - 1;
      if (idx >= 0 && idx < PAGES.length && !event.shiftKey) {
        event.preventDefault();
        setPage(PAGES[idx].key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const notify = useCallback((kind: ToastKind, message: string) => {
    const id = ++toastSeq.current;
    setToasts((current) => [...current, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, kind === "error" ? 6500 : 3200);
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setTokenReady(false);
    setHealth(null);
  }, []);

  const client = useMemo(
    () =>
      new ApiClient(() => {
        setAuthError("令牌无效或已失效，请重新输入");
        setToken(null);
        setTokenReady(false);
      }),
    [],
  );

  const refreshHealth = useCallback(() => {
    if (!getToken()) return;
    client
      .health()
      .then((value) => setHealth(value))
      .catch(() => setHealth(null));
  }, [client]);

  const refreshCloudStatus = useCallback(() => {
    if (!getToken()) return;
    client
      .cloudStatus()
      .then((value) => setCloudStatus(value))
      .catch(() => {});
  }, [client]);

  useEffect(() => {
    if (!tokenReady) return;
    refreshHealth();
    refreshCloudStatus();
    const timer = window.setInterval(refreshHealth, 15000);
    return () => window.clearInterval(timer);
  }, [tokenReady, refreshHealth, refreshCloudStatus]);

  useEffect(() => {
    const onCloudUpdated = () => refreshCloudStatus();
    window.addEventListener("jarvis:cloud-updated", onCloudUpdated);
    return () => window.removeEventListener("jarvis:cloud-updated", onCloudUpdated);
  }, [refreshCloudStatus]);

  const openSettingsTab = useCallback((tabKey: SettingsTab) => {
    setSettingsInitialTab(tabKey);
    setPage("settings");
  }, []);

  useEffect(() => {
    if (!tokenReady) return;
    let cancelled = false;
    client
      .permissionsStatus()
      .then((res) => {
        if (!cancelled && res.should_show_guide) {
          setPermissionsInitial(res);
          setPermissionsOpen(true);
        }
      })
      .catch(() => {
        /* ignore permission check failures on startup */
      });
    return () => {
      cancelled = true;
    };
  }, [client, tokenReady]);

  const submitToken = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const trimmed = tokenInput.trim();
      if (!trimmed) {
        setAuthError("请粘贴守护进程令牌");
        return;
      }
      setToken(trimmed);
      setAuthError(null);
      setTokenReady(true);
      setTokenInput("");
    },
    [tokenInput],
  );

  const contextValue = useMemo(
    () => ({ client, health, refreshHealth, notify, signOut }),
    [client, health, refreshHealth, notify, signOut],
  );

  if (!tokenReady) {
    return (
      <div className="gate">
        <form className="gate-card" onSubmit={submitToken}>
          <div className="row" style={{ gap: 10 }}>
            <div className="brand-mark">J</div>
            <div>
              <h1>Jarvis Desktop</h1>
              <p>本机指挥中心 · 仅监听回环地址</p>
            </div>
          </div>
          <p>
            通过 Jarvis Desktop 桌面客户端打开时将自动免密连接本机服务，无需手动输入令牌。
            仅在浏览器缓存被异常清空或直接通过外部浏览器访问时，才需要在此手动输入本地访问令牌。
          </p>
          <div className="field">
            <label htmlFor="token-input">访问令牌</label>
            <input
              id="token-input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴令牌后回车"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
            />
          </div>
          {authError && <div className="banner banner-error">{authError}</div>}
          <button className="btn btn-primary" type="submit">
            进入指挥中心
          </button>
          <p className="help">
            建议直接通过桌面端启动或使用启动脚本自动免密进入；手动输入后令牌仅保存在本机浏览器存储中。
          </p>
        </form>
      </div>
    );
  }

  const active = PAGES.find((item) => item.key === page) ?? PAGES[0];
  const pairedCount = health?.paired_devices ?? 0;
  const todayCny = health?.today_cost_cny ?? 0;

  return (
    <AppContext.Provider value={contextValue}>
      <div
        className={`shell ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}
        style={sidebarCollapsed ? { gridTemplateColumns: "1fr" } : undefined}
      >
        {!sidebarCollapsed && (
          <aside className="sidebar" aria-label="主侧边栏">
            <div className="brand">
              <div className="brand-mark">J</div>
              <div className="brand-text">
                <strong>Jarvis Desktop</strong>
                <span>v3.2.2 · {PLATFORM_LABEL[health?.platform ?? ""] ?? "桌面端"}</span>
              </div>
              <button
                type="button"
                className="sidebar-toggle-btn"
                aria-label="收起侧边栏"
                title="收起侧边栏 (⌘\)"
                onClick={() => setSidebarCollapsed(true)}
              >
                ‹
              </button>
            </div>

            <nav className="nav-list" aria-label="主导航">
              {PAGES.map((item, idx) => (
                <button
                  key={item.key}
                  className="nav-item"
                  aria-current={item.key === page ? "page" : undefined}
                  title={`${item.label} (⌘${idx + 1})`}
                  onClick={() => setPage(item.key)}
                >
                  <span className="nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="sidebar-footer">
              <div style={{ marginBottom: 10 }}>
                {cloudStatus?.logged_in ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{
                      width: "100%",
                      justifyContent: "space-between",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--surface-2, rgba(255,255,255,0.04))",
                    }}
                    onClick={() => openSettingsTab("cloud")}
                    title="管理账号与积分额度"
                  >
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", flex: 1, minWidth: 0, gap: 4 }}>
                      <span
                        style={{
                          width: "100%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          textAlign: "left",
                          fontSize: 12,
                        }}
                      >
                        {cloudStatus.email}
                      </span>
                      <span
                        style={
                          cloudStatus.membership_tier && cloudStatus.membership_tier !== "member"
                            ? {
                                fontSize: 10,
                                fontWeight: 600,
                                padding: "1px 6px",
                                borderRadius: 999,
                                background: resolvedTheme === "dark" ? "#ffffff" : "#000000",
                                color: resolvedTheme === "dark" ? "#000000" : "#ffffff",
                              }
                            : {
                                fontSize: 10,
                                padding: "1px 6px",
                                borderRadius: 999,
                                border: "1px solid var(--border)",
                                color: "var(--muted, #888888)",
                              }
                        }
                      >
                        {cloudStatus.membership_tier_label || "普通会员"}
                      </span>
                    </div>
                    <span className="badge badge-ok" style={{ fontSize: 11, flexShrink: 0 }}>
                      {Number(cloudStatus.balance_credits ?? 0).toFixed(2).replace(/\.?0+$/, "")} 积分
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={() => setCloudAuthOpen(true)}
                  >
                    登录 / 注册领 100 积分
                  </button>
                )}
              </div>
              <div className="status-strip">
                <span className={`status-dot ${pairedCount > 0 ? "is-connected" : ""}`} />
                <span>{pairedCount > 0 ? `手机已连接 (${pairedCount})` : "等待连接"}</span>
              </div>
              <div className="status-cost">今日花费 {formatCny(todayCny)}</div>
              <div className="sidebar-footer-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  style={{ padding: "2px 0" }}
                  onClick={() => handleChangeTheme(resolvedTheme === "dark" ? "light" : "dark")}
                >
                  {resolvedTheme === "dark" ? "切换纯白" : "切换纯黑"}
                </button>
                <button className="btn btn-ghost btn-sm" style={{ padding: "2px 0" }} onClick={signOut}>
                  退出登录
                </button>
              </div>
            </div>
          </aside>
        )}

        <main className={`main ${page === "chat" ? "main-chat" : ""}`}>
          {sidebarCollapsed && page === "chat" && (
            <button
              type="button"
              className="sidebar-toggle-btn chat-floating-expand"
              aria-label="展开侧边栏"
              title="展开侧边栏 (⌘\)"
              onClick={() => setSidebarCollapsed(false)}
            >
              ›
            </button>
          )}
          {page !== "chat" && (
            <div className="topbar">
              <div className="row" style={{ gap: 10 }}>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    className="sidebar-toggle-btn"
                    aria-label="展开侧边栏"
                    title="展开侧边栏 (⌘\)"
                    onClick={() => setSidebarCollapsed(false)}
                  >
                    ›
                  </button>
                )}
                <div>
                  <h1>{active.title}</h1>
                  <p>{active.subtitle}</p>
                </div>
              </div>
              <div className="topbar-right">
                <Badge kind={health ? "ok" : "danger"} dot>
                  {health ? `核心 v${health.version}` : "核心离线"}
                </Badge>
                <Badge kind={health?.jme_connected ? "ok" : "neutral"} dot>
                  JME {health?.jme_connected ? `${health.jme_memory_count ?? 0} 条` : "未连接"}
                </Badge>
                <button className="btn btn-ghost btn-sm" onClick={refreshHealth} title="刷新状态">
                  刷新
                </button>
              </div>
            </div>
          )}

          {page === "chat" && (
            <ChatPage
              theme={resolvedTheme}
              cloudStatus={cloudStatus}
              onOpenCloudAuth={() => setCloudAuthOpen(true)}
              onOpenSettingsTab={openSettingsTab}
              onCloudChanged={refreshCloudStatus}
            />
          )}
          {page === "workbench" && <WorkbenchPage />}
          {page === "plugins" && <PluginsPage />}
          {page === "memory" && <MemoryPage />}
          {page === "cost" && <CostPage />}
          {page === "settings" && (
            <SettingsPage
              initialTab={settingsInitialTab}
              cloudStatus={cloudStatus}
              onCloudChanged={refreshCloudStatus}
              onOpenCloudAuth={() => setCloudAuthOpen(true)}
              themePref={themePref}
              onChangeTheme={handleChangeTheme}
              resolvedTheme={resolvedTheme}
              onOpenQr={() => setPairingOpen(true)}
              onOpenPermissionsGuide={() => {
                setPermissionsInitial(null);
                setPermissionsOpen(true);
              }}
            />
          )}
        </main>
      </div>

      <div className="toasts">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.kind}`}>
            {toast.message}
          </div>
        ))}
      </div>

      {pairingOpen && (
        <Modal title="手机扫码配对" onClose={() => setPairingOpen(false)}>
          <PairingPanel onClose={() => setPairingOpen(false)} />
        </Modal>
      )}

      {permissionsOpen && (
        <PermissionsGuideModal
          initialStatus={permissionsInitial}
          onClose={() => {
            setPermissionsOpen(false);
            setPermissionsInitial(null);
          }}
        />
      )}

      {cloudAuthOpen && (
        <CloudAuthModal
          initialBaseUrl={cloudStatus?.cloud_base_url}
          onSuccess={(st) => {
            setCloudStatus(st);
            refreshCloudStatus();
            window.dispatchEvent(new Event("jarvis:cloud-updated"));
          }}
          onClose={() => setCloudAuthOpen(false)}
        />
      )}
    </AppContext.Provider>
  );
}
