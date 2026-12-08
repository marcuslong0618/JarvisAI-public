import { useCallback, useEffect, useState } from "react";
import type { PermissionItem, PermissionsStatus } from "../api/types";
import { useApp } from "../context";
import { Modal } from "./ui";

const STATUS_LABEL: Record<PermissionItem["status"], string> = {
  granted: "✓ 已授权",
  missing: "未开启",
  manual: "请核对 / 手动开启",
};

export default function PermissionsGuideModal(props: {
  initialStatus?: PermissionsStatus | null;
  onClose: () => void;
}) {
  const { client, notify } = useApp();
  const [status, setStatus] = useState<PermissionsStatus | null>(props.initialStatus ?? null);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await client.permissionsStatus();
      setStatus(next);
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [client, notify]);

  useEffect(() => {
    if (!props.initialStatus) {
      void refresh();
    }
  }, [props.initialStatus, refresh]);

  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const handleOpenPane = async (item: PermissionItem) => {
    setOpeningId(item.id);
    try {
      await client.openPermissionPane(item.id);
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setOpeningId(null);
    }
  };

  const handleComplete = async () => {
    setCompleting(true);
    try {
      await client.completePermissionsGuide();
      props.onClose();
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setCompleting(false);
    }
  };

  const items = status?.items ?? [];

  return (
    <Modal title="macOS 系统权限引导" onClose={() => void handleComplete()}>
      <div className="stack" style={{ gap: 14 }}>
        {status?.resumed_after_restart && (
          <div
            style={{
              padding: "10px 12px",
              border: "1px solid var(--border-strong, var(--border))",
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            已恢复重启前的权限设置进度，请继续开启剩余项。
          </div>
        )}

        <div className="faint" style={{ fontSize: 12, lineHeight: 1.55 }}>
          为保证手机端免下载流畅读取 Mac 影片/外接盘及全局快捷键正常运行，请按需开启以下系统权限。
          若系统弹窗提示「退出并重新打开」，请放心点击，重启后会自动回到本页。
        </div>

        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="faint" style={{ fontSize: 12 }}>
            {status ? `构建标识：${status.build_id}` : "正在检测本机权限…"}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {loading ? "检测中…" : "重新检测"}
          </button>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          {items.map((item) => (
            <div
              key={item.id}
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                padding: "10px 12px",
                border: "1px solid var(--border)",
                borderRadius: 8,
              }}
            >
              <div style={{ flex: 1 }}>
                <div className="row" style={{ gap: 8, alignItems: "center" }}>
                  <strong style={{ fontSize: 13 }}>{item.title}</strong>
                  <span className="badge" style={{ fontSize: 11 }}>
                    {STATUS_LABEL[item.status]}
                  </span>
                </div>
                <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>
                  {item.description}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={openingId === item.id}
                onClick={() => void handleOpenPane(item)}
              >
                {openingId === item.id ? "打开中…" : "去系统设置"}
              </button>
            </div>
          ))}
        </div>

        <div className="row" style={{ justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={completing}
            onClick={() => void handleComplete()}
          >
            稍后再说
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={completing}
            onClick={() => void handleComplete()}
          >
            {completing ? "保存中…" : "完成并进入 Jarvis Desktop"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
