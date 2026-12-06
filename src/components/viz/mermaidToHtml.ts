/**
 * 零外链离线 Mermaid 流程图 → 纯黑/纯白单色 HTML 卡片转换器。
 *
 * 100% 纯 TypeScript，不依赖任何外部 CDN 或 <script>，
 * 对所有节点文本与连线标签做严格 HTML 转义。
 */

interface MermaidNode {
  id: string;
  label: string;
}

interface MermaidEdge {
  from: string;
  to: string;
  label?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseNodeToken(
  token: string,
  nodes: Map<string, MermaidNode>,
): string | null {
  const clean = token.trim();
  if (clean.length === 0) return null;

  // 支持 A[label], A([label]), A((label)), A{label}, A(label), A["label"]
  const shapePatterns = [
    /^([A-Za-z0-9_.-]+)\s*\(\[([\s\S]+)\]\)$/,
    /^([A-Za-z0-9_.-]+)\s*\(\(([\s\S]+)\)\)$/,
    /^([A-Za-z0-9_.-]+)\s*\[([\s\S]+)\]$/,
    /^([A-Za-z0-9_.-]+)\s*\{([\s\S]+)\}$/,
    /^([A-Za-z0-9_.-]+)\s*\(([\s\S]+)\)$/,
  ];

  for (const pattern of shapePatterns) {
    const match = clean.match(pattern);
    if (match) {
      const id = match[1]!;
      const label = stripQuotes(match[2]!);
      if (label.length > 0) {
        nodes.set(id, { id, label });
      }
      return id;
    }
  }

  const idMatch = clean.match(/^([A-Za-z0-9_.-]+)$/);
  if (idMatch) {
    const id = idMatch[1]!;
    if (!nodes.has(id)) {
      nodes.set(id, { id, label: id });
    }
    return id;
  }

  return null;
}

/**
 * 将 Mermaid flowchart / graph 源码离线转换为自适应单色 HTML 卡片。
 * 无法解析出任何有效节点时返回 null，交由调用方安全降级。
 */
export function mermaidToJarvisUiHtml(raw: string): string | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith('%%') &&
        !/^(flowchart|graph|subgraph|end|style|classDef|class|linkStyle|direction)\b/i.test(
          line,
        ),
    );

  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];

  for (const line of lines) {
    // 移除末尾分号
    const stmt = line.replace(/;+$/, '').trim();

    // 1. A -->|label| B 或 A -.->|label| B 或 A ==>|label| B
    const pipeEdgeMatch = stmt.match(
      /^(.+?)\s*(?:-->|-.->|==>|---)\s*\|([^|]+)\|\s*(.+)$/,
    );
    if (pipeEdgeMatch) {
      const fromId = parseNodeToken(pipeEdgeMatch[1]!, nodes);
      const label = stripQuotes(pipeEdgeMatch[2]!);
      const toId = parseNodeToken(pipeEdgeMatch[3]!, nodes);
      if (fromId && toId) {
        edges.push({ from: fromId, to: toId, label });
      }
      continue;
    }

    // 2. A -- label --> B
    const textEdgeMatch = stmt.match(/^(.+?)\s*--\s*([^>-]+?)\s*-->\s*(.+)$/);
    if (textEdgeMatch) {
      const fromId = parseNodeToken(textEdgeMatch[1]!, nodes);
      const label = stripQuotes(textEdgeMatch[2]!);
      const toId = parseNodeToken(textEdgeMatch[3]!, nodes);
      if (fromId && toId) {
        edges.push({ from: fromId, to: toId, label });
      }
      continue;
    }

    // 3. 链式或普通边 A --> B --> C
    if (/(?:-->|-.->|==>|---)/.test(stmt)) {
      const parts = stmt.split(/\s*(?:-->|-.->|==>|---)\s*/);
      let prevId: string | null = null;
      for (const part of parts) {
        const currentId = parseNodeToken(part, nodes);
        if (prevId && currentId) {
          edges.push({ from: prevId, to: currentId });
        }
        prevId = currentId;
      }
      continue;
    }

    // 4. 独立节点声明
    parseNodeToken(stmt, nodes);
  }

  if (nodes.size === 0) {
    return null;
  }

  // 计算 BFS 拓扑层级
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodes.keys()) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const edge of edges) {
    if (nodes.has(edge.from) && nodes.has(edge.to) && edge.from !== edge.to) {
      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
  }

  const levelMap = new Map<string, number>();
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      levelMap.set(id, 0);
      queue.push(id);
    }
  }
  if (queue.length === 0) {
    const first = nodes.keys().next().value as string;
    levelMap.set(first, 0);
    queue.push(first);
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    const currLevel = levelMap.get(curr) ?? 0;
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      const prevLevel = levelMap.get(next) ?? 0;
      levelMap.set(next, Math.max(prevLevel, currLevel + 1));
      if (nextDeg <= 0 && !queue.includes(next)) {
        queue.push(next);
      }
    }
  }
  for (const id of nodes.keys()) {
    if (!levelMap.has(id)) {
      levelMap.set(id, 0);
    }
  }

  const layers = new Map<number, MermaidNode[]>();
  for (const node of nodes.values()) {
    const lvl = levelMap.get(node.id) ?? 0;
    const list = layers.get(lvl) ?? [];
    list.push(node);
    layers.set(lvl, list);
  }

  const sortedLevels = [...layers.keys()].sort((a, b) => a - b);
  const layerHtmlBlocks = sortedLevels.map((lvl, idx) => {
    const layerNodes = layers.get(lvl) ?? [];
    const cardsHtml = layerNodes
      .map(
        (n) =>
          `<div style="flex:1;min-width:110px;background:var(--card-2);border:1px solid var(--border);border-radius:10px;padding:10px 12px;text-align:center;color:var(--text);font-size:13px;font-weight:500;line-height:1.4;">${escapeHtml(
            n.label,
          )}</div>`,
      )
      .join('');

    const outgoingFromLayer = edges.filter((e) =>
      layerNodes.some((n) => n.id === e.from),
    );
    const edgeLabels = outgoingFromLayer
      .map((e) => e.label)
      .filter((l): l is string => typeof l === 'string' && l.length > 0);
    const hasNextLayer = idx < sortedLevels.length - 1;
    const connectorHtml = hasNextLayer
      ? `<div style="display:flex;flex-direction:column;align-items:center;padding:6px 0;color:var(--muted);font-size:11.5px;">${
          edgeLabels.length > 0
            ? `<span style="padding:2px 8px;border-radius:999px;border:1px solid var(--border);background:var(--card);margin-bottom:2px;">${escapeHtml(
                [...new Set(edgeLabels)].join(' · '),
              )}</span>`
            : ''
        }<span>↓</span></div>`
      : '';

    return `<div style="display:flex;flex-wrap:wrap;gap:8px;">${cardsHtml}</div>${connectorHtml}`;
  });

  const extraEdgesHtml =
    edges.length > 0
      ? `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:4px;">${edges
          .slice(0, 8)
          .map((e) => {
            const fromLabel = nodes.get(e.from)?.label ?? e.from;
            const toLabel = nodes.get(e.to)?.label ?? e.to;
            const labelPart = e.label ? `（${escapeHtml(e.label)}）` : '';
            return `<div style="font-size:12px;color:var(--muted);line-height:1.4;">${escapeHtml(
              fromLabel,
            )} → ${escapeHtml(toLabel)}${labelPart}</div>`;
          })
          .join('')}</div>`
      : '';

  return `<div style="background:var(--card);border:1px solid var(--border);border-radius:14px;padding:12px;">${layerHtmlBlocks.join(
    '',
  )}${extraEdgesHtml}</div>`;
}
