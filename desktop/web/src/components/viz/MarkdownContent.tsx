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

function MarkdownBlock({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="md-flow">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;
        const lines = trimmed.split("\n");

        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          return (
            <ul key={bIdx} className="md-list">
              {lines.map((l, lIdx) => (
                <li key={lIdx}>{renderInline(l.replace(/^\s*[-*]\s+/, ""))}</li>
              ))}
            </ul>
          );
        }

        if (lines[0].startsWith("### ")) {
          return <h4 key={bIdx} className="md-h4">{renderInline(lines[0].slice(4))}</h4>;
        }
        if (lines[0].startsWith("## ")) {
          return <h3 key={bIdx} className="md-h3">{renderInline(lines[0].slice(3))}</h3>;
        }
        if (lines[0].startsWith("# ")) {
          return <h2 key={bIdx} className="md-h2">{renderInline(lines[0].slice(2))}</h2>;
        }

        return (
          <p key={bIdx} className="md-p">
            {lines.map((line, lIdx) => (
              <span key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInline(line)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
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
