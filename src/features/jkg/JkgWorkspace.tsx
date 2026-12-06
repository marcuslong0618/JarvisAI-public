import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  GroupedSection,
  LoadingState,
  Row,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useJkgStore, type JkgPhase } from '@/stores/jkgStore';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';
import { copyToClipboard } from '@/utils/clipboard';
import type { JkgStatus } from '@/types/jkg';

/**
 * 知识图谱（iOS 端）纯概览页（UI-POLISH-02）。
 *
 * 产品边界：
 * - 手机端只展示概览：就绪状态、ACTIVE 计数、实体类型分布、最近建图状态；
 * - 节点与关系的明细和搜索不在手机端提供；完整明细由电脑浏览器的
 *   Web 管理台（<base>/jkg-admin）承载，手机端提供地址与复制入口；
 * - 这是只读视图。「立即同步」只刷新服务端状态，不发起任何写入；
 *   历史建图仍由下方的 JkgInitializerSection 按既有流程执行。
 * - `total === null`（服务端扫描截断）显示「—」，绝不当作 0。
 */

export interface JkgWorkspaceProps {
  /** 路由页已有标题时设为 false（默认）。 */
  showHeader?: boolean;
}

const ENTITY_ORDER = [
  { key: 'PERSON', label: '人物' },
  { key: 'PROJECT', label: '项目' },
  { key: 'EVENT', label: '事件' },
] as const;

/**
 * 渲染总数：`null` 是「扫描被截断，未知」，不是 0。
 * 这个函数存在的唯一理由就是不让 `null` 悄悄变成数字。
 */
export function formatTotal(total: number | null, truncated = false): string {
  if (total === null) {
    return truncated ? '—（扫描被截断）' : '—';
  }
  return String(total);
}

const DEFAULT_JME_BASE_URL = 'http://127.0.0.1:7890';

/**
 * 管理台地址：`<JME Base URL 去尾部斜杠>/jkg-admin`。
 * 空值（未配置）回落到本机默认地址，绝不生成 `/jkg-admin` 这样的相对残链。
 */
export function buildJkgAdminUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  const base = trimmed.length > 0 ? trimmed : DEFAULT_JME_BASE_URL;
  return `${base}/jkg-admin`;
}

function formatTimestamp(value: string | null): string {
  if (value === null || value.trim().length === 0) {
    return '—';
  }
  return value.replace('T', ' ').slice(0, 16);
}

function statusPhaseLabel(phase: JkgPhase): string {
  switch (phase) {
    case 'disabled':
      return '知识图谱未启用';
    case 'schema_not_ready':
      return '知识图谱表结构尚未安装';
    case 'ready':
      return '知识图谱已就绪';
    case 'error':
      return '读取失败';
    default:
      return '尚未读取';
  }
}

export function JkgWorkspace({ showHeader = false }: JkgWorkspaceProps) {
  const theme = useColorTheme();
  const [syncing, setSyncing] = useState(false);
  const [adminCopied, setAdminCopied] = useState(false);

  const status = useJkgStore((state) => state.status);
  const overview = useJkgStore((state) => state.overview);
  const desktopOverview = useJkgStore((state) => state.desktopOverview);
  const desktopBaseUrl = useJkgStore((state) => state.desktopBaseUrl);
  const linkedBaseUrl = useDesktopLinkStore((state) => state.baseUrl);
  const summary = useJkgStore((state) => state.summary);
  const summaryError = useJkgStore((state) => state.summaryError);
  const loading = useJkgStore((state) => state.loading);
  const error = useJkgStore((state) => state.error);
  const phase = useJkgStore((state) => state.phase);
  const offline = useJkgStore((state) => state.offline);

  const refreshStatus = useJkgStore((state) => state.refreshStatus);
  const clearError = useJkgStore((state) => state.clearError);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // 「已复制」反馈自动复位，避免残留误导下次点击。
  useEffect(() => {
    if (!adminCopied) {
      return undefined;
    }
    const timer = setTimeout(() => setAdminCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [adminCopied]);

  const onRetry = useCallback(() => {
    clearError();
    void refreshStatus();
  }, [clearError, refreshStatus]);

  const onSync = useCallback(async () => {
    setSyncing(true);
    await refreshStatus();
    setSyncing(false);
  }, [refreshStatus]);

  const adminUrl = buildJkgAdminUrl(linkedBaseUrl ?? desktopBaseUrl ?? '');
  const onCopyAdminUrl = useCallback(async () => {
    const copied = await copyToClipboard(adminUrl);
    if (copied) {
      setAdminCopied(true);
    }
  }, [adminUrl]);

  const isEmptyGraph =
    phase === 'ready' &&
    overview !== null &&
    overview.counts.nodes === 0 &&
    overview.counts.edges === 0;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      style={{ backgroundColor: theme.colors.bg }}
    >
      {showHeader ? (
        <Text style={[styles.header, { color: theme.colors.text }]}>
          知识图谱
        </Text>
      ) : null}

      <Banner
        message="这里是图谱概览。手机端不提供节点与关系的明细或搜索，完整明细请在电脑浏览器打开管理台。"
        title="概览视图"
        variant="info"
      />

      {renderState()}

      {phase === 'ready' ? (
        <>
          {renderOverview()}
          {renderDistribution()}
          {renderLastSync()}
          <Button
            disabled={syncing || loading}
            onPress={() => void onSync()}
            style={styles.action}
            testID="jkg-sync"
            title={syncing ? '同步中…' : '立即同步'}
            variant="primary"
          />
          <Card style={styles.noteCard} testID="jkg-admin-card">
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
              电脑端管理台
            </Text>
            <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
              数据来自已配对的电脑端内嵌记忆库，完整图谱管理请在电脑端操作。
            </Text>
            <View style={styles.adminRow}>
              <Text
                numberOfLines={1}
                style={[styles.adminUrl, { color: theme.colors.text }]}
                testID="jkg-admin-url"
              >
                {adminUrl}
              </Text>
              <Button
                onPress={() => void onCopyAdminUrl()}
                style={styles.adminCopy}
                testID="jkg-copy-admin"
                title={adminCopied ? '已复制' : '复制地址'}
                variant="secondary"
              />
            </View>
          </Card>
        </>
      ) : null}
    </ScrollView>
  );

  function renderState() {
    if (loading && status === null) {
      return <LoadingState label="正在读取知识图谱状态…" />;
    }
    if (offline) {
      return (
        <View>
          <Banner
            actionLabel="重新连接"
            message="离线模式：连接电脑后可查看知识图谱概览"
            onAction={onRetry}
            title="离线模式"
            variant="info"
          />
          <EmptyState
            description="当前未连接电脑端或电脑端暂不可达，请在设置中配对并连接电脑后查看知识图谱概览。"
            icon="desktopcomputer"
            title="连接电脑后查看"
          />
        </View>
      );
    }
    if (phase === 'idle') {
      return <LoadingState label="正在读取知识图谱状态…" />;
    }
    if (phase === 'error') {
      return (
        <Banner
          actionLabel="重试"
          message={error ?? '读取知识图谱失败，请稍后重试。'}
          onAction={onRetry}
          title="读取失败"
          variant="danger"
        />
      );
    }
    if (phase === 'disabled') {
      return (
        <EmptyState
          description="知识图谱是可选模块，默认关闭。需要运维在服务端开启后，这里才会显示数据；应用内没有开关可以代替那一步。"
          icon="lock"
          title="知识图谱未启用"
        />
      );
    }
    if (phase === 'schema_not_ready') {
      const missing = status?.missingTables ?? [];
      return (
        <Card>
          <Text style={[styles.cardTitle, { color: theme.colors.text }]}>
            知识图谱表结构尚未安装
          </Text>
          <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
            服务端已启用该模块，但数据库里还缺少所需的表。建表是一项独立、需要审批的操作，只能通过单独的安装器完成，应用不会自动建表。
          </Text>
          {missing.length > 0 ? (
            <View style={styles.list}>
              <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                缺失的表：
              </Text>
              {missing.map((table) => (
                <Text
                  key={table}
                  style={[styles.mono, { color: theme.colors.text }]}
                >
                  {table}
                </Text>
              ))}
            </View>
          ) : null}
          <Button
            onPress={onRetry}
            style={styles.action}
            title="重新检查"
            variant="secondary"
          />
        </Card>
      );
    }
    if (isEmptyGraph) {
      return (
        <EmptyState
          description="知识节点会在记忆同步后出现，也可以在下方从历史记忆建图。当前库里既没有节点也没有关系。"
          icon="sparkles"
          title="暂无知识节点"
        />
      );
    }
    return null;
  }

  function renderOverview() {
    if (overview === null) {
      return null;
    }
    return (
      <GroupedSection title="概览">
        {summaryError !== null ? (
          <Banner message={summaryError} title="计数读取失败" variant="warning" />
        ) : null}
        <Row
          title="记忆总数"
          value={String(desktopOverview?.memoryCount ?? 0)}
        />
        <Row
          title="活跃记忆"
          value={String(desktopOverview?.activeMemoryCount ?? 0)}
        />
        <Row
          title="节点（ACTIVE）"
          value={formatTotal(summary?.activeNodes ?? null)}
        />
        <Row
          title="关系（有效）"
          value={formatTotal(summary?.activeEdges ?? null)}
        />
        <Row title="来源" value={String(overview.counts.sources)} />
      </GroupedSection>
    );
  }

  function renderDistribution() {
    return (
      <GroupedSection
        footer="只统计 ACTIVE 节点；服务端扫描截断时显示“—”，不会当作 0。"
        title="实体类型分布"
      >
        {ENTITY_ORDER.map((entity) => (
          <Row
            key={entity.key}
            title={entity.label}
            value={formatTotal(summary?.entityCounts[entity.key] ?? null)}
          />
        ))}
      </GroupedSection>
    );
  }

  function renderLastSync() {
    const graphStatusLabel =
      desktopOverview?.status === 'ready' ? '图谱已提取' : '尚未启用图谱抽取';
    return (
      <GroupedSection
        footer="显示电脑端内嵌记忆库的图谱状态与最近更新时间。"
        title="图谱状态"
      >
        <Row title="抽取状态" value={graphStatusLabel} />
        <Row
          title="最近更新"
          value={formatTimestamp(desktopOverview?.updatedAt ?? null)}
        />
      </GroupedSection>
    );
  }

  }

/** 供外部（测试）复用的辅助函数。 */
export function jkgStatusLabel(status: JkgStatus | null): string {
  if (status === null) {
    return '尚未读取';
  }
  return statusPhaseLabel(status.state === 'ready' ? 'ready' : status.state);
}

const styles = StyleSheet.create({
  action: {
    marginTop: spacing.md,
    marginHorizontal: spacing.lg,
  },
  adminCopy: {
    minHeight: 36,
  },
  adminRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  adminUrl: {
    ...typography.footnote,
    flex: 1,
  },
  body: {
    ...typography.body,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  cardTitle: {
    ...typography.title2,
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  content: {
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  header: {
    ...typography.largeTitle,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  label: {
    ...typography.caption,
  },
  list: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  mono: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
  },
  noteCard: {
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
});
