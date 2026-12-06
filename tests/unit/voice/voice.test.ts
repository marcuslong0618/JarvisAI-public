import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Speech from 'expo-speech';
import { stripForSpeech, ttsPlayer } from '@/services/voice/ttsPlayer';
import {
  buildTranscriptionsUrl,
  SttRequestError,
  transcribeAudio,
} from '@/services/voice/sttClient';
import { JaiOrchestrator } from '@/services/jai/jaiOrchestrator';
import { JaiToolRegistry } from '@/services/jai/toolRegistry';
import type { ChatMessage } from '@/types/chat';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
}));

describe('JVA-01 voice services & safety', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('strips jarvis-viz blocks and markdown syntax before speaking', () => {
    const raw = [
      '## 今日天气',
      '**北京** 当前温度 `5.3°C`。',
      '```jarvis-viz',
      '{"type":"metric_grid","items":[]}',
      '```',
      '详情见 [天气网](https://example.com)。',
    ].join('\n');

    const cleaned = stripForSpeech(raw);
    expect(cleaned).not.toContain('jarvis-viz');
    expect(cleaned).not.toContain('metric_grid');
    expect(cleaned).not.toContain('**');
    expect(cleaned).not.toContain('##');
    expect(cleaned).toContain('今日天气');
    expect(cleaned).toContain('北京 当前温度 5.3°C');
    expect(cleaned).toContain('天气网');
  });

  it('interrupts speech immediately via ttsPlayer.stop()', async () => {
    ttsPlayer.speak('这是一段语音播报测试');
    expect(Speech.stop).toHaveBeenCalledTimes(1);
    expect(Speech.speak).toHaveBeenCalledTimes(1);

    await ttsPlayer.stop();
    expect(Speech.stop).toHaveBeenCalledTimes(2);
  });

  it('sends FormData with Bearer auth header and supports AbortSignal cancellation in sttClient', async () => {
    expect(buildTranscriptionsUrl('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/audio/transcriptions',
    );
    expect(buildTranscriptionsUrl('https://proxy.example.com')).toBe(
      'https://proxy.example.com/v1/audio/transcriptions',
    );

    const mockFetch = jest.fn(async () => {
      return new Response(JSON.stringify({ text: '帮我查一下今天的天气' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const text = await transcribeAudio({
      audioUri: 'file:///tmp/voice.m4a',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test-secret',
      model: 'whisper-1',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(text).toBe('帮我查一下今天的天气');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-secret');

    const controller = new AbortController();
    controller.abort();
    await expect(
      transcribeAudio({
        audioUri: 'file:///tmp/voice.m4a',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test-secret',
        signal: controller.signal,
        fetchImpl: mockFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      name: 'SttRequestError',
      code: 'aborted',
    } satisfies Partial<SttRequestError>);
  });

  it('never bypasses JAI L2/L3 approval gate when invoked from voice transcript', async () => {
    const registry = new JaiToolRegistry();
    const executeSpy = jest.fn(async () => ({ content: '{"ok":true}' }));
    registry.register({
      name: 'remote_agent_run',
      label: '派发远程任务',
      description: '向电脑端工作区派发命令任务',
      riskLevel: 'L2',
      allowedArgKeys: ['prompt', 'projectId'],
      requiredArgKeys: ['prompt'],
      execute: executeSpy,
    });

    const approvalSpy = jest.fn(async () => 'reject' as const);
    const complete = jest.fn(async () => ({
      content: JSON.stringify({
        steps: [
          {
            title: '派发电脑端任务',
            toolName: 'remote_agent_run',
            args: { prompt: 'run tests' },
          },
        ],
      }),
      usage: null,
      usageSource: 'estimated' as const,
      costMicroCny: 0,
      latencyMs: 5,
      providerRequestId: null,
      finishReason: 'stop',
    }));

    const history: ChatMessage[] = [
      {
        id: 'm1',
        conversationId: 'c1',
        role: 'user',
        content: '请让电脑端运行测试',
        status: 'done',
        isMock: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const orchestrator = new JaiOrchestrator();
    const result = await orchestrator.run({
      userMessage: '请让电脑端运行测试',
      history,
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      contextWindowTokens: 8192,
      maxOutputTokens: 1024,
      primaryModelLabel: 'test-primary',
      fastModelLabel: null,
      toolRegistry: registry,
      complete,
      signal: new AbortController().signal,
      requestApproval: approvalSpy,
    });

    expect(approvalSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy).not.toHaveBeenCalled();
    expect(result.handled).toBe(true);
  });
});
