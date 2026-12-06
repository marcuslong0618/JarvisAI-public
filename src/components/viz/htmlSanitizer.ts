export const MAX_JARVIS_UI_HTML_BYTES = 32 * 1024;
export const MIN_SANDBOX_HEIGHT = 60;
export const MAX_SANDBOX_HEIGHT = 1200;
export const DEFAULT_SANDBOX_HEIGHT = 180;

export type SanitizeJarvisUiResult =
  | { ok: true; html: string }
  | { ok: false; reason: 'empty' | 'exceeds_max_size' | 'empty_after_sanitize' };

const DANGEROUS_PAIRED_TAG_RE =
  /<\s*(script|iframe|object|embed|form|meta|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGEROUS_OPEN_OR_SELF_TAG_RE =
  /<\s*\/?\s*(script|iframe|object|embed|form|link|meta|base)\b[^>]*\/?\s*>/gi;

const INLINE_EVENT_ATTR_RE =
  /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

const DANGEROUS_URL_ATTR_RE =
  /\s+(href|src|xlink:href|action|formaction|poster|background)\s*=\s*(?:"\s*(?:javascript:|vbscript:|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|https?:\/\/|\/\/)[^']*'|(?:javascript:|vbscript:|https?:\/\/|\/\/)[^\s>]+)/gi;

const CSS_IMPORT_RE = /@import\b[^;]*(?:;|$)/gi;

const CSS_EXTERNAL_OR_SCRIPT_URL_RE =
  /url\(\s*(?:"[^"]*(?:https?:\/\/|\/\/|javascript:|vbscript:)[^"]*"|'[^']*(?:https?:\/\/|\/\/|javascript:|vbscript:)[^']*'|[^)]*(?:https?:\/\/|\/\/|javascript:|vbscript:)[^)]*)\)/gi;

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return unescape(encodeURIComponent(text)).length;
}

/**
 * 将沙盒测得的内容高度夹紧到 [60, 1200] px。
 */
export function clampSandboxHeight(height: number): number {
  if (!Number.isFinite(height) || height <= 0) {
    return DEFAULT_SANDBOX_HEIGHT;
  }
  return Math.min(MAX_SANDBOX_HEIGHT, Math.max(MIN_SANDBOX_HEIGHT, Math.ceil(height)));
}

/**
 * 纯静态 HTML/SVG 安全清洗器：
 * - 限制最大 32KB；
 * - 循环剥离 <script> / <iframe> / <object> / <embed> / <form> / <link> / <meta> / <base>；
 * - 循环剥离所有 on*= 内联事件、javascript:/vbscript: 伪协议与 http(s):// 外链；
 * - 剥离 CSS @import 与外链 url(...)。
 */
export function sanitizeJarvisUiHtml(raw: string): SanitizeJarvisUiResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, reason: 'empty' };
  }
  if (utf8ByteLength(raw) > MAX_JARVIS_UI_HTML_BYTES) {
    return { ok: false, reason: 'exceeds_max_size' };
  }

  let cleaned = raw;
  let prev = '';
  // 循环剥离防止嵌套变形绕过（例如 <scr<script>ipt>）
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(DANGEROUS_PAIRED_TAG_RE, '')
      .replace(DANGEROUS_OPEN_OR_SELF_TAG_RE, '')
      .replace(INLINE_EVENT_ATTR_RE, '')
      .replace(DANGEROUS_URL_ATTR_RE, '')
      .replace(CSS_IMPORT_RE, '')
      .replace(CSS_EXTERNAL_OR_SCRIPT_URL_RE, 'url()');
  }

  cleaned = cleaned.trim();
  if (cleaned.length === 0) {
    return { ok: false, reason: 'empty_after_sanitize' };
  }

  return { ok: true, html: cleaned };
}

/**
 * 封装严格 CSP 与纯黑/纯白单色主题 CSS 变量的只读 HTML 文档壳。
 */
export function buildJarvisUiDocument(
  sanitizedHtml: string,
  scheme: 'light' | 'dark',
): string {
  const isDark = scheme === 'dark';
  const pageBg = isDark ? '#000000' : '#FFFFFF';
  const card = isDark ? '#141414' : '#F5F5F5';
  const card2 = isDark ? '#1C1C1E' : '#EFEFEF';
  const text = isDark ? '#FFFFFF' : '#000000';
  const muted = isDark ? '#8E8E93' : '#6E6E73';
  const border = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=3.0, user-scalable=yes" />',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;" />`,
    '<style>',
    `:root { --bg: transparent; --page-bg: ${pageBg}; --card: ${card}; --card-2: ${card2}; --text: ${text}; --muted: ${muted}; --border: ${border}; }`,
    '* { box-sizing: border-box; }',
    'html, body { margin: 0; padding: 0; width: 100%; background: transparent; color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; font-size: 14px; line-height: 1.5; -webkit-font-smoothing: antialiased; overflow-x: hidden; }',
    '#jarvis-ui-root { width: 100%; padding: 2px 0; }',
    'svg { max-width: 100%; height: auto; display: block; }',
    'table { width: 100%; border-collapse: collapse; }',
    '</style>',
    '</head>',
    '<body>',
    `<div id="jarvis-ui-root">${sanitizedHtml}</div>`,
    '</body>',
    '</html>',
  ].join('\n');
}

/**
 * 受控只读测高脚本：仅通过 injectedJavaScript 读取 scrollHeight 并回传。
 */
export const SANDBOX_MEASURE_HEIGHT_JS = `
(function() {
  function report() {
    try {
      var h = Math.max(
        document.documentElement ? document.documentElement.scrollHeight : 0,
        document.body ? document.body.scrollHeight : 0
      );
      if (window.ReactNativeWebView && h > 0) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jarvis-ui-height', height: h }));
      }
    } catch (e) {}
  }
  report();
  if (typeof ResizeObserver !== 'undefined' && document.body) {
    try {
      new ResizeObserver(report).observe(document.body);
    } catch (e) {}
  }
  setTimeout(report, 120);
})();
true;
`;
