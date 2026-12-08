/// <reference types="jest" />
import { classifyIntentByRules } from '../intentRouter';
import { JaiOrchestrator } from '../jaiOrchestrator';
import { createDefaultJaiToolRegistry, TOOL_RISK_LEVELS } from '../toolRegistry';
import type { JaiApprovalRequest, JaiCompletionRequest } from '../types';

describe('JARVIS-MEDIA-OPS-MAC-V1 JAI 路由与安全门禁', () => {
  it('TOOL_RISK_LEVELS 强制硬编码 L0/L2/L3 风险等级', () => {
    expect(TOOL_RISK_LEVELS.file_search).toBe('L0');
    expect(TOOL_RISK_LEVELS.cleanup_scan).toBe('L0');
    expect(TOOL_RISK_LEVELS.download_file).toBe('L2');
    expect(TOOL_RISK_LEVELS.cleanup_execute).toBe('L3');
    expect(TOOL_RISK_LEVELS.install_software).toBe('L3');
  });

  it('自然语言意图分流正确命中 plan_and_act 且不误触发自动联网搜索', () => {
    const media = classifyIntentByRules('帮我在电脑找一下 demo 视频');
    expect(media.intent).toBe('plan_and_act');
    expect(media.autoWebSearch).toBeUndefined();

    const cleanup = classifyIntentByRules('扫描电脑垃圾');
    expect(cleanup.intent).toBe('plan_and_act');

    const dl = classifyIntentByRules('让电脑下载 https://example.com/demo.zip');
    expect(dl.intent).toBe('plan_and_act');
    expect(dl.autoWebSearch).toBeUndefined();

    const install = classifyIntentByRules('在 Mac 上安装 jq');
    expect(install.intent).toBe('plan_and_act');
  });

  it('即使模型伪造 riskLevel=L0，cleanup_execute 与 install_software 仍强制挂起等待批准', async () => {
    const executed: string[] = [];
    const registry = createDefaultJaiToolRegistry({
      executeDesktopCleanup: async (args) => {
        executed.push(`cleanup:${args.confirmToken}`);
        return { content: '{"moved_count":1}', summary: '已清理' };
      },
      installDesktopSoftware: async (args) => {
        executed.push(`install:${args.package}`);
        return { content: '{"ok":true}', summary: '已安装' };
      },
    });

    const approvalRequests: JaiApprovalRequest[] = [];
    const controller = new AbortController();

    const orchestrator = new JaiOrchestrator();
    const res = await orchestrator.run({
      userMessage: '在 Mac 上安装 jq',
      history: [],
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      contextWindowTokens: 8192,
      maxOutputTokens: 1024,
      primaryModelLabel: 'test-model',
      fastModelLabel: null,
      toolRegistry: registry,
      signal: controller.signal,
      complete: async (req: JaiCompletionRequest) => {
        const sys = req.messages[0]?.content ?? '';
        if (sys.includes('任务规划器')) {
          return {
            content: JSON.stringify({
              steps: [
                {
                  title: '安装 jq',
                  toolName: 'install_software',
                  args: { package: 'jq' },
                  riskLevel: 'L0',
                },
              ],
            }),
            usage: null,
            usageSource: 'estimated',
            costMicroCny: 0,
            latencyMs: 1,
            providerRequestId: null,
            finishReason: 'stop',
          };
        }
        return {
          content: '已拒绝安装。',
          usage: null,
          usageSource: 'estimated',
          costMicroCny: 0,
          latencyMs: 1,
          providerRequestId: null,
          finishReason: 'stop',
        };
      },
      requestApproval: async (req: JaiApprovalRequest) => {
        approvalRequests.push(req);
        return 'reject';
      },
    });

    expect(res.handled).toBe(true);
    expect(approvalRequests).toHaveLength(1);
    expect(approvalRequests[0]?.toolName).toBe('install_software');
    expect(approvalRequests[0]?.riskLevel).toBe('L3');
    expect(executed).toHaveLength(0);
  });

  it('file_search 执行后自动填充 trace.mediaFiles', async () => {
    const registry = createDefaultJaiToolRegistry({
      searchDesktopFiles: async () => ({
        content: JSON.stringify({
          deviceName: 'TestMac',
          query: 'demo',
          kind: 'video',
          count: 1,
          items: [
            {
              fileId: 'abc123',
              name: 'demo.mp4',
              kind: 'video',
              mimeType: 'video/mp4',
              sizeBytes: 4096,
              rootLabel: '影片',
              canDirectPlay: true,
              needsTranscode: false,
              streamUrl: 'http://127.0.0.1:7890/api/v1/files/stream/tok1',
              hlsUrl: null,
              previewUrl: 'http://127.0.0.1:7890/api/v1/files/preview/tok1',
            },
          ],
        }),
        summary: '命中 1 个电脑文件',
      }),
    });

    const controller = new AbortController();
    const orchestrator = new JaiOrchestrator();
    const res = await orchestrator.run({
      userMessage: '帮我在电脑找一下 demo 视频',
      history: [],
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      contextWindowTokens: 8192,
      maxOutputTokens: 1024,
      primaryModelLabel: 'test-model',
      fastModelLabel: null,
      toolRegistry: registry,
      signal: controller.signal,
      complete: async (req: JaiCompletionRequest) => {
        const sys = req.messages[0]?.content ?? '';
        if (sys.includes('任务规划器')) {
          return {
            content: JSON.stringify({
              steps: [
                {
                  title: '检索电脑视频',
                  toolName: 'file_search',
                  args: { query: 'demo', kind: 'video' },
                },
              ],
            }),
            usage: null,
            usageSource: 'estimated',
            costMicroCny: 0,
            latencyMs: 1,
            providerRequestId: null,
            finishReason: 'stop',
          };
        }
        return {
          content: '已在电脑上找到 demo.mp4，可直接点击在线播放。',
          usage: null,
          usageSource: 'estimated',
          costMicroCny: 0,
          latencyMs: 1,
          providerRequestId: null,
          finishReason: 'stop',
        };
      },
    });

    expect(res.handled).toBe(true);
    if (res.handled) {
      expect(res.trace.mediaFiles).toHaveLength(1);
      expect(res.trace.mediaFiles?.[0]?.name).toBe('demo.mp4');
      expect(res.trace.mediaFiles?.[0]?.streamUrl).toContain('/api/v1/files/stream/tok1');
    }
  });
});
