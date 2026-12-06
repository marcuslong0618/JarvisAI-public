import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

const mockRefreshStatus = jest.fn(async () => undefined);
const mockLoadOverview = jest.fn(async () => undefined);
const mockLoadNodes = jest.fn(async (_options?: Record<string, unknown>) => undefined);
const mockLoadEdges = jest.fn(async (_options?: Record<string, unknown>) => undefined);
const mockSelectNode = jest.fn(async (_id: string) => undefined);
const mockClearError = jest.fn();
const mockLoadInitPreview = jest.fn(async () => undefined);
const mockLoadInitTasks = jest.fn(
  async (_options?: Record<string, unknown>) => undefined,
);
const mockLoadSummary = jest.fn(async () => undefined);
const mockLoadInitFailures = jest.fn(async (_taskId: string) => undefined);
const mockCreateInitTask = jest.fn(
  async (_batchSize?: number): Promise<JkgInitTask | null> => null,
);
const mockRunInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);
const mockPauseInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);
const mockResumeInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);
const mockCancelInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);
const mockRetryInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);
const mockRetryFailedInitTask = jest.fn(
  async (_taskId: string): Promise<JkgInitTask | null> => null,
);

type MockState = Record<string, unknown>;

let mockState: MockState = {};

jest.mock('@/stores/jkgStore', () => {
  const useJkgStore = (selector: (state: MockState) => unknown) =>
    selector(mockState);
  useJkgStore.getState = () => mockState;
  return { useJkgStore };
});

jest.mock('@/utils/clipboard', () => ({
  copyToClipboard: jest.fn(async () => true),
}));

const mockJmeHydrate = jest.fn(async () => undefined);
let mockJmeState: MockState = {
  settings: { baseUrl: 'http://192.168.1.5:8777' },
  hydrate: mockJmeHydrate,
};

jest.mock('@/stores/jmeStore', () => ({
  useJmeStore: (selector: (value: MockState) => unknown) => selector(mockJmeState),
}));

import {
  JkgWorkspace,
  buildJkgAdminUrl,
  formatTotal,
} from '@/features/jkg/JkgWorkspace';
import { copyToClipboard } from '@/utils/clipboard';
import type { JkgInitTask } from '@/types/jkg';

const STATUS_READY = {
  enabled: true,
  enabledSource: 'settings',
  state: 'ready',
  usable: true,
  schemaReady: true,
  missingTables: [],
  presentTables: ['jkg_nodes'],
  schemaVersionExpected: 1,
  pageSize: 20,
  maxPageSize: 100,
  maxScan: 1000,
};

const OVERVIEW = {
  counts: { nodes: 2, edges: 1, sources: 1, invalidatedSources: 0 },
  scannedEdges: 1,
  validEdges: 1,
  invalidEdges: 0,
  truncated: false,
  orphanEdges: [],
};

const SUMMARY = {
  activeNodes: 2,
  activeEdges: 1,
  entityCounts: { PERSON: 1, PROJECT: 1, EVENT: 0 },
};

function node(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nodeId: 'n1',
    entityType: 'PERSON',
    name: 'Alice',
    displayName: 'Alice',
    canonicalName: 'Alice',
    normalizedKey: 'alice',
    sourceMemoryId: 'm1',
    status: 'ACTIVE',
    generation: 1,
    metadata: { role: 'engineer' },
    createdAt: null,
    updatedAt: null,
    sourceMemoryStatus: 'ACTIVE',
    sourceMemoryValid: true,
    sensitivity: 'PUBLIC',
    nameRedacted: false,
    metadataRedacted: false,
    ...overrides,
  };
}

function edge(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    edgeId: 'e1',
    predicate: 'WORKS_ON',
    relationType: 'WORKS_ON',
    subjectId: 'n1',
    objectId: 'n2',
    status: 'ACTIVE',
    generation: 1,
    confidence: 0.5,
    metadata: null,
    recordedAt: null,
    updatedAt: null,
    sourceCount: 1,
    validSourceCount: 1,
    isValid: true,
    sensitivity: 'PUBLIC',
    metadataRedacted: false,
    sources: [],
    ...overrides,
  };
}

function meta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    page: 1,
    pageSize: 20,
    total: 1,
    totalPages: 1,
    truncated: false,
    scanned: null,
    candidateTotal: null,
    ...overrides,
  };
}

const INIT_PREVIEW = {
  eligibleMemories: 7,
  snapshotAt: '2026-11-20T00:00:00Z',
  graph: { nodes: 4, edges: 2, sources: 2 },
  rulesVersion: 'jkg-init-v1',
  supportedEntityTypes: ['PERSON'],
  supportedRelations: ['WORKS_ON'],
  attributesSupported: false,
  p1Available: true,
  notes: [],
};

function baseState(overrides: MockState = {}): MockState {
  return {
    status: STATUS_READY,
    overview: OVERVIEW,
    desktopOverview: {
      enabled: true,
      state: 'ready',
      status: 'not_extracted',
      nodeCount: 2,
      edgeCount: 1,
      memoryCount: 10,
      activeMemoryCount: 8,
      sourceCount: 1,
      entityCounts: { PERSON: 1, PROJECT: 1, EVENT: 0 },
      updatedAt: '2026-11-20T08:05:00Z',
    },
    desktopBaseUrl: 'http://192.168.1.5:8777',
    offline: false,
    nodes: [node()],
    nodeTotal: 1,
    nodeMeta: meta(),
    edges: [edge()],
    edgeTotal: 1,
    edgeMeta: meta(),
    selectedNode: null,
    loading: false,
    detailLoading: false,
    error: null,
    phase: 'ready',
    nodeQuery: { page: 1, pageSize: 20 },
    edgeQuery: { page: 1, pageSize: 20 },
    refreshStatus: mockRefreshStatus,
    loadOverview: mockLoadOverview,
    loadNodes: mockLoadNodes,
    loadEdges: mockLoadEdges,
    selectNode: mockSelectNode,
    clearError: mockClearError,
    initPreview: INIT_PREVIEW,
    initTasks: [],
    initTask: null,
    initFailures: [],
    initLoading: false,
    initRunning: false,
    initError: null,
    loadInitPreview: mockLoadInitPreview,
    loadInitTasks: mockLoadInitTasks,
    summary: SUMMARY,
    summaryError: null,
    loadSummary: mockLoadSummary,
    loadInitFailures: mockLoadInitFailures,
    createInitTask: mockCreateInitTask,
    runInitTask: mockRunInitTask,
    pauseInitTask: mockPauseInitTask,
    resumeInitTask: mockResumeInitTask,
    cancelInitTask: mockCancelInitTask,
    retryInitTask: mockRetryInitTask,
    retryFailedInitTask: mockRetryFailedInitTask,
    ...overrides,
  };
}

async function renderWorkspace() {
  return render(<JkgWorkspace />);
}

describe('JkgWorkspace · 五种状态', () => {
  beforeEach(() => {
    mockRefreshStatus.mockClear();
    mockLoadOverview.mockClear();
    mockLoadNodes.mockClear();
    mockLoadEdges.mockClear();
    mockSelectNode.mockClear();
    mockClearError.mockClear();
    mockState = baseState();
  });

  afterEach(() => {
    cleanup();
  });

  it('加载中显示 LoadingState 文案', async () => {
    mockState = baseState({ phase: 'idle', status: null, loading: true });
    await renderWorkspace();
    expect(screen.getByText('正在读取知识图谱状态…')).toBeTruthy();
  });

  it('功能关闭时说明未启用且不提供假开关', async () => {
    mockState = baseState({
      phase: 'disabled',
      status: { ...STATUS_READY, state: 'disabled', usable: false },
      overview: null,
      nodes: [],
      nodeTotal: null,
      edges: [],
      edgeTotal: null,
    });
    await renderWorkspace();
    expect(screen.getByText('知识图谱未启用')).toBeTruthy();
    expect(
      screen.getByText(/需要运维在服务端开启后，这里才会显示数据/),
    ).toBeTruthy();
    // 没有"启用"按钮：应用内开关是假承诺。
    expect(screen.queryByText('启用')).toBeNull();
    expect(screen.queryByText('立即开启')).toBeNull();
  });

  it('schema 未就绪时列出缺失表并提供重新检查', async () => {
    mockState = baseState({
      phase: 'schema_not_ready',
      status: {
        ...STATUS_READY,
        state: 'schema_not_ready',
        usable: false,
        schemaReady: false,
        missingTables: ['jkg_nodes', 'jkg_edges'],
      },
      overview: null,
      nodes: [],
      nodeTotal: null,
      edges: [],
      edgeTotal: null,
    });
    await renderWorkspace();

    expect(screen.getByText('知识图谱表结构尚未安装')).toBeTruthy();
    expect(screen.getByText('jkg_nodes')).toBeTruthy();
    expect(screen.getByText('jkg_edges')).toBeTruthy();
    expect(screen.getByText(/只能通过单独的安装器完成/)).toBeTruthy();
    expect(screen.getByText('重新检查')).toBeTruthy();
  });

  it('重新检查按钮触发 refreshStatus', async () => {
    mockState = baseState({
      phase: 'schema_not_ready',
      status: {
        ...STATUS_READY,
        state: 'schema_not_ready',
        usable: false,
        schemaReady: false,
        missingTables: ['jkg_nodes'],
      },
      overview: null,
      nodes: [],
      nodeTotal: null,
      edges: [],
      edgeTotal: null,
    });
    await renderWorkspace();
    await fireEvent.press(screen.getByText('重新检查'));
    expect(mockRefreshStatus).toHaveBeenCalled();
  });

  it('空图显示真实空状态而不是编造数字', async () => {
    mockState = baseState({
      overview: {
        counts: { nodes: 0, edges: 0, sources: 0, invalidatedSources: 0 },
        scannedEdges: 0,
        validEdges: 0,
        invalidEdges: 0,
        truncated: false,
        orphanEdges: [],
      },
      nodes: [],
      nodeTotal: 0,
      nodeMeta: meta({ total: 0, totalPages: 0 }),
      edges: [],
      edgeTotal: 0,
      edgeMeta: meta({ total: 0, totalPages: 0 }),
    });
    await renderWorkspace();
    expect(screen.getByText('暂无知识节点')).toBeTruthy();
    expect(
      screen.getByText(/知识节点会在记忆同步后出现/),
    ).toBeTruthy();
  });

  it('错误态显示 Banner 与重试按钮', async () => {
    mockState = baseState({
      phase: 'error',
      error: '无法连接 JKG 后端，请检查 JME 服务地址或网络。',
      overview: null,
      nodes: [],
      nodeTotal: null,
      edges: [],
      edgeTotal: null,
    });
    await renderWorkspace();
    expect(
      screen.getByText('无法连接 JKG 后端，请检查 JME 服务地址或网络。'),
    ).toBeTruthy();
    expect(screen.getByText('重试')).toBeTruthy();

    await fireEvent.press(screen.getByText('重试'));
    expect(mockClearError).toHaveBeenCalled();
    expect(mockRefreshStatus).toHaveBeenCalled();
  });
});

describe('JkgWorkspace · 纯概览（不渲染节点/关系明细）', () => {
  beforeEach(() => {
    mockRefreshStatus.mockClear();
    mockLoadOverview.mockClear();
    mockLoadSummary.mockClear();
    mockLoadInitTasks.mockClear();
    mockCreateInitTask.mockClear();
    mockRunInitTask.mockClear();
    mockPauseInitTask.mockClear();
    mockState = baseState();
  });

  afterEach(() => {
    cleanup();
  });

  it('ready 时渲染 ACTIVE 概览、实体类型分布与图谱状态', async () => {
    await renderWorkspace();
    expect(screen.getByText('记忆总数')).toBeTruthy();
    expect(screen.getByText('活跃记忆')).toBeTruthy();
    expect(screen.getByText('节点（ACTIVE）')).toBeTruthy();
    expect(screen.getByText('关系（有效）')).toBeTruthy();
    expect(screen.getAllByText('来源').length).toBeGreaterThan(0);
    expect(screen.getByText('实体类型分布')).toBeTruthy();
    expect(screen.getByText('图谱状态')).toBeTruthy();
    expect(screen.getByText('尚未启用图谱抽取')).toBeTruthy();
    expect(mockRefreshStatus).toHaveBeenCalled();
  });

  it('按实体类型显示 ACTIVE 计数', async () => {
    mockState = baseState({
      summary: {
        activeNodes: 12,
        activeEdges: 15,
        entityCounts: { PERSON: 17, PROJECT: 13, EVENT: 19 },
      },
    });
    await renderWorkspace();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('13')).toBeTruthy();
    expect(screen.getByText('19')).toBeTruthy();
  });

  it('服务端截断导致计数为 null 时显示占位符而不是 0', async () => {
    mockState = baseState({
      summary: {
        activeNodes: null,
        activeEdges: null,
        entityCounts: { PERSON: null, PROJECT: null, EVENT: null },
      },
    });
    await renderWorkspace();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
  });

  it('计数读取失败时给出中文错误而不是编造数字', async () => {
    mockState = baseState({ summary: null, summaryError: '读取失败：网络异常' });
    await renderWorkspace();
    expect(screen.getByText('计数读取失败')).toBeTruthy();
    expect(screen.getByText('读取失败：网络异常')).toBeTruthy();
  });

  it('offline 时显示离线模式提示与重新连接按钮', async () => {
    mockState = baseState({
      phase: 'idle',
      offline: true,
      overview: null,
      desktopOverview: null,
    });
    await renderWorkspace();
    expect(screen.getByText('离线模式')).toBeTruthy();
    expect(screen.getByText('连接电脑后查看')).toBeTruthy();
    await fireEvent.press(screen.getByText('重新连接'));
    expect(mockRefreshStatus).toHaveBeenCalled();
  });

  it('不渲染节点或关系明细列表', async () => {
    await renderWorkspace();
    expect(screen.queryByText('Alice')).toBeNull();
    expect(screen.queryByText(/来源已失效/)).toBeNull();
  });

  it('图谱已提取时显示图谱已提取与最近更新时间', async () => {
    mockState = baseState({
      desktopOverview: {
        enabled: true,
        state: 'ready',
        status: 'ready',
        nodeCount: 2,
        edgeCount: 1,
        memoryCount: 10,
        activeMemoryCount: 8,
        sourceCount: 1,
        entityCounts: { PERSON: 1, PROJECT: 1, EVENT: 0 },
        updatedAt: '2026-11-20T08:05:00Z',
      },
    });
    await renderWorkspace();
    expect(screen.getByText('图谱已提取')).toBeTruthy();
    expect(screen.getByText('2026-11-20 08:05')).toBeTruthy();
  });

  it('ready 时展示电脑浏览器管理台地址与复制入口', async () => {
    mockState = baseState({ desktopBaseUrl: 'http://192.168.1.5:8777' });
    await renderWorkspace();
    expect(screen.getByTestId('jkg-admin-card')).toBeTruthy();
    expect(screen.queryByTestId('jkg-detail-note')).toBeNull();
    expect(screen.getByTestId('jkg-admin-url').props.children).toBe(
      'http://192.168.1.5:8777/jkg-admin',
    );
    expect(screen.getByTestId('jkg-copy-admin')).toBeTruthy();
    expect(
      screen.getByText(/数据来自已配对的电脑端内嵌记忆库/),
    ).toBeTruthy();
  });

  it('Base URL 带尾部斜杠时地址不重复拼斜杠', async () => {
    mockState = baseState({ desktopBaseUrl: 'http://192.168.1.5:8777/' });
    await renderWorkspace();
    expect(screen.getByTestId('jkg-admin-url').props.children).toBe(
      'http://192.168.1.5:8777/jkg-admin',
    );
  });

  it('复制地址成功后按钮变为「已复制」并调用剪贴板', async () => {
    mockState = baseState({ desktopBaseUrl: 'http://192.168.1.5:8777' });
    await renderWorkspace();
    await fireEvent.press(screen.getByTestId('jkg-copy-admin'));
    await waitFor(() => expect(screen.getByText('已复制')).toBeTruthy());
    expect(jest.mocked(copyToClipboard)).toHaveBeenCalledWith(
      'http://192.168.1.5:8777/jkg-admin',
    );
  });

  it('立即同步只刷新服务端状态，不发起写入', async () => {
    await renderWorkspace();
    fireEvent.press(screen.getByTestId('jkg-sync'));
    await waitFor(() => expect(mockRefreshStatus).toHaveBeenCalledTimes(2));
    expect(mockCreateInitTask).not.toHaveBeenCalled();
    expect(mockRunInitTask).not.toHaveBeenCalled();
    expect(mockPauseInitTask).not.toHaveBeenCalled();
  });
});

describe('buildJkgAdminUrl', () => {
  it('默认地址直接拼接 /jkg-admin', () => {
    expect(buildJkgAdminUrl('http://192.168.1.5:8777')).toBe(
      'http://192.168.1.5:8777/jkg-admin',
    );
  });

  it('去掉尾部斜杠后再拼接', () => {
    expect(buildJkgAdminUrl('http://192.168.1.5:8777/')).toBe(
      'http://192.168.1.5:8777/jkg-admin',
    );
    expect(buildJkgAdminUrl('http://192.168.1.5:8777///')).toBe(
      'http://192.168.1.5:8777/jkg-admin',
    );
  });

  it('未配置回落到 http://127.0.0.1:7890', () => {
    expect(buildJkgAdminUrl('')).toBe('http://127.0.0.1:7890/jkg-admin');
    expect(buildJkgAdminUrl('   ')).toBe('http://127.0.0.1:7890/jkg-admin');
    expect(buildJkgAdminUrl('')).not.toContain('//jkg-admin');
  });
});

describe('formatTotal', () => {
  it('数字原样返回', async () => {
    expect(formatTotal(0)).toBe('0');
    expect(formatTotal(42)).toBe('42');
  });

  it('null 显示占位符，绝不变成 0', async () => {
    expect(formatTotal(null)).toBe('—');
    expect(formatTotal(null, true)).toBe('—（扫描被截断）');
    expect(formatTotal(null, true)).not.toBe('0');
  });
});
