import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type {
  CostBudgetScope,
  CostBudgetView,
  CostCenterSnapshot,
  CostGovernanceView,
  CostTotals,
  CostUsageRecord,
} from '@/types/cost';
import type {
  CcSwitchSummary,
  CcSwitchSyncSettings,
} from '@/types/ccSwitchUsage';
import type { CcSwitchCostStatus } from '@/stores/ccSwitchCostStore';
import CostScreen from '../../app/(tabs)/budget';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  },
}));

import { router } from 'expo-router';

const mockCostState = {
  status: 'ready' as 'idle' | 'loading' | 'ready' | 'error',
  snapshot: null as CostCenterSnapshot | null,
  range: 'today',
  errorMessage: null,
  load: jest.fn(async () => undefined),
  refresh: jest.fn(async () => undefined),
  saveBudgetConfig: jest.fn(async () => null),
  reset: jest.fn(),
};

jest.mock('@/stores/costStore', () => ({
  useCostStore: (selector: (state: typeof mockCostState) => unknown) =>
    selector(mockCostState),
}));

const mockCcState = {
  status: 'ready' as CcSwitchCostStatus,
  summary: null as CcSwitchSummary | null,
  message: null as string | null,
  settings: {
    enabled: true,
    usdToCnyRate: 7.2,
    includeInAlerts: false,
  } as CcSwitchSyncSettings,
  lastSyncedAt: null as number | null,
  days: 30,
  hydrateSettings: jest.fn(async () => undefined),
  saveSettings: jest.fn(async (_patch: Partial<CcSwitchSyncSettings>) => null as string | null),
  sync: jest.fn(async (_days?: number, _range?: unknown) => undefined),
  reset: jest.fn(),
};

jest.mock('@/stores/ccSwitchCostStore', () => ({
  useCcSwitchCostStore: (selector: (state: typeof mockCcState) => unknown) =>
    selector(mockCcState),
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

const GENERATED_AT = new Date(2026, 11, 3, 12, 0, 0).getTime();
const DAY_1 = new Date(2026, 11, 1, 0, 0, 0).getTime();
const DAY_2 = new Date(2026, 11, 2, 0, 0, 0).getTime();

function totals(
  costMicroCny = 0,
  requests = 0,
  inputTokens = 0,
  outputTokens = 0,
): CostTotals {
  return { costMicroCny, requests, inputTokens, outputTokens };
}

function scope(
  key: CostBudgetScope['key'],
  label: string,
  values?: { totalMicroCny: number; usedMicroCny: number; reservedMicroCny: number },
): CostBudgetScope {
  if (values === undefined) {
    return {
      key,
      label,
      configured: false,
      totalMicroCny: null,
      usedMicroCny: null,
      reservedMicroCny: null,
      remainingMicroCny: null,
      usageRatio: null,
    };
  }
  const consumed = values.usedMicroCny + values.reservedMicroCny;
  return {
    key,
    label,
    configured: true,
    totalMicroCny: values.totalMicroCny,
    usedMicroCny: values.usedMicroCny,
    reservedMicroCny: values.reservedMicroCny,
    remainingMicroCny: Math.max(values.totalMicroCny - consumed, 0),
    usageRatio: consumed / values.totalMicroCny,
  };
}

function budget(): CostBudgetView {
  return {
    dev: scope('dev', '开发预算', {
      totalMicroCny: 20_000_000,
      usedMicroCny: 5_500_000,
      reservedMicroCny: 500_000,
    }),
    daily: scope('daily', '日预算'),
    monthly: scope('monthly', '月预算'),
    perRequest: scope('perRequest', '单次调用预算'),
  };
}

function record(overrides: Partial<CostUsageRecord> = {}): CostUsageRecord {
  const inputTokens = overrides.inputTokens ?? 123;
  const outputTokens = overrides.outputTokens ?? 45;
  return {
    id: 'usage_1',
    createdAt: DAY_2 + 9 * 3_600_000,
    messageId: null,
    requestId: 'usage_1',
    providerName: 'DeepSeek',
    modelName: 'deepseek-chat',
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costMicroCny: 1_234_000,
    usageSource: 'provider',
    requestStatus: 'success',
    ...overrides,
  };
}

function governance(level: CostGovernanceView['level']): CostGovernanceView {
  return {
    level,
    hardStop: level === 'exhausted',
    abnormalRecords: [],
  };
}

function snapshot(overrides: Partial<CostCenterSnapshot> = {}): CostCenterSnapshot {
  return {
    generatedAt: GENERATED_AT,
    range: 'today',
    today: totals(1_500_000, 2, 1_000, 200),
    month: totals(3_500_000, 3, 2_500, 500),
    total: totals(3_500_000, 3, 2_500, 500),
    budget: budget(),
    governance: governance('ok'),
    records: [record()],
    hasUsage: true,
    dailyTrend: [
      { dayStartMs: DAY_1, requests: 1, costMicroCny: 1_000_000 },
      { dayStartMs: DAY_2, requests: 2, costMicroCny: 2_500_000 },
    ],
    ...overrides,
  };
}

function ccSummary(overrides: Partial<CcSwitchSummary> = {}): CcSwitchSummary {
  return {
    available: true,
    reason: null,
    days: 30,
    currency: 'USD',
    asOf: '2026-12-03T00:00:00Z',
    totals: {
      todayUsd: 1.2345,
      monthUsd: 12.3456,
      rangeUsd: 23.4567,
      requestCount: 420,
      inputTokens: 100_000,
      outputTokens: 50_000,
      cacheReadTokens: 500_000,
      cacheCreationTokens: 20_000,
    },
    byApp: [
      {
        appType: 'opencode',
        requestCount: 100,
        totalCostUsd: 6.55,
        inputTokens: 216,
        outputTokens: 70_705,
        cacheReadTokens: 31_093_402,
        cacheCreationTokens: 1_094_698,
      },
    ],
    byModel: [
      {
        model: 'claude-haiku-5-5',
        providerName: 'Codingpass',
        requestCount: 107,
        totalCostUsd: 6.55,
      },
    ],
    dailyTrend: [
      { date: '2026-12-01', requestCount: 40, totalCostUsd: 1.23 },
      { date: '2026-12-02', requestCount: 40, totalCostUsd: 1.23 },
    ],
    ...overrides,
  };
}

function unavailableSummary(): CcSwitchSummary {
  return ccSummary({
    available: false,
    reason: 'db_not_found',
    totals: {
      todayUsd: 0,
      monthUsd: 0,
      rangeUsd: 0,
      requestCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    },
    byApp: [],
    byModel: [],
    dailyTrend: [],
  });
}

const routerPush = router.push as unknown as jest.Mock;

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <CostScreen />
    </SafeAreaProvider>,
  );
}

async function waitForOverview() {
  await waitFor(() => {
    expect(screen.getByText('成本总览')).toBeTruthy();
  });
}

function pressScope(scopeLabel: string) {
  fireEvent.press(screen.getByText(scopeLabel));
}

describe('cost center · CC Switch 三态视图与设置', () => {
  beforeEach(() => {
    mockCostState.status = 'ready';
    mockCostState.snapshot = snapshot();
    mockCostState.errorMessage = null;
    mockCostState.load.mockClear();
    mockCostState.refresh.mockClear();
    mockCostState.saveBudgetConfig.mockClear();
    mockCcState.status = 'error';
    mockCcState.summary = null;
    mockCcState.message = '尚未配置电脑工作台地址或令牌。';
    mockCcState.settings = {
      enabled: true,
      usdToCnyRate: 7.2,
      includeInAlerts: false,
    };
    mockCcState.lastSyncedAt = null;
    mockCcState.days = 30;
    mockCcState.hydrateSettings.mockClear();
    mockCcState.saveSettings.mockClear();
    mockCcState.sync.mockClear();
    routerPush.mockClear();
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('renders the 全部 / 手机端 / 电脑端 scope segment and keeps mobile amounts', async () => {
    await renderScreen();
    await waitForOverview();

    expect(screen.getByText('全部')).toBeTruthy();
    expect(screen.getByText('手机端')).toBeTruthy();
    expect(screen.getByText('电脑端')).toBeTruthy();
    expect(screen.getByText('¥3.50')).toBeTruthy();
    expect(screen.getByText('¥1.50')).toBeTruthy();
  });

  it('shows computer-side sync status, USD and converted CNY breakdowns', async () => {
    mockCcState.status = 'ready';
    mockCcState.summary = ccSummary();
    mockCcState.message = null;
    mockCcState.lastSyncedAt = new Date(2026, 11, 3, 21, 5, 0).getTime();

    await renderScreen();
    await waitForOverview();

    expect(screen.getByTestId('cost-refresh-button')).toBeTruthy();

    // 今日 USD 原值（统一 2 位小数）+ 按 7.2 折算的 CNY
    expect(screen.getByText('US$1.23 · ¥8.89')).toBeTruthy();
    expect(screen.getByText('本月')).toBeTruthy();
    expect(screen.getAllByText('电脑端 · 按工具').length).toBeGreaterThan(0);
    // 工具名 app_type 映射 + USD/CNY 双币
    expect(screen.getByText('OpenCode')).toBeTruthy();
    expect(screen.getAllByText('US$6.55').length).toBeGreaterThan(0);
    expect(screen.getAllByText('¥47.16').length).toBeGreaterThan(0);
    // 按模型拆分
    expect(screen.getByText('claude-haiku-5-5')).toBeTruthy();
    expect(screen.getByText('Codingpass · 107 次请求')).toBeTruthy();
    // 本月含电脑端折算
    expect(screen.getAllByText('¥92.39').length).toBeGreaterThan(0);
  });

  it('keeps mobile ledger readable when computer-side usage is unavailable', async () => {
    mockCcState.status = 'unavailable';
    mockCcState.summary = unavailableSummary();
    mockCcState.message = '电脑端未找到 CC Switch 数据库。';

    await renderScreen();
    await waitForOverview();

    expect(screen.getByText('电脑端未找到 CC Switch 数据库。')).toBeTruthy();
    // 手机端金额照常展示，没有被锁死或替换成占位 0
    expect(screen.getByText('¥3.50')).toBeTruthy();
    expect(screen.getByText('¥1.50')).toBeTruthy();
    expect(screen.getAllByText('未触发').length).toBeGreaterThan(0);
    expect(screen.queryByText('已硬停')).toBeNull();
    expect(screen.queryByText('OpenCode')).toBeNull();
  });

  it('switches the trend between 30 days and 7 days without truncating the series', async () => {
    mockCcState.status = 'ready';
    mockCcState.summary = ccSummary();
    mockCcState.message = null;

    await renderScreen();
    await waitForOverview();

    expect(screen.getByText(/近 30 天 · 2 天有流水/)).toBeTruthy();

    fireEvent.press(screen.getByText('7 天'));

    await waitFor(() => {
      expect(screen.getByText(/近 7 天 · 2 天有流水/)).toBeTruthy();
    });
  });

  it('rejects an invalid exchange rate with a Chinese hint and never persists it', async () => {
    stubSync();

    await renderScreen();
    await waitForOverview();

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('cost-rate-input'), '0');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('cost-settings-save'));
    });

    await waitFor(() => {
      expect(screen.getByText('汇率必须大于 0。')).toBeTruthy();
    });
    expect(mockCcState.saveSettings).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('cost-rate-input'), '25');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('cost-settings-save'));
    });

    await waitFor(() => {
      expect(screen.getByText('汇率不能大于 20。')).toBeTruthy();
    });
    expect(mockCcState.saveSettings).not.toHaveBeenCalled();
  });

  it('persists a valid rate through saveSettings', async () => {
    stubSync();

    await renderScreen();
    await waitForOverview();

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('cost-rate-input'), '7.35');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('cost-settings-save'));
    });

    await waitFor(() => {
      expect(mockCcState.saveSettings).toHaveBeenCalledWith({ usdToCnyRate: 7.35 });
    });
    expect(await screen.findByText('已保存：1 USD = 7.35 CNY')).toBeTruthy();
  });

  it('shows the include-in-alerts switch copy and toggles it', async () => {
    stubSync();

    await renderScreen();
    await waitForOverview();

    expect(screen.getByText('将电脑端花费计入预算预警')).toBeTruthy();

    await act(async () => {
      fireEvent(screen.getByTestId('cost-alerts-switch'), 'valueChange', true);
    });

    await waitFor(() => {
      expect(mockCcState.saveSettings).toHaveBeenCalledWith({
        includeInAlerts: true,
      });
    });
    expect(
      await screen.findByText('已开启：预警展示会包含电脑端折算金额'),
    ).toBeTruthy();
  });

  it('only adds the computer-side amount line when includeInAlerts is on', async () => {
    mockCcState.status = 'ready';
    mockCcState.summary = ccSummary();
    mockCcState.message = null;
    mockCcState.settings = {
      enabled: true,
      usdToCnyRate: 7.2,
      includeInAlerts: true,
    };

    await renderScreen();
    await waitForOverview();

    expect(
      screen.getByText(/含电脑端折算 ¥88\.89（仅用于预警展示，不参与硬停判定）/),
    ).toBeTruthy();
  });

  it('does not fire computer-side requests while the mobile scope is selected', async () => {
    stubSync();

    await renderScreen();
    await waitForOverview();

    await waitFor(() => {
      expect(mockCcState.sync).toHaveBeenCalledWith(30, undefined);
    });
    expect(mockCcState.hydrateSettings).toHaveBeenCalledTimes(1);

    pressScope('手机端');

    await waitFor(() => {
      expect(mockCcState.hydrateSettings).toHaveBeenCalledTimes(2);
    });
    expect(mockCcState.sync).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('cc-switch-status-card')).toBeNull();
    expect(screen.getByText('¥3.50')).toBeTruthy();
  });

  it('opens the unified ledger from the settings card', async () => {
    stubSync();

    await renderScreen();
    await waitForOverview();

    await act(async () => {
      fireEvent.press(screen.getByText('统一账本明细'));
    });
    expect(routerPush).toHaveBeenCalledWith('/ledger');
  });
});

/** 让「同步」这一步在断言前稳定走完，避免 act 边界抖动。 */
function stubSync() {
  mockCcState.sync.mockImplementation(async () => undefined);
}
