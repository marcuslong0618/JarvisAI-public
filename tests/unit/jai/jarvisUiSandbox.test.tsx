import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockWebViewProps: Array<Record<string, unknown>> = [];

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    WebView: (props: Record<string, unknown>) => {
      mockWebViewProps.push(props);
      return React.createElement(View, { testID: props.testID ?? 'mock-webview' });
    },
  };
});

import {
  buildJarvisUiDocument,
  clampSandboxHeight,
  MAX_JARVIS_UI_HTML_BYTES,
  sanitizeJarvisUiHtml,
} from '@/components/viz/htmlSanitizer';
import {
  JarvisUiPendingPlaceholder,
  JarvisUiSandboxCard,
  shouldAllowSandboxRequest,
} from '@/components/viz/JarvisUiSandboxCard';
import { splitContentWithViz } from '@/components/viz/vizSchema';
import { MessageBubble } from '@/components/chat/MessageBubble';
import type { ChatMessage } from '@/types/chat';

describe('jarvis-ui htmlSanitizer & sandbox', () => {
  afterEach(() => {
    cleanup();
    mockWebViewProps.length = 0;
  });

  it('strips <script>, <iframe>, <object>, <embed>, <form>, <link>, on*= events, javascript: and external http(s) URLs', () => {
    const dirty = [
      '<div onclick="alert(1)" onload=evil() style="background:url(https://evil.com/a.png)">',
      '<style>@import url("https://evil.com/x.css"); .box { color: var(--text); }</style>',
      '<script>alert("xss")</script>',
      '<scr<script>ipt>alert(2)</script>',
      '<iframe src="https://evil.com"></iframe>',
      '<object data="https://evil.com/a.swf"></object>',
      '<embed src="https://evil.com/b.swf" />',
      '<form action="https://evil.com/steal"><input /></form>',
      '<link rel="stylesheet" href="https://evil.com/s.css" />',
      '<a href="javascript:alert(3)">bad link</a>',
      '<img src="https://tracker.com/pixel.png" onerror="fetch(1)" />',
      '<svg viewBox="0 0 100 40"><rect width="100" height="40" fill="var(--card)" /></svg>',
      '</div>',
    ].join('\n');

    const res = sanitizeJarvisUiHtml(dirty);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const lower = res.html.toLowerCase();
    expect(lower).not.toContain('<script');
    expect(lower).not.toContain('<iframe');
    expect(lower).not.toContain('<object');
    expect(lower).not.toContain('<embed');
    expect(lower).not.toContain('<form');
    expect(lower).not.toContain('<link');
    expect(lower).not.toContain('onclick=');
    expect(lower).not.toContain('onload=');
    expect(lower).not.toContain('onerror=');
    expect(lower).not.toContain('javascript:');
    expect(lower).not.toContain('https://');
    expect(lower).not.toContain('http://');
    expect(lower).not.toContain('@import');
    expect(res.html).toContain('<svg viewBox="0 0 100 40">');
    expect(res.html).toContain('bad link');
  });

  it('rejects html larger than 32KB safely', () => {
    const oversized = `<div>${'A'.repeat(MAX_JARVIS_UI_HTML_BYTES + 128)}</div>`;
    const res = sanitizeJarvisUiHtml(oversized);
    expect(res).toEqual({ ok: false, reason: 'exceeds_max_size' });
  });

  it('builds strict CSP and dark/light monochrome CSS variables', () => {
    const darkDoc = buildJarvisUiDocument('<div>hello</div>', 'dark');
    expect(darkDoc).toContain(
      "content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:;\"",
    );
    expect(darkDoc).toContain('--page-bg: #000000;');
    expect(darkDoc).toContain('--card: #141414;');
    expect(darkDoc).toContain('--text: #FFFFFF;');
    expect(darkDoc).not.toContain('<script');

    const lightDoc = buildJarvisUiDocument('<div>hello</div>', 'light');
    expect(lightDoc).toContain('--page-bg: #FFFFFF;');
    expect(lightDoc).toContain('--card: #F5F5F5;');
    expect(lightDoc).toContain('--text: #000000;');
  });

  it('clamps sandbox height within [60, 1200] and blocks non-about:blank navigation', () => {
    expect(clampSandboxHeight(12)).toBe(60);
    expect(clampSandboxHeight(320.2)).toBe(321);
    expect(clampSandboxHeight(5000)).toBe(1200);
    expect(clampSandboxHeight(Number.NaN)).toBe(180);

    expect(shouldAllowSandboxRequest('about:blank')).toBe(true);
    expect(shouldAllowSandboxRequest('https://example.com')).toBe(false);
    expect(shouldAllowSandboxRequest('javascript:alert(1)')).toBe(false);
  });

  it('parses streaming unclosed jarvis-ui without exposing raw HTML and coexists with jarvis-viz', () => {
    const streaming = '架构说明如下：\n\n```jarvis-ui\n<div class="box"><svg><rect';
    const pendingSegs = splitContentWithViz(streaming);
    expect(pendingSegs).toEqual([
      { kind: 'markdown', text: '架构说明如下：\n\n' },
      { kind: 'ui_pending' },
    ]);

    const mixed = [
      '先看指标：',
      '```jarvis-viz',
      '{"type":"metric_grid","title":"核心指标","items":[{"label":"DAU","value":"12.4K"}]}',
      '```',
      '再看架构：',
      '```jarvis-ui',
      '<div onclick="x()">架构图</div><script>evil()</script>',
      '```',
    ].join('\n');

    const mixedSegs = splitContentWithViz(mixed);
    expect(mixedSegs).toHaveLength(4);
    expect(mixedSegs[0]?.kind).toBe('markdown');
    expect(mixedSegs[1]?.kind).toBe('viz');
    expect(mixedSegs[2]?.kind).toBe('markdown');
    expect(mixedSegs[3]).toEqual({
      kind: 'ui',
      html: '<div>架构图</div>',
    });
  });

  it('renders pending placeholder for unclosed jarvis-ui in MessageBubble', async () => {
    const msg: ChatMessage = {
      id: 'msg-ui-pend',
      conversationId: 'conv-1',
      role: 'assistant',
      content: '正在绘制：\n```jarvis-ui\n<svg><circle',
      createdAt: 1000,
      updatedAt: 1000,
      isMock: false,
      status: 'streaming',
    };

    await render(<MessageBubble message={msg} onLongPress={() => undefined} />);
    expect(screen.getByTestId('jarvis-ui-pending')).toBeTruthy();
    expect(screen.getByText('正在生成视觉卡片…')).toBeTruthy();
    expect(screen.queryByText(/<svg/)).toBeNull();
  });

  it('renders JarvisUiPendingPlaceholder standalone', async () => {
    await render(<JarvisUiPendingPlaceholder />);
    expect(screen.getByTestId('jarvis-ui-pending')).toBeTruthy();
  });

  it('renders JarvisUiSandboxCard, updates height from WebView message, and opens fullscreen modal', async () => {
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { height: 852, width: 393, x: 0, y: 0 },
          insets: { bottom: 34, left: 0, right: 0, top: 59 },
        }}
      >
        <JarvisUiSandboxCard html="<div>Card</div>" />
      </SafeAreaProvider>,
    );
    expect(screen.getByTestId('jarvis-ui-sandbox-card')).toBeTruthy();
    expect(mockWebViewProps.length).toBeGreaterThan(0);

    const inlineWv = mockWebViewProps[0]!;
    const onMessage = inlineWv.onMessage as (e: { nativeEvent: { data: string } }) => void;
    await act(async () => {
      onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'jarvis-ui-height', height: 420 }) },
      });
    });

    await fireEvent.press(screen.getByTestId('jarvis-ui-fullscreen-btn'));
    expect(screen.getByTestId('jarvis-ui-fullscreen-modal')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('jarvis-ui-fullscreen-close'));
  });

  it('converts mermaid flowchart to escaped jarvis-ui HTML and handles unclosed mermaid / svg blocks', () => {
    const unclosedMermaid = '流程图：\n```mermaid\nflowchart TD\nA[手机] --> B[电脑';
    const pendingSegs = splitContentWithViz(unclosedMermaid);
    expect(pendingSegs[1]).toEqual({ kind: 'ui_pending' });

    const closedMermaid = [
      '```mermaid',
      'flowchart TD',
      'A[手机端 <script>alert(1)</script>] -->|请求| B[本地桌面端]',
      'B --> C[大模型 API]',
      '```',
    ].join('\n');
    const mermaidSegs = splitContentWithViz(closedMermaid);
    expect(mermaidSegs).toHaveLength(1);
    expect(mermaidSegs[0]?.kind).toBe('ui');
    if (mermaidSegs[0]?.kind === 'ui') {
      expect(mermaidSegs[0].html).toContain('手机端');
      expect(mermaidSegs[0].html).not.toContain('<script>');
      expect(mermaidSegs[0].html).toContain('本地桌面端');
      expect(mermaidSegs[0].html).toContain('请求');
    }

    const svgBlock = '```svg\n<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>\n```';
    const svgSegs = splitContentWithViz(svgBlock);
    expect(svgSegs).toHaveLength(1);
    expect(svgSegs[0]?.kind).toBe('ui');
  });
});
