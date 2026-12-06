import { describe, expect, it, jest } from '@jest/globals';
import { classifyIntentByRules, routeIntent } from '@/services/jai/intentRouter';
import type { JaiCompletionFn, JaiCompletionRequest } from '@/services/jai/types';

describe('JAI intentRouter', () => {
  it('routes simple greetings and short direct Q&A via rules with 0 LLM calls', async () => {
    const complete = jest.fn<JaiCompletionFn>();
    const controller = new AbortController();

    const r1 = await routeIntent({
      userMessage: '你好！',
      complete,
      signal: controller.signal,
    });
    const r2 = await routeIntent({
      userMessage: '什么是 TypeScript 泛型？',
      complete,
      signal: controller.signal,
    });

    expect(r1).toEqual({ intent: 'direct_chat', source: 'rule' });
    expect(r2).toEqual({ intent: 'direct_chat', source: 'rule' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('classifies memory_qa and plan_and_act via rules', () => {
    expect(classifyIntentByRules('你记得我之前说过喜欢什么语言吗？')).toEqual({
      intent: 'memory_qa',
      confident: true,
    });
    expect(classifyIntentByRules('查一下今天成本花了多少钱')).toEqual({
      intent: 'plan_and_act',
      confident: true,
    });
    expect(classifyIntentByRules('我用了多少 token 今天')).toEqual({
      intent: 'plan_and_act',
      confident: true,
    });
    expect(classifyIntentByRules('本月TOKEN用量和消耗是多少')).toEqual({
      intent: 'plan_and_act',
      confident: true,
    });
    expect(classifyIntentByRules('请联网搜一下 React Native 0.76 发布内容')).toEqual({
      intent: 'plan_and_act',
      confident: true,
      autoWebSearch: true,
    });
  });

  it('uses fast model for ambiguous input and falls back to direct_chat on parse failure', async () => {
    const controller = new AbortController();
    const fastComplete = jest.fn<JaiCompletionFn>(async (req: JaiCompletionRequest) => {
      expect(req.tier).toBe('fast');
      return {
        content: '{"intent":"plan_and_act"}',
        usage: null,
        usageSource: 'estimated' as const,
        costMicroCny: 0,
        latencyMs: 10,
        providerRequestId: null,
        finishReason: 'stop',
      };
    });

    const classified = await routeIntent({
      userMessage: '帮我分析一下最近的项目安排和重点',
      complete: fastComplete,
      signal: controller.signal,
    });
    expect(classified).toEqual({ intent: 'plan_and_act', source: 'fast_model' });
    expect(fastComplete).toHaveBeenCalledTimes(1);

    const brokenComplete = jest.fn<JaiCompletionFn>(async () => ({
      content: 'not valid json',
      usage: null,
      usageSource: 'estimated' as const,
      costMicroCny: 0,
      latencyMs: 5,
      providerRequestId: null,
      finishReason: 'stop',
    }));

    const fallback = await routeIntent({
      userMessage: '帮我梳理一下这件事',
      complete: brokenComplete,
      signal: controller.signal,
    });
    expect(fallback).toEqual({ intent: 'direct_chat', source: 'fallback' });
  });

  it('routes short follow-up questions to plan_and_act when previousTurnUsedTools is true', async () => {
    const complete = jest.fn<JaiCompletionFn>();
    const controller = new AbortController();

    expect(classifyIntentByRules('电脑呢', { previousTurnUsedTools: false })).toEqual({
      intent: 'direct_chat',
      confident: true,
    });
    expect(classifyIntentByRules('电脑呢', { previousTurnUsedTools: true })).toEqual({
      intent: 'plan_and_act',
      confident: true,
    });
    expect(
      await routeIntent({
        userMessage: '分别详细说说',
        previousTurnUsedTools: true,
        complete,
        signal: controller.signal,
      }),
    ).toEqual({ intent: 'plan_and_act', source: 'rule' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('routes follow-up queries like 查金华的 using recentHistory context', async () => {
    const complete = jest.fn<JaiCompletionFn>();
    const controller = new AbortController();

    const res = await routeIntent({
      userMessage: '查金华的',
      recentHistory: [
        { role: 'user', content: '今天天气咋样' },
        { role: 'assistant', content: '北京实时天气：5.3°C，体感 2.9°C，湿度 71%。' },
      ],
      complete,
      signal: controller.signal,
    });
    expect(res).toEqual({
      intent: 'plan_and_act',
      source: 'rule',
      autoWebSearch: true,
    });
    expect(complete).not.toHaveBeenCalled();
  });
});
