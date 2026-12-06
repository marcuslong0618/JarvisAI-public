import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { LedgerItem } from '@/types/ccSwitchUsage';
import { loadUnifiedLedger } from '@/services/cost/ccSwitchSyncService';
import LedgerScreen from '../../app/ledger';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  },
}));

jest.mock('@/services/cost/ccSwitchSyncService', () => ({
  loadUnifiedLedger: jest.fn(),
}));

const mockCcState = {
  status: 'idle' as const,
  summary: null,
  message: null,
  settings: { enabled: true, usdToCnyRate: 7.2, includeInAlerts: false },
  lastSyncedAt: null,
  days: 30,
  hydrateSettings: jest.fn(async () => undefined),
  saveSettings: jest.fn(async (_patch: unknown) => null),
  sync: jest.fn(async (_days?: number) => undefined),
  reset: jest.fn(),
};

jest.mock('@/stores/ccSwitchCostStore', () => ({
  useCcSwitchCostStore: (selector: (state: typeof mockCcState) => unknown) =>
    selector(mockCcState),
}));

const mockLoad = loadUnifiedLedger as jest.MockedFunction<typeof loadUnifiedLedger>;

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function mobileItem(overrides: Partial<LedgerItem> = {}): LedgerItem {
  return {
    id: 'mobile:usage_1',
    source: 'mobile',
    occurredAtMs: new Date(2026, 11, 2, 9, 5, 0).getTime(),
    title: 'deepseek-chat',
    subtitle: 'DeepSeek',
    modelOrTool: 'deepseek-chat',
    inputTokens: 123,
    outputTokens: 45,
    costUsd: null,
    costCny: 1.23,
    status: 'success',
    ...overrides,
  };
}

function pcItem(overrides: Partial<LedgerItem> = {}): LedgerItem {
  return {
    id: 'pc-ccswitch:req_1',
    source: 'pc-ccswitch',
    occurredAtMs: new Date(2026, 11, 3, 21, 5, 0).getTime(),
    title: 'OpenCode',
    subtitle: 'Codingpass',
    modelOrTool: 'claude-haiku-5-5',
    inputTokens: 216,
    outputTokens: 70_705,
    costUsd: 6.55,
    costCny: 47.16,
    status: '200',
    ...overrides,
  };
}

function unified(
  items: readonly LedgerItem[],
  options: { ccSwitchAvailable?: boolean; message?: string | null } = {},
) {
  return {
    items: [...items],
    ccSwitchAvailable: options.ccSwitchAvailable ?? true,
    message: options.message ?? null,
  };
}

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <LedgerScreen />
    </SafeAreaProvider>,
  );
}

async function waitForRows() {
  await waitFor(() => {
    expect(screen.getByText('统一流水')).toBeTruthy();
  });
}

describe('unified ledger screen', () => {
  beforeEach(() => {
    mockLoad.mockReset();
    mockLoad.mockResolvedValue(unified([mobileItem(), pcItem()]));
    mockCcState.hydrateSettings.mockClear();
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('renders source badges, tool/model names, tokens and dual currency', async () => {
    await renderScreen();
    await waitForRows();

    expect(screen.getByText('流水明细')).toBeTruthy();
    expect(screen.getAllByTestId('ledger-row-mobile')).toHaveLength(1);
    expect(screen.getAllByTestId('ledger-row-pc-ccswitch')).toHaveLength(1);

    // 来源徽章（筛选段与徽章同名，因此按数量断言）
    expect(screen.getAllByText('手机端').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('电脑端').length).toBeGreaterThanOrEqual(2);

    // 时间、模型/工具与状态
    expect(screen.getByText('deepseek-chat')).toBeTruthy();
    expect(screen.getByText('12-02 09:05')).toBeTruthy();
    expect(screen.getByText('OpenCode')).toBeTruthy();
    expect(screen.getByText('12-03 21:05')).toBeTruthy();
    expect(screen.getByText('Codingpass · claude-haiku-5-5 · HTTP 200')).toBeTruthy();
    expect(screen.getByText('DeepSeek · 成功')).toBeTruthy();

    // Token 数
    expect(screen.getByText('输入 123 · 输出 45')).toBeTruthy();
    expect(screen.getByText('输入 216 · 输出 70,705')).toBeTruthy();

    // 手机端只显示 CNY；电脑端同时显示 USD 与 CNY
    expect(screen.getByText('¥1.23')).toBeTruthy();
    expect(screen.getByText('US$6.55')).toBeTruthy();
    expect(screen.getByText('¥47.16')).toBeTruthy();
    expect(screen.getAllByText(/^US\$/)).toHaveLength(1);
  });

  it('filters the list by 全部 / 手机端 / 电脑端', async () => {
    await renderScreen();
    await waitForRows();

    // 筛选段先于列表渲染，因此同名文本中索引 0 是筛选按钮、后续是来源徽章。
    const [mobileFilter] = screen.getAllByText('手机端');
    const [pcFilter] = screen.getAllByText('电脑端');
    const [allFilter] = screen.getAllByText('全部');
    expect(mobileFilter).toBeTruthy();
    expect(pcFilter).toBeTruthy();
    expect(allFilter).toBeTruthy();

    fireEvent.press(mobileFilter!);
    await waitFor(() => {
      expect(screen.queryByTestId('ledger-row-pc-ccswitch')).toBeNull();
    });
    expect(screen.getByTestId('ledger-row-mobile')).toBeTruthy();

    fireEvent.press(pcFilter!);
    await waitFor(() => {
      expect(screen.queryByTestId('ledger-row-mobile')).toBeNull();
    });
    expect(screen.getByTestId('ledger-row-pc-ccswitch')).toBeTruthy();

    fireEvent.press(allFilter!);
    await waitFor(() => {
      expect(screen.getByTestId('ledger-row-mobile')).toBeTruthy();
    });
    expect(screen.getByTestId('ledger-row-pc-ccswitch')).toBeTruthy();
  });

  it('shows an empty state instead of a fake 0 amount when there is no data', async () => {
    mockLoad.mockResolvedValue(unified([], { ccSwitchAvailable: false }));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText('还没有流水')).toBeTruthy();
    });
    expect(
      screen.getByText('手机端与电脑端都还没有真实流水。发起一次真实调用后再查看。'),
    ).toBeTruthy();
    expect(screen.queryByText('¥0.00')).toBeNull();
    expect(screen.queryByText('统一流水')).toBeNull();
  });

  it('degrades only the computer side when CC Switch is not configured', async () => {
    mockLoad.mockResolvedValue(
      unified([mobileItem()], {
        ccSwitchAvailable: false,
        message: '尚未配置电脑工作台地址或令牌。',
      }),
    );

    await renderScreen();
    await waitForRows();

    expect(screen.getByText('电脑端用量不可用')).toBeTruthy();
    expect(screen.getByText('尚未配置电脑工作台地址或令牌。')).toBeTruthy();
    expect(screen.getByTestId('ledger-row-mobile')).toBeTruthy();
  });

  it('shows a failure banner and retries successfully', async () => {
    mockLoad.mockRejectedValueOnce(new Error('boom'));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText('读取失败')).toBeTruthy();
    });
    expect(screen.getByText('无法读取统一账本')).toBeTruthy();
    expect(screen.queryByText('统一流水')).toBeNull();

    mockLoad.mockResolvedValue(unified([mobileItem()]));

    fireEvent.press(screen.getByText('重试'));

    await waitForRows();
    expect(screen.getByTestId('ledger-row-mobile')).toBeTruthy();
  });

  it('reloads with the configured USD→CNY rate', async () => {
    mockCcState.settings = {
      enabled: true,
      usdToCnyRate: 7.35,
      includeInAlerts: false,
    };

    await renderScreen();
    await waitForRows();

    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({ usdToCnyRate: 7.35, limit: 50 }),
    );

    mockCcState.settings = { enabled: true, usdToCnyRate: 7.2, includeInAlerts: false };
  });
});
