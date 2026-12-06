import { useMemo, useState } from "react";
import { Modal } from "../ui";
import { JARVIS_UI_CSP, sanitizeJarvisHtml } from "./htmlSanitizer";

interface JarvisUiCardProps {
  html: string;
  streaming?: boolean;
  theme?: "dark" | "light";
}

function buildSrcDoc(cleanHtml: string, theme: "dark" | "light"): string {
  const isDark = theme === "dark";
  const vars = isDark
    ? "--bg:#0E0E0F;--surface:#141414;--text:#FFFFFF;--muted:#8E8E93;--border:rgba(255,255,255,0.1);"
    : "--bg:#F5F5F5;--surface:#FFFFFF;--text:#000000;--muted:#6E6E73;--border:rgba(0,0,0,0.09);";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${JARVIS_UI_CSP}" />
<style>
  :root { ${vars} }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 12px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
</style>
</head>
<body>${cleanHtml}</body>
</html>`;
}

export default function JarvisUiCard({ html, streaming, theme = "dark" }: JarvisUiCardProps) {
  const [expanded, setExpanded] = useState(false);

  const sanitized = useMemo(() => sanitizeJarvisHtml(html), [html]);
  const srcDoc = useMemo(() => buildSrcDoc(sanitized, theme), [sanitized, theme]);

  if (streaming) {
    return (
      <div className="viz-card viz-skeleton" aria-busy="true">
        <div className="skeleton-line" style={{ width: "45%" }} />
        <div className="skeleton-line" style={{ width: "92%" }} />
        <div className="skeleton-line" style={{ width: "70%" }} />
      </div>
    );
  }

  // 根据内容行数估算合理自适应高度（sandbox="" 下禁止脚本通信）
  const lineCount = Math.max(4, sanitized.split("\n").length);
  const frameHeight = Math.max(180, Math.min(440, lineCount * 18 + 60));

  return (
    <div className="ui-card-shell">
      <div className="ui-card-bar">
        <span className="ui-card-tag">jarvis-ui · 沙盒隔离</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setExpanded(true)}
          title="全屏放大"
        >
          全屏放大
        </button>
      </div>
      <iframe
        className="ui-card-frame"
        title="Jarvis UI 隔离视觉卡片"
        sandbox=""
        srcDoc={srcDoc}
        style={{ height: `${frameHeight}px` }}
      />

      {expanded && (
        <Modal title="视觉卡片详情" onClose={() => setExpanded(false)}>
          <iframe
            className="ui-card-frame ui-card-frame-full"
            title="Jarvis UI 全屏预览"
            sandbox=""
            srcDoc={srcDoc}
          />
        </Modal>
      )}
    </div>
  );
}
