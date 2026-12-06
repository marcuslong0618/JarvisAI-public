import { sanitizeJarvisUiHtml } from './htmlSanitizer';
import { mermaidToJarvisUiHtml } from './mermaidToHtml';

/**
 * JAI Generative UI：统一声明式可视化协议与流式安全解析器。
 *
 * 代码块标记：```jarvis-viz ... ```
 * 6 种支持类型：
 * - metric_grid
 * - bar_chart
 * - breakdown_bar
 * - comparison_table
 * - timeline_steps
 * - checklist
 */

export type VizTone = 'default' | 'accent' | 'good' | 'warn' | 'danger';

export interface MetricGridSpec {
  type: 'metric_grid';
  title: string;
  items: {
    label: string;
    value: string;
    subtext?: string;
    tone?: VizTone;
  }[];
}

export interface BarChartSpec {
  type: 'bar_chart';
  title: string;
  items: {
    label: string;
    value: number;
    unit?: string;
  }[];
}

export interface BreakdownBarSpec {
  type: 'breakdown_bar';
  title: string;
  segments: {
    label: string;
    value: number;
    color?: string;
  }[];
}

export interface ComparisonTableSpec {
  type: 'comparison_table';
  title: string;
  headers: string[];
  rows: string[][];
}

export interface TimelineStepsSpec {
  type: 'timeline_steps';
  title: string;
  steps: {
    title: string;
    detail?: string;
    badge?: string;
    done?: boolean;
  }[];
}

export interface ChecklistSpec {
  type: 'checklist';
  title: string;
  items: {
    id: string;
    text: string;
    checked?: boolean;
  }[];
}

export interface LineChartSpec {
  type: 'line_chart';
  title: string;
  points: {
    label: string;
    value: number;
  }[];
  unit?: string;
  trend?: 'up' | 'down' | 'neutral';
}

export interface KeyValueCardSpec {
  type: 'key_value_card';
  title: string;
  rows: {
    label: string;
    value: string;
    badge?: string;
  }[];
}

export type VizSpec =
  | MetricGridSpec
  | BarChartSpec
  | BreakdownBarSpec
  | ComparisonTableSpec
  | TimelineStepsSpec
  | ChecklistSpec
  | LineChartSpec
  | KeyValueCardSpec;

export type VizContentSegment =
  | { kind: 'markdown'; text: string }
  | { kind: 'viz'; spec: VizSpec }
  | { kind: 'viz_pending' }
  | { kind: 'ui'; html: string }
  | { kind: 'ui_pending' };

const VALID_TONES: ReadonlySet<string> = new Set([
  'default',
  'accent',
  'good',
  'warn',
  'danger',
]);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 严格校验并净化可视化 Spec；任何非法字段或结构都返回 null（静默降级）。
 */
export function validateVizSpec(raw: unknown): VizSpec | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (!isNonEmptyString(obj.type) || !isNonEmptyString(obj.title)) {
    return null;
  }
  const title = obj.title.trim();

  switch (obj.type) {
    case 'metric_grid': {
      if (!Array.isArray(obj.items) || obj.items.length === 0) return null;
      const items = obj.items
        .slice(0, 4)
        .map((item): MetricGridSpec['items'][number] | null => {
          if (typeof item !== 'object' || item === null) return null;
          const r = item as Record<string, unknown>;
          if (!isNonEmptyString(r.label) || (typeof r.value !== 'string' && typeof r.value !== 'number')) {
            return null;
          }
          const tone =
            typeof r.tone === 'string' && VALID_TONES.has(r.tone)
              ? (r.tone as VizTone)
              : undefined;
          return {
            label: r.label.trim(),
            value: String(r.value).trim(),
            ...(isNonEmptyString(r.subtext) ? { subtext: r.subtext.trim() } : {}),
            ...(tone !== undefined ? { tone } : {}),
          };
        })
        .filter((x): x is MetricGridSpec['items'][number] => x !== null);
      return items.length > 0 ? { type: 'metric_grid', title, items } : null;
    }

    case 'bar_chart': {
      if (!Array.isArray(obj.items) || obj.items.length === 0) return null;
      const items = obj.items
        .slice(0, 31)
        .map((item): BarChartSpec['items'][number] | null => {
          if (typeof item !== 'object' || item === null) return null;
          const r = item as Record<string, unknown>;
          if (!isNonEmptyString(r.label) || !isFiniteNumber(r.value) || r.value < 0) {
            return null;
          }
          return {
            label: r.label.trim(),
            value: r.value,
            ...(isNonEmptyString(r.unit) ? { unit: r.unit.trim() } : {}),
          };
        })
        .filter((x): x is BarChartSpec['items'][number] => x !== null);
      return items.length > 0 ? { type: 'bar_chart', title, items } : null;
    }

    case 'breakdown_bar': {
      if (!Array.isArray(obj.segments) || obj.segments.length === 0) return null;
      const segments = obj.segments
        .slice(0, 10)
        .map((seg): BreakdownBarSpec['segments'][number] | null => {
          if (typeof seg !== 'object' || seg === null) return null;
          const r = seg as Record<string, unknown>;
          if (!isNonEmptyString(r.label) || !isFiniteNumber(r.value) || r.value < 0) {
            return null;
          }
          return {
            label: r.label.trim(),
            value: r.value,
            ...(isNonEmptyString(r.color) ? { color: r.color.trim() } : {}),
          };
        })
        .filter((x): x is BreakdownBarSpec['segments'][number] => x !== null);
      return segments.length > 0 ? { type: 'breakdown_bar', title, segments } : null;
    }

    case 'comparison_table': {
      if (!Array.isArray(obj.headers) || obj.headers.length === 0 || !Array.isArray(obj.rows)) {
        return null;
      }
      const headers = obj.headers
        .map((h) => (typeof h === 'string' || typeof h === 'number' ? String(h).trim() : ''))
        .filter((h) => h.length > 0);
      if (headers.length === 0) return null;
      const rows = obj.rows
        .filter((row): row is unknown[] => Array.isArray(row))
        .map((row) =>
          headers.map((_, idx) => {
            const cell = row[idx];
            return cell === undefined || cell === null ? '' : String(cell).trim();
          }),
        );
      return { type: 'comparison_table', title, headers, rows };
    }

    case 'timeline_steps': {
      if (!Array.isArray(obj.steps) || obj.steps.length === 0) return null;
      const steps = obj.steps
        .slice(0, 12)
        .map((step): TimelineStepsSpec['steps'][number] | null => {
          if (typeof step !== 'object' || step === null) return null;
          const r = step as Record<string, unknown>;
          if (!isNonEmptyString(r.title)) return null;
          return {
            title: r.title.trim(),
            ...(isNonEmptyString(r.detail) ? { detail: r.detail.trim() } : {}),
            ...(isNonEmptyString(r.badge) ? { badge: r.badge.trim() } : {}),
            ...(typeof r.done === 'boolean' ? { done: r.done } : {}),
          };
        })
        .filter((x): x is TimelineStepsSpec['steps'][number] => x !== null);
      return steps.length > 0 ? { type: 'timeline_steps', title, steps } : null;
    }

    case 'checklist': {
      if (!Array.isArray(obj.items) || obj.items.length === 0) return null;
      const items = obj.items
        .slice(0, 20)
        .map((item, idx): ChecklistSpec['items'][number] | null => {
          if (typeof item !== 'object' || item === null) return null;
          const r = item as Record<string, unknown>;
          if (!isNonEmptyString(r.text)) return null;
          const id = isNonEmptyString(r.id) ? r.id.trim() : `item_${idx + 1}`;
          return {
            id,
            text: r.text.trim(),
            ...(typeof r.checked === 'boolean' ? { checked: r.checked } : {}),
          };
        })
        .filter((x): x is ChecklistSpec['items'][number] => x !== null);
      return items.length > 0 ? { type: 'checklist', title, items } : null;
    }

    case 'line_chart': {
      if (!Array.isArray(obj.points) || obj.points.length === 0) return null;
      const points = obj.points
        .slice(0, 31)
        .map((pt): LineChartSpec['points'][number] | null => {
          if (typeof pt !== 'object' || pt === null) return null;
          const r = pt as Record<string, unknown>;
          if (!isNonEmptyString(r.label) || !isFiniteNumber(r.value)) {
            return null;
          }
          return { label: r.label.trim(), value: r.value };
        })
        .filter((x): x is LineChartSpec['points'][number] => x !== null);
      if (points.length === 0) return null;
      const trend =
        obj.trend === 'up' || obj.trend === 'down' || obj.trend === 'neutral'
          ? obj.trend
          : undefined;
      return {
        type: 'line_chart',
        title,
        points,
        ...(isNonEmptyString(obj.unit) ? { unit: obj.unit.trim() } : {}),
        ...(trend !== undefined ? { trend } : {}),
      };
    }

    case 'key_value_card': {
      if (!Array.isArray(obj.rows) || obj.rows.length === 0) return null;
      const rows = obj.rows
        .slice(0, 16)
        .map((row): KeyValueCardSpec['rows'][number] | null => {
          if (typeof row !== 'object' || row === null) return null;
          const r = row as Record<string, unknown>;
          if (!isNonEmptyString(r.label) || (typeof r.value !== 'string' && typeof r.value !== 'number')) {
            return null;
          }
          return {
            label: r.label.trim(),
            value: String(r.value).trim(),
            ...(isNonEmptyString(r.badge) ? { badge: r.badge.trim() } : {}),
          };
        })
        .filter((x): x is KeyValueCardSpec['rows'][number] => x !== null);
      return rows.length > 0 ? { type: 'key_value_card', title, rows } : null;
    }

    default:
      return null;
  }
}

const VIZ_OPEN_TAG = '```jarvis-viz';
const UI_OPEN_TAG = '```jarvis-ui';
const MERMAID_OPEN_TAG = '```mermaid';
const SVG_OPEN_TAG = '```svg';

/**
 * 流式安全拆分正文与 ```jarvis-viz``` / ```jarvis-ui``` / ```mermaid``` / ```svg``` 块：
 * - 遇到未闭合块时分别返回 viz_pending / ui_pending，绝不露出半截 JSON 或源码；
 * - ```mermaid 离线自动转为单色 HTML 卡片并经安全清洗；
 * - 闭合后严格校验/清洗，非法或超限时静默降级（mermaid 解析失败保留原 Markdown 代码块）。
 */
export function splitContentWithViz(content: string): VizContentSegment[] {
  const segments: VizContentSegment[] = [];
  let cursor = 0;

  const candidates: ReadonlyArray<{ kind: 'viz' | 'ui' | 'mermaid' | 'svg'; tag: string }> = [
    { kind: 'viz', tag: VIZ_OPEN_TAG },
    { kind: 'ui', tag: UI_OPEN_TAG },
    { kind: 'mermaid', tag: MERMAID_OPEN_TAG },
    { kind: 'svg', tag: SVG_OPEN_TAG },
  ];

  while (cursor < content.length) {
    let startIdx = -1;
    let tagKind: 'viz' | 'ui' | 'mermaid' | 'svg' = 'viz';
    let openTag = VIZ_OPEN_TAG;

    for (const candidate of candidates) {
      const idx = content.indexOf(candidate.tag, cursor);
      if (idx >= 0 && (startIdx < 0 || idx < startIdx)) {
        startIdx = idx;
        tagKind = candidate.kind;
        openTag = candidate.tag;
      }
    }

    if (startIdx < 0) {
      const tail = content.slice(cursor);
      if (tail.trim().length > 0) {
        segments.push({ kind: 'markdown', text: tail });
      }
      break;
    }

    const afterTag = content.slice(startIdx + openTag.length);
    const beforeText = content.slice(cursor, startIdx);
    if (beforeText.trim().length > 0) {
      segments.push({ kind: 'markdown', text: beforeText });
    }

    const closeOffset = afterTag.indexOf('\n```');
    const inlineCloseOffset = closeOffset >= 0 ? closeOffset : afterTag.indexOf('```');
    if (inlineCloseOffset < 0) {
      segments.push({ kind: tagKind === 'viz' ? 'viz_pending' : 'ui_pending' });
      break;
    }

    const rawBody = afterTag.slice(0, inlineCloseOffset).trim();
    const fenceEndInAfter =
      closeOffset >= 0 ? closeOffset + 4 : inlineCloseOffset + 3;
    const rawFenceBlock = content.slice(
      startIdx,
      startIdx + openTag.length + fenceEndInAfter,
    );
    cursor = startIdx + openTag.length + fenceEndInAfter;

    if (tagKind === 'viz') {
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        const spec = validateVizSpec(parsed);
        if (spec !== null) {
          segments.push({ kind: 'viz', spec });
        }
      } catch {
        // 损坏的 JSON 静默降级忽略
      }
    } else if (tagKind === 'mermaid') {
      const htmlFromMermaid = mermaidToJarvisUiHtml(rawBody);
      if (htmlFromMermaid !== null) {
        const sanitized = sanitizeJarvisUiHtml(htmlFromMermaid);
        if (sanitized.ok) {
          segments.push({ kind: 'ui', html: sanitized.html });
          continue;
        }
      }
      segments.push({ kind: 'markdown', text: rawFenceBlock });
    } else {
      const sanitized = sanitizeJarvisUiHtml(rawBody);
      if (sanitized.ok) {
        segments.push({ kind: 'ui', html: sanitized.html });
      }
    }
  }

  return segments;
}
