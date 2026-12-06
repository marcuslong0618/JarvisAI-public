import { useState } from "react";

interface VizProps {
  data: Record<string, unknown> | null;
  raw: string;
  streaming?: boolean;
}

type AnyRec = Record<string, unknown>;

function asArray(val: unknown): AnyRec[] {
  return Array.isArray(val) ? (val.filter((x) => x && typeof x === "object") as AnyRec[]) : [];
}

function asStr(val: unknown, fallback = ""): string {
  return val === null || val === undefined ? fallback : String(val);
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export default function JarvisVizBlock({ data, raw, streaming }: VizProps) {
  if (streaming) {
    return (
      <div className="viz-card viz-skeleton" aria-busy="true">
        <div className="skeleton-line" style={{ width: "38%" }} />
        <div className="skeleton-line" style={{ width: "86%" }} />
        <div className="skeleton-line" style={{ width: "64%" }} />
      </div>
    );
  }

  if (!data) {
    return (
      <pre className="code-block">
        <div className="code-head">
          <span>jarvis-viz</span>
        </div>
        <code>{raw}</code>
      </pre>
    );
  }

  const kind = asStr(data.type || data.kind).toLowerCase();
  const title = asStr(data.title);
  const subtitle = asStr(data.subtitle);

  return (
    <div className="viz-card">
      {(title || subtitle) && (
        <div className="viz-head">
          {title && <div className="viz-title">{title}</div>}
          {subtitle && <div className="viz-subtitle">{subtitle}</div>}
        </div>
      )}
      {renderVizBody(kind, data)}
    </div>
  );
}

function renderVizBody(kind: string, data: AnyRec) {
  switch (kind) {
    case "metric_grid":
      return <MetricGrid items={asArray(data.items ?? data.metrics)} />;
    case "bar_chart":
      return <BarChart items={asArray(data.items ?? data.data)} unit={asStr(data.unit)} />;
    case "line_chart":
      return <LineChart points={asArray(data.points ?? data.data)} unit={asStr(data.unit)} />;
    case "breakdown_bar":
      return <BreakdownBar items={asArray(data.items ?? data.segments)} />;
    case "comparison_table":
      return (
        <ComparisonTable
          columns={(Array.isArray(data.columns) ? data.columns : []).map((c) => asStr(c))}
          rows={Array.isArray(data.rows) ? data.rows : []}
        />
      );
    case "timeline_steps":
      return <TimelineSteps steps={asArray(data.steps ?? data.items)} />;
    case "checklist":
      return <InteractiveChecklist items={asArray(data.items)} />;
    case "key_value_card":
      return <KeyValueCard items={asArray(data.items ?? data.pairs)} />;
    default:
      return <pre className="viz-fallback">{JSON.stringify(data, null, 2)}</pre>;
  }
}

function MetricGrid({ items }: { items: AnyRec[] }) {
  return (
    <div className="viz-metric-grid">
      {items.map((item, idx) => (
        <div key={idx} className="viz-metric-item">
          <div className="viz-metric-label">{asStr(item.label || item.name)}</div>
          <div className="viz-metric-value">{asStr(item.value, "—")}</div>
          {Boolean(item.delta || item.sub) && (
            <div className="viz-metric-sub">{asStr(item.delta || item.sub)}</div>
          )}
        </div>
      ))}
    </div>
  );
}

function BarChart({ items, unit }: { items: AnyRec[]; unit: string }) {
  const max = Math.max(...items.map((i) => Math.abs(asNum(i.value))), 0.0001);
  return (
    <div className="viz-bars">
      {items.map((item, idx) => {
        const val = asNum(item.value);
        const pct = Math.max(2, Math.min(100, (Math.abs(val) / max) * 100));
        return (
          <div key={idx} className="viz-bar-row">
            <span className="viz-bar-label">{asStr(item.label || item.name)}</span>
            <div className="viz-bar-track">
              <div className="viz-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="viz-bar-val">
              {asStr(item.display || item.value)}
              {unit ? ` ${unit}` : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function LineChart({ points, unit }: { points: AnyRec[]; unit: string }) {
  if (points.length === 0) return <div className="viz-empty">暂无折线数据</div>;
  const w = 520;
  const h = 150;
  const padX = 16;
  const padY = 16;
  const vals = points.map((p) => asNum(p.value ?? p.y));
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = maxV - minV || 1;

  const coords = points.map((p, i) => {
    const x =
      points.length === 1
        ? w / 2
        : padX + (i / (points.length - 1)) * (w - padX * 2);
    const y = padY + (1 - (asNum(p.value ?? p.y) - minV) / span) * (h - padY * 2);
    return { x, y, label: asStr(p.label ?? p.x), val: asNum(p.value ?? p.y) };
  });

  // 平滑三次贝塞尔路径
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  const areaD = `${d} L ${coords[coords.length - 1].x.toFixed(1)} ${(h - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(h - padY).toFixed(1)} Z`;

  return (
    <div className="viz-line-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="viz-line-svg" role="img" aria-label="折线图">
        <defs>
          <linearGradient id="vizAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaD} fill="url(#vizAreaGrad)" />
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        {coords.map((pt, idx) => (
          <circle key={idx} cx={pt.x} cy={pt.y} r="3" fill="currentColor">
            <title>{`${pt.label}: ${pt.val}${unit ? ` ${unit}` : ""}`}</title>
          </circle>
        ))}
      </svg>
      <div className="viz-line-axis">
        <span>{coords[0].label}</span>
        <span>
          最小 {minV} · 最大 {maxV}
          {unit ? ` ${unit}` : ""}
        </span>
        <span>{coords[coords.length - 1].label}</span>
      </div>
    </div>
  );
}

function BreakdownBar({ items }: { items: AnyRec[] }) {
  const total = items.reduce((sum, i) => sum + Math.max(0, asNum(i.value)), 0) || 1;
  return (
    <div className="viz-breakdown">
      <div className="viz-breakdown-track">
        {items.map((item, idx) => {
          const pct = (Math.max(0, asNum(item.value)) / total) * 100;
          const opacity = Math.max(0.2, 1 - idx * 0.18);
          return (
            <div
              key={idx}
              className="viz-breakdown-seg"
              style={{ width: `${pct}%`, opacity }}
              title={`${asStr(item.label)}: ${asStr(item.value)}`}
            />
          );
        })}
      </div>
      <div className="viz-breakdown-legend">
        {items.map((item, idx) => (
          <span key={idx} className="viz-legend-item">
            <span className="viz-legend-dot" style={{ opacity: Math.max(0.2, 1 - idx * 0.18) }} />
            <span>{asStr(item.label || item.name)}</span>
            <span className="mono">{asStr(item.display || item.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function ComparisonTable({ columns, rows }: { columns: string[]; rows: unknown[] }) {
  return (
    <div className="viz-table-wrap">
      <table className="viz-table">
        {columns.length > 0 && (
          <thead>
            <tr>
              {columns.map((col, idx) => (
                <th key={idx}>{col}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, rIdx) => {
            const cells = Array.isArray(row)
              ? row
              : row && typeof row === "object"
                ? columns.map((c) => (row as AnyRec)[c])
                : [row];
            return (
              <tr key={rIdx}>
                {cells.map((cell, cIdx) => (
                  <td key={cIdx}>{asStr(cell)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TimelineSteps({ steps }: { steps: AnyRec[] }) {
  return (
    <div className="viz-timeline">
      {steps.map((step, idx) => (
        <div key={idx} className="viz-timeline-row">
          <div className={`viz-timeline-dot ${asStr(step.status) === "done" ? "is-done" : ""}`} />
          <div className="viz-timeline-body">
            <div className="viz-timeline-title">{asStr(step.title || step.label)}</div>
            {Boolean(step.detail || step.time) && (
              <div className="viz-timeline-sub">{asStr(step.detail || step.time)}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function InteractiveChecklist({ items }: { items: AnyRec[] }) {
  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() => {
    const init: Record<number, boolean> = {};
    items.forEach((it, idx) => {
      init[idx] = Boolean(it.done ?? it.checked);
    });
    return init;
  });

  return (
    <div className="viz-checklist">
      {items.map((item, idx) => {
        const checked = Boolean(checkedMap[idx]);
        return (
          <label key={idx} className={`viz-check-row ${checked ? "is-checked" : ""}`}>
            <input
              type="checkbox"
              checked={checked}
              onChange={() => setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))}
            />
            <span>{asStr(item.label || item.text || item.title)}</span>
          </label>
        );
      })}
    </div>
  );
}

function KeyValueCard({ items }: { items: AnyRec[] }) {
  return (
    <div className="viz-kv-grid">
      {items.map((item, idx) => (
        <div key={idx} className="viz-kv-row">
          <span className="viz-kv-key">{asStr(item.key || item.label)}</span>
          <span className="viz-kv-val">{asStr(item.value)}</span>
        </div>
      ))}
    </div>
  );
}
