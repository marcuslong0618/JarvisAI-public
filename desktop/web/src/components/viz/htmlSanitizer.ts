/**
 * Static HTML/SVG sanitizer for ``jarvis-ui`` cards.
 *
 * Pure string-level sanitizer (works in both browser and Node tests without DOM).
 * Strips scripts, active embeds, event handlers (`on*=`), `javascript:` URIs,
 * external resource URLs (`http://`, `https://`, `//`), and `url(...)` in CSS.
 * Only `data:image/*` inline images are preserved.
 */

const DANGEROUS_PAIRED_TAGS_RE =
  /<\s*(script|iframe|frame|frameset|object|embed|applet|form|noscript|base|meta|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGEROUS_SINGLE_TAGS_RE =
  /<\s*\/?\s*(script|iframe|frame|frameset|object|embed|applet|form|noscript|base|meta|link)\b[^>]*\/?\s*>/gi;

const EVENT_ATTR_QUOTED_RE = /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const EVENT_ATTR_BARE_RE = /\s+on[a-z0-9_-]+(?=\s|>|\/)/gi;
const SRCDOC_ATTR_RE = /\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

const ATTR_URL_RE =
  /\b(href|src|action|formaction|poster|xlink:href)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi;

const CSS_EXTERNAL_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
const CSS_EXPRESSION_RE = /expression\s*\([^)]*\)/gi;
const CSS_IMPORT_RE = /@import\b[^;]*;?/gi;

function isSafeDataImage(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed.startsWith("data:image/")) return false;
  if (trimmed.startsWith("data:image/svg+xml")) {
    // 禁止 SVG data URI 夹带 script
    return !trimmed.includes("<script") && !trimmed.includes("onload");
  }
  return true;
}

export function sanitizeJarvisHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  let out = String(rawHtml);

  // 1. 移除危险标签（成对 + 自闭合）
  out = out.replace(DANGEROUS_PAIRED_TAGS_RE, "");
  out = out.replace(DANGEROUS_SINGLE_TAGS_RE, "");

  // 2. 移除所有 on* 事件属性与 srcdoc
  out = out.replace(EVENT_ATTR_QUOTED_RE, "");
  out = out.replace(EVENT_ATTR_BARE_RE, "");
  out = out.replace(SRCDOC_ATTR_RE, "");

  // 3. 过滤属性中的外链与危险协议（仅保留 #锚点 或 data:image/*）
  out = out.replace(ATTR_URL_RE, (_full, attr: string, _rawVal: string, dq?: string, sq?: string, bare?: string) => {
    const val = (dq ?? sq ?? bare ?? "").trim();
    if (!val || val.startsWith("#")) {
      return `${attr}="${val}"`;
    }
    if (isSafeDataImage(val)) {
      return `${attr}="${val}"`;
    }
    return `${attr}="about:blank"`;
  });

  // 4. 清理 CSS 中的 @import、expression() 与外链 url(...)
  out = out.replace(CSS_IMPORT_RE, "");
  out = out.replace(CSS_EXPRESSION_RE, "");
  out = out.replace(CSS_EXTERNAL_URL_RE, (_full, dq?: string, sq?: string, bare?: string) => {
    const val = (dq ?? sq ?? bare ?? "").trim();
    if (isSafeDataImage(val)) {
      return `url("${val}")`;
    }
    return "none";
  });

  // 5. 兜底剥离残留 javascript: / vbscript:
  out = out.replace(/(?:javascript|vbscript|data:text\/html)\s*:/gi, "blocked:");

  return out.trim();
}

export const JARVIS_UI_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none'; connect-src 'none';";
