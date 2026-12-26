import { useEffect, useState } from "react";
import type { CloudStatus } from "../api/types";
import { useApp } from "../context";
import { Banner, Field, Modal } from "./ui";

type AuthTab = "login" | "register";
type LoginMethod = "password" | "otp";

export default function CloudAuthModal(props: {
  initialTab?: AuthTab;
  initialBaseUrl?: string;
  onSuccess: (status: CloudStatus) => void;
  onClose: () => void;
}) {
  const { client, notify } = useApp();
  const [tab, setTab] = useState<AuthTab>(props.initialTab ?? "register");
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("password");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [nickname, setNickname] = useState("");

  const [cooldown, setCooldown] = useState(0);
  const [devHint, setDevHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showConn, setShowConn] = useState(false);
  const [baseUrl, setBaseUrl] = useState(props.initialBaseUrl || "https://api.trumpcard.cn");
  const [savingUrl, setSavingUrl] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const handleSendOtp = async () => {
    setError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("请先输入邮箱地址");
      return;
    }
    try {
      const purpose = tab === "register" ? "register" : "login";
      const res = await client.cloudSendOtp(cleanEmail, purpose);
      setCooldown(res.cooldown_seconds || 60);
      if (res.dev_code) {
        setDevHint(`本地开发验证码：${res.dev_code}`);
      } else {
        setDevHint(null);
      }
      notify("ok", "验证码已发送，请查收邮件（或查看本地服务端控制台）");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveBaseUrl = async () => {
    setError(null);
    setSavingUrl(true);
    try {
      const st = await client.updateCloudConfig(baseUrl.trim());
      setBaseUrl(st.cloud_base_url);
      notify("ok", "云端服务地址已更新");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("请输入邮箱地址");
      return;
    }
    setSubmitting(true);
    try {
      if (tab === "register") {
        if (!otpCode.trim()) {
          setError("请输入 6 位邮箱验证码");
          return;
        }
        if (password.length < 8) {
          setError("密码长度至少需要 8 位");
          return;
        }
        const res = await client.cloudRegister({
          email: cleanEmail,
          otp_code: otpCode.trim(),
          password,
          nickname: nickname.trim(),
        });
        notify("ok", res.message || "欢迎加入！已到账 100 免费积分");
        props.onSuccess(res.status);
        props.onClose();
      } else {
        const res = await client.cloudLogin(
          loginMethod === "password"
            ? { email: cleanEmail, password }
            : { email: cleanEmail, otp_code: otpCode.trim() },
        );
        notify("ok", "登录成功");
        props.onSuccess(res.status);
        props.onClose();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Jarvis 云端账号" onClose={props.onClose}>
      <div className="row" style={{ gap: 8 }}>
        <button
          type="button"
          className={`wb-capsule ${tab === "register" ? "is-active" : ""}`}
          onClick={() => {
            setTab("register");
            setError(null);
          }}
        >
          注册领免费额度
        </button>
        <button
          type="button"
          className={`wb-capsule ${tab === "login" ? "is-active" : ""}`}
          onClick={() => {
            setTab("login");
            setError(null);
          }}
        >
          登录
        </button>
      </div>

      <form className="stack" onSubmit={handleSubmit}>
        <Field label="邮箱地址" htmlFor="cloud-email">
          <input
            id="cloud-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>

        {tab === "login" && (
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="help">
              {loginMethod === "password" ? "使用账号密码登录" : "使用邮箱一次性验证码登录"}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setLoginMethod((m) => (m === "password" ? "otp" : "password"));
                setError(null);
              }}
            >
              {loginMethod === "password" ? "切换验证码登录" : "切换密码登录"}
            </button>
          </div>
        )}

        {(tab === "register" || loginMethod === "otp") && (
          <Field label="邮箱验证码" htmlFor="cloud-otp" hint={devHint ?? undefined}>
            <div className="row" style={{ gap: 8 }}>
              <input
                id="cloud-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="6 位数字验证码"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={cooldown > 0}
                onClick={() => void handleSendOtp()}
              >
                {cooldown > 0 ? `${cooldown}s 后重发` : "发送验证码"}
              </button>
            </div>
          </Field>
        )}

        {(tab === "register" || loginMethod === "password") && (
          <Field
            label="密码"
            htmlFor="cloud-password"
            hint={tab === "register" ? "至少 8 位字符，本地仅保存加密会话" : undefined}
          >
            <input
              id="cloud-password"
              type="password"
              autoComplete={tab === "register" ? "new-password" : "current-password"}
              placeholder={tab === "register" ? "设置不少于 8 位的密码" : "输入账号密码"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        )}

        {tab === "register" && (
          <Field label="昵称（可选）" htmlFor="cloud-nickname">
            <input
              id="cloud-nickname"
              type="text"
              maxLength={40}
              placeholder="怎么称呼您"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </Field>
        )}

        {error && <Banner kind="error">{error}</Banner>}

        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting
            ? "处理中…"
            : tab === "register"
              ? "注册并领取 100 免费积分"
              : "登录"}
        </button>
      </form>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="help">也可暂不登录，直接使用本地自带 API Key</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowConn((v) => !v)}
          >
            {showConn ? "收起连接设置" : "连接设置"}
          </button>
        </div>
        {showConn && (
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://127.0.0.1:8787"
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={savingUrl}
              onClick={() => void handleSaveBaseUrl()}
            >
              {savingUrl ? "保存中…" : "保存地址"}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
