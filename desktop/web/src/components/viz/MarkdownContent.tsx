import { useState, type ReactNode } from "react";
import JarvisUiCard from "./JarvisUiCard";
import JarvisVizBlock from "./JarvisVizBlock";
import { parseMessageContent } from "./parser";

interface MarkdownContentProps {
  content: string;
  theme?: "dark" | "light";
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <code key={key++} className="inline">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(<strong key={key++}>{tok.slice(2, -2)}</strong>);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

type TableAlign = "left" | "center" | "right";

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !/^:?-{3,}:?$/.test(trimmed)) {
    return false;
  }
  const stripped = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  const cells = stripped.split("|");
  if (cells.length === 0) return false;
  return cells.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell));
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(separatorLine: string): TableAlign[] {
  return splitTableRow(separatorLine).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function renderInlineLines(lines: string[], keyPrefix: string): ReactNode {
  return (
    <p key={keyPrefix} className="md-p">
      {lines.map((line, lIdx) => (
        <span key={lIdx}>
          {lIdx > 0 && <br />}
          {renderInline(line)}
        </span>
      ))}
    </p>
  );
}

function MarkdownBlock({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const nodes: ReactNode[] = [];

  blocks.forEach((block, bIdx) => {
    const trimmed = block.trim();
    if (!trimmed) return;
    const lines = trimmed.split("\n");

    let i = 0;
    let partIdx = 0;
    let paraLines: string[] = [];

    const flushPara = () => {
      if (paraLines.length === 0) return;
      nodes.push(renderInlineLines(paraLines, `${bIdx}-p-${partIdx++}`));
      paraLines = [];
    };

    while (i < lines.length) {
      const line = lines[i];

      // Table detection: header line with '|' followed by separator line
      if (
        i + 1 < lines.length &&
        line.includes("|") &&
        isTableSeparatorLine(lines[i + 1])
      ) {
        flushPara();
        const headers = splitTableRow(line);
        const aligns = parseTableAlignments(lines[i + 1]);
        i += 2;
        const bodyRows: string[][] = [];
        while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }
        const colCount = Math.max(headers.length, aligns.length);
        nodes.push(
          <div key={`${bIdx}-tbl-${partIdx++}`} className="viz-table-wrap md-table-wrap">
            <table className="viz-table md-table">
              <thead>
                <tr>
                  {Array.from({ length: colCount }).map((_, cIdx) => (
                    <th key={cIdx} style={{ textAlign: aligns[cIdx] ?? "left" }}>
                      {renderInline(headers[cIdx] ?? "")}
                    </th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {Array.from({ length: colCount }).map((_, cIdx) => (
                        <td key={cIdx} style={{ textAlign: aligns[cIdx] ?? "left" }}>
                          {renderInline(row[cIdx] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>,
        );
        continue;
      }

      // Unordered list run
      if (/^\s*[-*]\s+/.test(line)) {
        flushPara();
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
          i++;
        }
        nodes.push(
          <ul key={`${bIdx}-ul-${partIdx++}`} className="md-list">
            {items.map((item, lIdx) => (
              <li key={lIdx}>{renderInline(item)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      // Headings
      if (line.startsWith("### ")) {
        flushPara();
        nodes.push(<h4 key={`${bIdx}-h4-${partIdx++}`} className="md-h4">{renderInline(line.slice(4))}</h4>);
        i++;
        continue;
      }
      if (line.startsWith("## ")) {
        flushPara();
        nodes.push(<h3 key={`${bIdx}-h3-${partIdx++}`} className="md-h3">{renderInline(line.slice(3))}</h3>);
        i++;
        continue;
      }
      if (line.startsWith("# ")) {
        flushPara();
        nodes.push(<h2 key={`${bIdx}-h2-${partIdx++}`} className="md-h2">{renderInline(line.slice(2))}</h2>);
        i++;
        continue;
      }

      paraLines.push(line);
      i++;
    }

    flushPara();
  });

  return <div className="md-flow">{nodes}</div>;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore clipboard error */
    }
  };

  return (
    <div className="code-block">
      <div className="code-head">
        <span>{lang || "text"}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy()}>
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function MarkdownContent({ content, theme = "dark" }: MarkdownContentProps) {
  const segments = parseMessageContent(content);
  return (
    <div className="md-root">
      {segments.map((seg, idx) => {
        if (seg.kind === "markdown") return <MarkdownBlock key={idx} text={seg.text} />;
        if (seg.kind === "code") return <CodeBlock key={idx} lang={seg.lang} code={seg.code} />;
        if (seg.kind === "viz") {
          return <JarvisVizBlock key={idx} data={seg.data} raw={seg.raw} streaming={seg.streaming} />;
        }
        return <JarvisUiCard key={idx} html={seg.html} streaming={seg.streaming} theme={theme} />;
      })}
    </div>
  );
}
