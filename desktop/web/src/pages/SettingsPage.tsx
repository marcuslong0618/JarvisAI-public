import { useCallback, useEffect, useState } from "react";
import type {
  BriefingReport,
  CloudLedgerItem,
  CloudStatus,
  ModelEntry,
  OpsStatus,
  ScheduleItem,
  ScheduleRunRecord,
  Settings,
} from "../api/types";
import { useApp } from "../context";
import { shortTime } from "../hooks";
import { Badge, Banner, Card, Field, Modal, MonochromeSelect, type SelectOption } from "../components/ui";
import MarkdownContent from "../components/viz/MarkdownContent";
import {
  PRIVACY_POLICY_META,
  PRIVACY_POLICY_SECTIONS,
} from "../constants/privacyPolicy";
import DevicesPage from "./DevicesPage";
import ModelsPage from "./ModelsPage";

export type SettingsTab = "cloud" | "devices" | "jai" | "models" | "schedules" | "media_ops" | "system" | "about";
export type ThemePreference = "dark" | "light" | "system";

const TABS: { key: SettingsTab; label: string }[] = [
  { key: "cloud", label: "账号与额度" },
  { key: "devices", label: "设备配对" },
  { key: "jai", label: "智能中枢 JAI" },
  { key: "models", label: "模型管理" },
  { key: "schedules", label: "定时任务" },
  { key: "media_ops", label: "文件与管家" },
  { key: "system", label: "系统与局域网" },
  { key: "about", label: "关于与隐私" },
];

export default function SettingsPage(props: {
  initialTab?: SettingsTab;
  cloudStatus?: CloudStatus | null;
  onCloudChanged?: () => void;
  onOpenCloudAuth?: () => void;
  themePref: ThemePreference;
  onChangeTheme: (pref: ThemePreference) => void;
  resolvedTheme: "dark" | "light";
  onOpenQr: () => void;
  onOpenPermissionsGuide?: () => void;
}) {
  const { client, health, notify, refreshHealth } = useApp();
  const [tab, setTab] = useState<SettingsTab>(props.initialTab ?? "cloud");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [models, setModels] = useState<ModelEntry[]>([]);

  // 云端账号与额度状态
  const [cloudBaseUrlInput, setCloudBaseUrlInput] = useState(
    props.cloudStatus?.cloud_base_url || "https://api.trumpcard.cn",
  );
  const [redeemCode, setRedeemCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [ledgerItems, setLedgerItems] = useState<CloudLedgerItem[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteOtp, setDeleteOtp] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);

  // JAI 表单
  const [defaultModel, setDefaultModel] = useState("");
  const [fastModel, setFastModel] = useState("");
  const [webMode, setWebMode] = useState<"auto" | "force" | "off">("auto");
  const [effort, setEffort] = useState<"minimal" | "low" | "medium" | "high" | "xhigh">("medium");

  // 系统表单
  const [deviceName, setDeviceName] = useState("");
  const [jmeUrl, setJmeUrl] = useState("");
  const [ccPath, setCcPath] = useState("");

  // 定时任务状态
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [history, setHistory] = useState<ScheduleRunRecord[]>([]);
  const [briefing, setBriefing] = useState<BriefingReport | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  // 文件与管家状态
  const [mediaRoots, setMediaRoots] = useState<string[]>([]);
  const [newMediaRoot, setNewMediaRoot] = useState("");
  const [opsStatus, setOpsStatus] = useState<OpsStatus | null>(null);
  const [isMacosPermissions, setIsMacosPermissions] = useState<boolean | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const cfg = await client.settings();
      setSettings(cfg);
      setDefaultModel(cfg.jai_default_model_id ?? "");
      setFastModel(cfg.jai_fast_model_id ?? "");
      setWebMode((cfg.jai_web_search_mode as "auto" | "force" | "off") || "auto");
      setEffort((cfg.jai_reasoning_effort as "minimal" | "low" | "medium" | "high" | "xhigh") || "medium");
      setDeviceName(cfg.device_name);
      setJmeUrl(cfg.jme_base_url);
      setCcPath(cfg.cc_switch_db_path);
      setMediaRoots(cfg.allowed_media_roots ?? []);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [client, notify]);

  const loadModels = useCallback(async () => {
    try {
      const res = await client.providers();
      const all: ModelEntry[] = [];
      for (const p of res.providers) {
        if (!p.enabled) continue;
        for (const m of p.models) {
          if (m.enabled) all.push(m);
        }
      }
      setModels(all);
    } catch {
      /* ignore */
    }
  }, [client]);

  const loadSchedules = useCallback(async () => {
    try {
      const [sRes, hRes, bRes] = await Promise.all([
        client.schedules(),
        client.scheduleHistory(20),
        client.latestBriefing(),
      ]);
      setSchedules(sRes.schedules);
      setHistory(hRes.history);
      setBriefing(bRes.briefing);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [client, notify]);

  const loadOpsStatus = useCallback(async () => {
    try {
      const res = await client.opsStatus();
      setOpsStatus(res);
      setMediaRoots(res.allowed_media_roots ?? []);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [client, notify]);

  useEffect(() => {
    void loadSettings();
    void loadModels();
  }, [loadModels, loadSettings]);

  useEffect(() => {
    if (props.initialTab) setTab(props.initialTab);
  }, [props.initialTab]);

  useEffect(() => {
    if (props.cloudStatus?.cloud_base_url) {
      setCloudBaseUrlInput(props.cloudStatus.cloud_base_url);
    }
  }, [props.cloudStatus?.cloud_base_url]);

  const loadCloudLedger = useCallback(async () => {
    if (!props.cloudStatus?.logged_in) {
      setLedgerItems([]);
      return;
    }
    setLedgerLoading(true);
    try {
      const res = await client.cloudLedger(30, 0);
      setLedgerItems(res.items);
    } catch {
      /* ignore */
    } finally {
      setLedgerLoading(false);
    }
  }, [client, props.cloudStatus?.logged_in]);

  useEffect(() => {
    if (tab === "cloud" && props.cloudStatus?.logged_in) {
      void loadCloudLedger();
    }
    if (tab === "schedules") void loadSchedules();
    if (tab === "media_ops") void loadOpsStatus();
    if (tab === "system" && isMacosPermissions === null) {
      void client
        .permissionsStatus()
        .then((res) => setIsMacosPermissions(res.is_macos))
        .catch(() => {
          setIsMacosPermissions(health?.platform === "macOS");
        });
    }
  }, [client, health?.platform, isMacosPermissions, loadOpsStatus, loadSchedules, tab]);

  const isWindows = opsStatus?.platform === "windows" || health?.platform === "Windows";
  const showMacosPermissions =
    isMacosPermissions !== null ? isMacosPermissions : health?.platform === "macOS";

  const saveMediaRoots = async (nextRoots: string[]) => {
    try {
      const updated = await client.updateSettings({ allowed_media_roots: nextRoots });
      setMediaRoots(updated.allowed_media_roots ?? nextRoots);
      notify("ok", "授权媒体目录已更新");
      void loadOpsStatus();
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const addMediaRoot = () => {
    const trimmed = newMediaRoot.trim();
    if (!trimmed) return;
    if (mediaRoots.includes(trimmed)) {
      notify("error", "该目录已在授权列表中");
      return;
    }
    const next = [...mediaRoots, trimmed];
    setNewMediaRoot("");
    void saveMediaRoots(next);
  };

  const removeMediaRoot = (target: string) => {
    void saveMediaRoots(mediaRoots.filter((r) => r !== target));
  };

  const saveJai = async () => {
    try {
      await client.updateSettings({
        jai_default_model_id: defaultModel,
        jai_fast_model_id: fastModel,
        jai_web_search_mode: webMode,
        jai_reasoning_effort: effort,
      });
      notify("ok", "JAI 智能中枢配置已保存");
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const saveSystem = async () => {
    try {
      await client.updateSettings({
        device_name: deviceName,
        jme_base_url: jmeUrl,
        cc_switch_db_path: ccPath,
      });
      notify("ok", "系统配置已保存");
      refreshHealth();
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const toggleSchedule = async (item: ScheduleItem) => {
    try {
      await client.updateSchedule(item.id, { enabled: !item.enabled });
      void loadSchedules();
      refreshHealth();
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const updateScheduleTime = async (item: ScheduleItem, hhmm: string) => {
    try {
      await client.updateSchedule(item.id, { time_hhmm: hhmm });
      notify("ok", `${item.name} 触发时间已更新为 ${hhmm}`);
      void loadSchedules();
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  const runNow = async (scheduleId: string) => {
    setRunningId(scheduleId);
    try {
      const rec = await client.runSchedule(scheduleId);
      notify(rec.status === "completed" ? "ok" : "error", rec.summary);
      void loadSchedules();
      refreshHealth();
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setRunningId(null);
    }
  };

  const modelOptions: SelectOption[] = [
    { value: "", label: "自动选择（首个可用模型）" },
    ...models.map((m) => ({ value: m.id, label: m.display_name || m.model_id, hint: m.provider_id })),
  ];

  return (
    <div className="stack">
      <div className="settings-tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`wb-capsule ${tab === t.key ? "is-active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "cloud" && (
        <div className="stack">
          {!props.cloudStatus?.logged_in ? (
            <Card
              title="Jarvis 云端账号与额度"
              hint="登录后即可免费领取 100 积分，开箱使用 Jarvis Fast / Pro 云端模型，并支持多端配置云同步"
              actions={
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => props.onOpenCloudAuth?.()}
                >
                  登录 / 注册领 100 积分
                </button>
              }
            >
              <div className="stack">
                <div className="row" style={{ gap: 8 }}>
                  <Badge kind={props.cloudStatus?.connected ? "ok" : "neutral"} dot>
                    {props.cloudStatus?.connected ? "云端服务已连接" : "云端服务未连接"}
                  </Badge>
                  <span className="help">也可暂不登录，继续使用本地自带 API Key（BYOK）。</span>
                </div>
                <Field label="云端服务地址" hint="默认官方域名 https://api.trumpcard.cn，可切换为私有部署或本地测试地址">
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      type="url"
                      value={cloudBaseUrlInput}
                      onChange={(e) => setCloudBaseUrlInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        void client
                          .updateCloudConfig(cloudBaseUrlInput)
                          .then(() => {
                            notify("ok", "云端地址已保存");
                            props.onCloudChanged?.();
                          })
                          .catch((err) => notify("error", (err as Error).message));
                      }}
                    >
                      保存地址
                    </button>
                  </div>
                </Field>
              </div>
            </Card>
          ) : (
            <>
              <Card
                title="额度总览"
                hint={`${props.cloudStatus.email ?? ""} · ${props.cloudStatus.cloud_base_url}`}
                actions={
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <span
                      style={
                        props.cloudStatus.membership_tier && props.cloudStatus.membership_tier !== "member"
                          ? {
                              fontSize: 11,
                              fontWeight: 600,
                              padding: "2px 8px",
                              borderRadius: 999,
                              background: props.resolvedTheme === "dark" ? "#ffffff" : "#000000",
                              color: props.resolvedTheme === "dark" ? "#000000" : "#ffffff",
                            }
                          : {
                              fontSize: 11,
                              padding: "2px 8px",
                              borderRadius: 999,
                              border: "1px solid var(--border)",
                            }
                      }
                    >
                      {props.cloudStatus.membership_tier_label || "普通会员"}
                    </span>
                    {props.cloudStatus.can_access_admin && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          window.open(
                            `${props.cloudStatus?.cloud_base_url || "https://api.trumpcard.cn"}/admin`,
                            "_blank",
                            "noopener,noreferrer",
                          )
                        }
                      >
                        打开 JarvisHub 管理后台
                      </button>
                    )}
                    <Badge kind={props.cloudStatus.connected ? "ok" : "warn"} dot>
                      {props.cloudStatus.connected ? "已连接" : "离线"}
                    </Badge>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        void client
                          .cloudQuota()
                          .then(() => {
                            props.onCloudChanged?.();
                            void loadCloudLedger();
                            notify("ok", "额度已刷新");
                          })
                          .catch((err) => notify("error", (err as Error).message));
                      }}
                    >
                      刷新
                    </button>
                  </div>
                }
              >
                <div className="grid grid-2">
                  <div>
                    <div className="help">当前剩余积分</div>
                    <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.5, marginTop: 4 }}>
                      {Number(props.cloudStatus.balance_credits ?? 0).toFixed(2).replace(/\.?0+$/, "")}
                    </div>
                  </div>
                  <div>
                    <div className="help">累计已消耗积分</div>
                    <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.5, marginTop: 4 }}>
                      {Number(props.cloudStatus.total_used_credits ?? 0).toFixed(2).replace(/\.?0+$/, "")}
                    </div>
                  </div>
                </div>
              </Card>

              <Card title="兑换码充值" hint="输入活动或爱发电兑换码（CDK）即时充值积分">
                <div className="row" style={{ gap: 8 }}>
                  <input
                    type="text"
                    placeholder="例如 JVS-XXXX-XXXX"
                    value={redeemCode}
                    onChange={(e) => setRedeemCode(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={redeeming || !redeemCode.trim()}
                    onClick={() => {
                      setRedeeming(true);
                      void client
                        .cloudRedeem(redeemCode.trim())
                        .then((res) => {
                          setRedeemCode("");
                          notify("ok", `充值成功！到账 ${res.redeemed_credits} 积分`);
                          props.onCloudChanged?.();
                          void loadCloudLedger();
                        })
                        .catch((err) => notify("error", (err as Error).message))
                        .finally(() => setRedeeming(false));
                    }}
                  >
                    {redeeming ? "核销中…" : "立即兑换"}
                  </button>
                </div>
              </Card>

              <Card
                title="消费流水明细"
                hint="每一笔新手礼、对话扣费与兑换码充值透明可查"
                actions={
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void loadCloudLedger()}
                    disabled={ledgerLoading}
                  >
                    {ledgerLoading ? "加载中…" : "刷新流水"}
                  </button>
                }
              >
                {ledgerItems.length === 0 ? (
                  <div className="faint" style={{ fontSize: 13 }}>
                    {ledgerLoading ? "正在加载流水…" : "暂无流水记录"}
                  </div>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>
                          <th style={{ padding: "8px 6px" }}>时间</th>
                          <th style={{ padding: "8px 6px" }}>类型</th>
                          <th style={{ padding: "8px 6px" }}>模型 / 备注</th>
                          <th style={{ padding: "8px 6px", textAlign: "right" }}>积分变动</th>
                          <th style={{ padding: "8px 6px", textAlign: "right" }}>余额</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ledgerItems.map((item) => (
                          <tr key={item.id} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{shortTime(item.created_at)}</td>
                            <td style={{ padding: "8px 6px" }}>{item.kind_label || item.kind}</td>
                            <td style={{ padding: "8px 6px" }}>{item.model_id || item.note || "—"}</td>
                            <td
                              style={{
                                padding: "8px 6px",
                                textAlign: "right",
                                fontWeight: 600,
                                color: item.delta_credits >= 0 ? "var(--ok, #22c55e)" : "inherit",
                              }}
                            >
                              {item.delta_credits >= 0 ? `+${item.delta_credits}` : item.delta_credits}
                            </td>
                            <td style={{ padding: "8px 6px", textAlign: "right" }}>{item.balance_after}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card
                title="四端云同步"
                hint={`上次同步：${props.cloudStatus.last_sync_at ? shortTime(props.cloudStatus.last_sync_at) : "尚未同步"}`}
                actions={
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={syncingCloud}
                    onClick={() => {
                      setSyncingCloud(true);
                      void client
                        .cloudSyncNow({
                          theme: props.themePref,
                          jai_default_model_id: defaultModel,
                          jai_fast_model_id: fastModel,
                          jai_web_search_mode: webMode,
                          jai_reasoning_effort: effort,
                        })
                        .then((res) => {
                          notify("ok", `同步完成（seq ${res.latest_seq}）`);
                          props.onCloudChanged?.();
                        })
                        .catch((err) => notify("error", (err as Error).message))
                        .finally(() => setSyncingCloud(false));
                    }}
                  >
                    {syncingCloud ? "同步中…" : "立即同步配置"}
                  </button>
                }
              >
                <div className="faint" style={{ fontSize: 13 }}>
                  同步主题偏好、默认对话模式与默认模型选择，切换电脑登录即可自动恢复。
                </div>
              </Card>

              <Card title="账号管理与合规">
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      void client
                        .cloudLogout()
                        .then(() => {
                          notify("ok", "已退出云端账号");
                          props.onCloudChanged?.();
                        })
                        .catch((err) => notify("error", (err as Error).message));
                    }}
                  >
                    退出登录
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ borderColor: "var(--danger, #ef4444)", color: "var(--danger, #ef4444)" }}
                    onClick={() => {
                      setDeletePassword("");
                      setDeleteOtp("");
                      setDeleteOpen(true);
                    }}
                  >
                    注销账号
                  </button>
                </div>
              </Card>

              {deleteOpen && (
                <Modal title="确认注销云端账号" onClose={() => setDeleteOpen(false)}>
                  <Banner kind="warn">
                    注销后将永久删除您的账号、同步数据与剩余积分，且无法恢复。请输入当前密码或邮箱验证码确认。
                  </Banner>
                  <Field label="当前密码（与验证码二选一）">
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="输入账号密码"
                    />
                  </Field>
                  <Field label="或使用邮箱验证码">
                    <div className="row" style={{ gap: 8 }}>
                      <input
                        type="text"
                        value={deleteOtp}
                        onChange={(e) => setDeleteOtp(e.target.value)}
                        placeholder="6 位验证码"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          if (!props.cloudStatus?.email) return;
                          void client
                            .cloudSendOtp(props.cloudStatus.email, "delete")
                            .then(() => notify("ok", "注销验证码已发送"))
                            .catch((err) => notify("error", (err as Error).message));
                        }}
                      >
                        发送验证码
                      </button>
                    </div>
                  </Field>
                  <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={() => setDeleteOpen(false)}>
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={deletingAccount || (!deletePassword && !deleteOtp)}
                      style={{ background: "var(--danger, #ef4444)", color: "#fff", border: "none" }}
                      onClick={() => {
                        setDeletingAccount(true);
                        void client
                          .cloudDeleteAccount(
                            deletePassword ? { password: deletePassword } : { otp_code: deleteOtp.trim() },
                          )
                          .then(() => {
                            setDeleteOpen(false);
                            notify("ok", "账号已永久注销");
                            props.onCloudChanged?.();
                          })
                          .catch((err) => notify("error", (err as Error).message))
                          .finally(() => setDeletingAccount(false));
                      }}
                    >
                      {deletingAccount ? "注销中…" : "确认永久注销"}
                    </button>
                  </div>
                </Modal>
              )}
            </>
          )}
        </div>
      )}

      {tab === "devices" && (
        <div className="stack">
          <Card
            title="局域网扫码配对"
            hint="生成 180 秒一次性配对二维码，供手机端扫码连接"
            actions={
              <button type="button" className="btn btn-primary btn-sm" onClick={props.onOpenQr}>
                生成配对二维码
              </button>
            }
          >
            <div className="faint" style={{ fontSize: 13 }}>
              若同一 Wi-Fi 下自动发现未显示手机，可使用二维码快速完成局域网配对。
            </div>
          </Card>
          <DevicesPage />
        </div>
      )}

      {tab === "jai" && (
        <Card
          title="智能中枢 JAI 默认策略"
          hint="支持快慢模型分离路由以降低推理成本，L2/L3 工具强制弹审批"
          actions={
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveJai()}>
              保存配置
            </button>
          }
        >
          <div className="grid grid-2">
            <Field label="主力推理模型" hint="用于规划与最终高质量回答">
              <MonochromeSelect value={defaultModel} options={modelOptions} onChange={setDefaultModel} />
            </Field>
            <Field label="轻量分流模型" hint="用于意图分类与轻量校验，留空则与主力模型一致">
              <MonochromeSelect value={fastModel} options={modelOptions} onChange={setFastModel} />
            </Field>
            <Field label="默认联网策略">
              <MonochromeSelect
                value={webMode}
                options={[
                  { value: "auto", label: "自动（按时效需求触发）" },
                  { value: "force", label: "强制联网" },
                  { value: "off", label: "关闭联网" },
                ]}
                onChange={(v) => setWebMode(v as "auto" | "force" | "off")}
              />
            </Field>
            <Field label="默认思考档位">
              <MonochromeSelect
                value={effort}
                options={[
                  { value: "minimal", label: "minimal" },
                  { value: "low", label: "low" },
                  { value: "medium", label: "medium" },
                  { value: "high", label: "high" },
                  { value: "xhigh", label: "xhigh" },
                ]}
                onChange={(v) => setEffort(v as "minimal" | "low" | "medium" | "high" | "xhigh")}
              />
            </Field>
          </div>
        </Card>
      )}

      {tab === "models" && <ModelsPage />}

      {tab === "schedules" && (
        <div className="stack">
          <Card title="后台定时任务" hint="随桌面守护进程运行，支持立即试跑">
            <div className="stack">
              {schedules.map((item) => (
                <div key={item.id} className="sched-row">
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 10 }}>
                      <strong>{item.name}</strong>
                      <span className="badge">{item.enabled ? "已启用" : "已暂停"}</span>
                      {item.last_status && <span className="faint">上次：{item.last_status}</span>}
                    </div>
                    <div className="faint" style={{ fontSize: 12, marginTop: 3 }}>
                      {item.description}
                    </div>
                  </div>
                  <input
                    type="time"
                    className="sched-time-input"
                    value={item.time_hhmm}
                    onChange={(e) => {
                      if (e.target.value) void updateScheduleTime(item, e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void toggleSchedule(item)}
                  >
                    {item.enabled ? "暂停" : "启用"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={runningId === item.id}
                    onClick={() => void runNow(item.id)}
                  >
                    {runningId === item.id ? "运行中…" : "立即试跑"}
                  </button>
                </div>
              ))}
            </div>
          </Card>

          {briefing && (
            <Card title={briefing.title} hint={`生成于 ${shortTime(briefing.generated_at)}`}>
              <MarkdownContent content={briefing.markdown} theme={props.resolvedTheme} />
            </Card>
          )}

          <Card title="最近执行历史">
            {history.length === 0 ? (
              <div className="faint">暂无执行记录</div>
            ) : (
              <div className="stack">
                {history.map((h) => (
                  <div key={h.id} className="row" style={{ justifyContent: "space-between", fontSize: 13 }}>
                    <span>
                      <strong>{h.schedule_id}</strong> · {h.summary}
                    </span>
                    <span className="faint">{shortTime(h.ran_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "media_ops" && (
        <div className="stack">
          <Card
            title="授权文件与流媒体目录"
            hint="仅允许手机端检索与流式播放以下白名单目录内的文件（严禁系统与凭据目录）"
          >
            <div className="stack">
              <div className="row" style={{ gap: 8 }}>
                <input
                  value={newMediaRoot}
                  placeholder={
                    isWindows
                      ? "例如 D:\\Videos 或 C:\\Users\\你的用户名\\Downloads"
                      : "输入绝对路径或 ~ 开头路径，如 ~/Movies"
                  }
                  onChange={(e) => setNewMediaRoot(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={addMediaRoot}>
                  添加目录
                </button>
              </div>
              {mediaRoots.length === 0 ? (
                <div className="faint" style={{ fontSize: 13 }}>
                  暂无授权目录，手机端无法检索电脑文件。
                </div>
              ) : (
                <div className="stack">
                  {mediaRoots.map((root) => (
                    <div
                      key={root}
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        padding: "8px 10px",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                      }}
                    >
                      <code style={{ fontSize: 12 }}>{root}</code>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => removeMediaRoot(root)}
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card title="本机工具链就绪状态" hint="只读探测，缺省组件将自动优雅降级">
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              {isWindows ? (
                <>
                  <span className="badge">
                    包管理 (winget)：{opsStatus?.tools.winget ? "就绪" : "未安装（暂不可用）"}
                  </span>
                  <span className="badge">回收站清理：Windows 回收站</span>
                  <span className="badge">
                    转码 (ffmpeg)：{opsStatus?.tools.ffmpeg ? "就绪" : "未安装（仅直链播放）"}
                  </span>
                </>
              ) : (
                <>
                  <span className="badge">
                    Spotlight (mdfind)：{opsStatus?.tools.mdfind ? "就绪" : "未安装（降级遍历）"}
                  </span>
                  <span className="badge">
                    转码 (ffmpeg)：{opsStatus?.tools.ffmpeg ? "就绪" : "未安装（仅直链播放）"}
                  </span>
                  <span className="badge">
                    包管理 (brew)：{opsStatus?.tools.brew ? "就绪" : "未安装（暂不可用）"}
                  </span>
                  <span className="badge">废纸篓清理：macOS 废纸篓</span>
                </>
              )}
            </div>
          </Card>

          <Card title="近期受控管家审计记录">
            {!opsStatus || opsStatus.recent_audit.length === 0 ? (
              <div className="faint" style={{ fontSize: 13 }}>
                暂无清理、下载或安装审计记录
              </div>
            ) : (
              <div className="stack">
                {opsStatus.recent_audit.map((row, idx) => (
                  <div
                    key={`${row.ts ?? idx}-${idx}`}
                    className="row"
                    style={{ justifyContent: "space-between", fontSize: 12 }}
                  >
                    <span>
                      <strong>{String(row.action ?? "ops")}</strong>{" "}
                      <span className="faint">
                        {JSON.stringify(
                          Object.fromEntries(
                            Object.entries(row).filter(([k]) => k !== "ts" && k !== "action"),
                          ),
                        )}
                      </span>
                    </span>
                    <span className="faint">{row.ts ? shortTime(String(row.ts)) : ""}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "system" && (
        <Card
          title="系统外观与本地路径"
          hint={settings ? `配置目录：${settings.desktop_home} · 监听 ${settings.listen_host}:${settings.listen_port}` : ""}
          actions={
            <div className="row" style={{ gap: 8 }}>
              {props.onOpenPermissionsGuide && showMacosPermissions && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={props.onOpenPermissionsGuide}
                >
                  系统权限检查
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveSystem()}>
                保存系统设置
              </button>
            </div>
          }
        >
          <div className="grid grid-2">
            <Field label="界面主题" hint="纯黑 #000000（默认）或纯白 #FFFFFF">
              <MonochromeSelect
                value={props.themePref}
                options={[
                  { value: "dark", label: "纯黑模式 (#000000)" },
                  { value: "light", label: "纯白模式 (#FFFFFF)" },
                  { value: "system", label: "跟随系统" },
                ]}
                onChange={(v) => props.onChangeTheme(v as ThemePreference)}
              />
            </Field>
            <Field label="设备名称">
              <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
            </Field>
            <Field label="CC Switch 数据库路径">
              <input value={ccPath} onChange={(e) => setCcPath(e.target.value)} />
            </Field>
            <Field label="外部 JME 地址（可选）">
              <input value={jmeUrl} onChange={(e) => setJmeUrl(e.target.value)} />
            </Field>
          </div>
        </Card>
      )}

      {tab === "about" && (
        <div className="stack">
          <Card
            title={`Jarvis Desktop v${health?.version ?? "3.1.0"}`}
            hint="本地优先跨端个人 AI 中枢 · Tauri 2 + FastAPI + React"
          >
            <div className="stack" style={{ gap: 10, fontSize: 13 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint">桌面应用版本</span>
                <strong>v{health?.version ?? "3.1.0"}</strong>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint">核心能力</span>
                <span>JAI 智能中枢 · 双模 JME · CC Switch · HTTP 206 流媒体 · 受控管家</span>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint">开源仓库</span>
                <a
                  href="https://github.com/marcuslong0618/JarvisAI-public"
                  target="_blank"
                  rel="noreferrer"
                >
                  github.com/marcuslong0618/JarvisAI-public
                </a>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint">开源协议</span>
                <span>Apache-2.0（个人数据与品牌保留权利见 NOTICE）</span>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="faint">隐私与安全联系</span>
                <a href={`mailto:${PRIVACY_POLICY_META.contactEmail}`}>
                  {PRIVACY_POLICY_META.contactEmail}
                </a>
              </div>
            </div>
          </Card>

          <Card
            title={PRIVACY_POLICY_META.title}
            hint={`生效日期：${PRIVACY_POLICY_META.effectiveDate} · ${PRIVACY_POLICY_META.scope}`}
          >
            <div className="stack" style={{ gap: 12, fontSize: 13, lineHeight: 1.6 }}>
              <p style={{ margin: 0 }}>{PRIVACY_POLICY_META.summary}</p>
              {PRIVACY_POLICY_SECTIONS.map((sec) => (
                <div key={sec.title} className="stack" style={{ gap: 4 }}>
                  <strong>{sec.title}</strong>
                  {sec.items.map((line, idx) => (
                    <div key={`${sec.title}-${idx}`} className="faint" style={{ fontSize: 12 }}>
                      • {line}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
