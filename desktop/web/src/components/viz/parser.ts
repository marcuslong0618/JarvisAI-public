/**
 * Message content parser supporting markdown text, fenced code blocks,
 * ``jarvis-viz`` JSON blocks, ``jarvis-ui`` HTML blocks, and streaming skeletons.
 */

export type MessageSegment =
  | { kind: "markdown"; text: string }
  | { kind: "code"; lang: string; code: string; streaming?: boolean }
  | { kind: "viz"; raw: string; data: Record<string, unknown> | null; streaming?: boolean }
  | { kind: "ui"; html: string; streaming?: boolean };

const FENCE_OPEN_RE = /^```([A-Za-z0-9_-]*)\s*$/;

export function parseMessageContent(content: string): MessageSegment[] {
  const text = String(content ?? "");
  if (!text) return [];

  const lines = text.split("\n");
  const segments: MessageSegment[] = [];
  let mdBuffer: string[] = [];

  let inFence = false;
  let fenceLang = "";
  let fenceLines: string[] = [];

  const flushMarkdown = () => {
    const joined = mdBuffer.join("\n").trim();
    if (joined) {
      segments.push({ kind: "markdown", text: joined });
    }
    mdBuffer = [];
  };

  const pushFence = (streaming: boolean) => {
    const body = fenceLines.join("\n");
    const lang = fenceLang.toLowerCase();
    if (lang === "jarvis-viz") {
      let parsed: Record<string, unknown> | null = null;
      if (!streaming) {
        try {
          const obj = JSON.parse(body);
          if (obj && typeof obj === "object" && !Array.isArray(obj)) {
            parsed = obj as Record<string, unknown>;
          }
        } catch {
          parsed = null;
        }
      }
      segments.push({ kind: "viz", raw: body, data: parsed, streaming });
    } else if (lang === "jarvis-ui") {
      segments.push({ kind: "ui", html: body, streaming });
    } else {
      segments.push({ kind: "code", lang: fenceLang || "text", code: body, streaming });
    }
  };

  for (const line of lines) {
    if (!inFence) {
      const openMatch = line.match(FENCE_OPEN_RE);
      if (openMatch) {
        flushMarkdown();
        inFence = true;
        fenceLang = openMatch[1] || "";
        fenceLines = [];
      } else {
        mdBuffer.push(line);
      }
    } else if (line.trim() === "```") {
      pushFence(false);
      inFence = false;
      fenceLang = "";
      fenceLines = [];
    } else {
      fenceLines.push(line);
    }
  }

  if (inFence) {
    pushFence(true);
  } else {
    flushMarkdown();
  }

  return segments;
}
