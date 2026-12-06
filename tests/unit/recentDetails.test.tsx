import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { LedgerItem } from '@/types/ccSwitchUsage';
import {
  RECENT_DETAIL_LIMIT,
  RecentDetails,
} from '@/components/cost/RecentDetails';
import { loadUnifiedLedger } from '@/services/cost/ccSwitchSyncService';

/**
 * COST-CCSWITCH-01：「成本页明细只展示最新 10 条 + 查看更多」。
 * 数据层 loadUnifiedLedger 全部 mock，只验证展示层契约。
 */

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('@/services/cost/ccSwitchSyncService', () => ({
  DEFAULT_LEDGER_LIMIT: 50,
  loadUnifiedLedger: jest.fn(),
}));

const mockLoad = loadUnifiedLedger as jest.MockedFunction<typeof loadUnifiedLedger>;

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function mobileItem(index: number): LedgerItem {
  return {
    id: `mobile:usage_${index}`,
    source: 'mobile',
    // index 越大越新
    occurredAtMs: new Date(2026, 11, 2, 9, 0, index).getTime(),
    title: `model-${index}`,
    subtitle: 'DeepSeek',
    modelOrTool: `model-${index}`,
    inputTokens: 100,
    outputTokens: 10,
    costUsd: null,
    costCny: 1,
    status: 'success',
  };
}

function pcItem(index: number): LedgerItem {
  return {
    id: `pc-ccswitch:req_${index}`,
    source: 'pc-ccswitch',
    occurredAtMs: new Date(2026, 11, 3, 21, 0, index).getTime(),
    title: 'OpenCode',
    subtitle: 'Codingpass',
    modelOrTool: `claude-haiku-${index}`,
    inputTokens: 216,
    outputTokens: 70_705,
    costUsd: 6.55,
    costCny: 47.16,
    status: '200',
  };
}

function renderSection(
  overrides: Partial<React.ComponentProps<typeof RecentDetails>> = {},
) {
  const onViewMore = overrides.onViewMore ?? jest.fn();
  return {
    onViewMore,
    ...render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <RecentDetails
          onViewMore={onViewMore}
          rate={7.2}
          scope={overrides.scope ?? 'all'}
          {...overrides}
        />
      </SafeAreaProvider>,
    ),
  };
}

describe('cost page recent details (latest 10 + view more)', () => {
  beforeEach(() => {
    mockLoad.mockReset();
    mockLoad.mockResolvedValue({
      items: [],
      ccSwitchAvailable: false,
      message: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders at most the latest 10 rows even when more are available', async () => {
    mockLoad.mockResolvedValue({
      items: Array.from({ length: 25 }, (_, index) => mobileItem(index)),
      ccSwitchAvailable: false,
      message: null,
    });

    renderSection({ scope: 'mobile' });

    await waitFor(() => {
      expect(screen.getByText('最近 10 条（最多 10 条）· 按时间倒序')).toBeTruthy();
    });
    expect(RECENT_DETAIL_LIMIT).toBe(10);
    // 数据层返回 25 条，展示层只取前 10
    expect(screen.getAllByTestId('ledger-row-mobile')).toHaveLength(10);
    expect(screen.queryByText('model-10')).toBeNull();
  });

  it('shows a view-more entry that calls onViewMore', async () => {
    mockLoad.mockResolvedValue({
      items: [mobileItem(0)],
      ccSwitchAvailable: false,
      message: null,
    });

    const { onViewMore } = renderSection({ scope: 'mobile' });

    await waitFor(() => {
      expect(screen.getByText('最近 1 条（最多 10 条）· 按时间倒序')).toBeTruthy();
    });
    expect(screen.getByText('查看更多 →')).toBeTruthy();
    fireEvent.press(screen.getByTestId('open-unified-ledger'));
    expect(onViewMore).toHaveBeenCalledTimes(1);
  });

  it('mobile scope never requests computer-side logs', async () => {
    renderSection({ scope: 'mobile' });

    await waitFor(() => {
      expect(mockLoad).toHaveBeenCalled();
    });
    const [options] = mockLoad.mock.calls[0] as [Parameters<typeof loadUnifiedLedger>[0]];
    expect(options?.deps).toEqual({ client: null });
  });

  it('all scope merges pc rows and keeps USD alongside CNY', async () => {
    mockLoad.mockResolvedValue({
      items: [pcItem(0), mobileItem(0)],
      ccSwitchAvailable: true,
      message: null,
    });

    renderSection({ scope: 'all' });

    await waitFor(() => {
      expect(screen.getByText('最近 2 条（最多 10 条）· 按时间倒序')).toBeTruthy();
    });
    expect(screen.getAllByTestId('ledger-row-pc-ccswitch').length).toBe(1);
    expect(screen.getAllByTestId('ledger-row-mobile').length).toBe(1);
    expect(screen.getByText('US$6.55')).toBeTruthy();
    expect(screen.getByText('¥47.16')).toBeTruthy();
    // 电脑端行带 HTTP 状态码
    expect(screen.getByText(/HTTP 200/)).toBeTruthy();
  });

  it('pc scope hides mobile rows entirely', async () => {
    mockLoad.mockResolvedValue({
      items: [pcItem(0), mobileItem(0)],
      ccSwitchAvailable: true,
      message: null,
    });

    renderSection({ scope: 'pc' });

    await waitFor(() => {
      expect(screen.getByText('最近 1 条（最多 10 条）· 按时间倒序')).toBeTruthy();
    });
    expect(screen.getAllByTestId('ledger-row-pc-ccswitch').length).toBe(1);
    expect(screen.queryByTestId('ledger-row-mobile')).toBeNull();
    expect(screen.queryByText('model-0')).toBeNull();
  });

  it('degrades to a fixed notice when the data layer fails, without fake amounts', async () => {
    mockLoad.mockRejectedValue(new Error('boom'));

    renderSection({ scope: 'pc' });

    await waitFor(() => {
      expect(
        screen.getByText('流水读取失败，可到统一账本页重试。'),
      ).toBeTruthy();
    });
    expect(screen.queryByText('¥0.00')).toBeNull();
    // 故障时仍保留「查看更多」出口
    expect(screen.getByTestId('open-unified-ledger')).toBeTruthy();
  });

  it('shows the empty state (not zero amounts) when nothing was read', async () => {
    mockLoad.mockResolvedValue({
      items: [],
      ccSwitchAvailable: true,
      message: null,
    });

    renderSection({ scope: 'all' });

    await waitFor(() => {
      expect(screen.getByText('还没有流水')).toBeTruthy();
    });
    expect(
      screen.getByText('手机端与电脑端都暂无流水。'),
    ).toBeTruthy();
    expect(screen.queryByText('¥0.00')).toBeNull();
  });

  it('surfaces the data layer message when the computer side is unavailable', async () => {
    mockLoad.mockResolvedValue({
      items: [mobileItem(0)],
      ccSwitchAvailable: false,
      message: '电脑端用量不可用：未配置 pc-bridge。',
    });

    renderSection({ scope: 'all' });

    await waitFor(() => {
      expect(
        screen.getByText('电脑端用量不可用：未配置 pc-bridge。'),
      ).toBeTruthy();
    });
    // 手机端数据照常展示
    expect(screen.getAllByTestId('ledger-row-mobile').length).toBe(1);
  });
});
