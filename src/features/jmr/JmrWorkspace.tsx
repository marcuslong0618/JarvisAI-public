import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  GroupedSection,
  LoadingState,
  Row,
} from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { JmrAutoExecuteSection } from '@/features/jmr/JmrAutoExecuteSection';
import { useJmeStore } from '@/stores/jmeStore';
import { useJmeManagementStore } from '@/stores/jmeManagementStore';
import {
  useJmrStore,
  type JmrPhase,
  type JmrStatusFilter,
} from '@/stores/jmrStore';
import type { JmeCandidate } from '@/types/jme';
import type {
  JmrProposal,
  JmrProposalDetail,
  JmrProposalStatus,
  JmrReviewDecision,
  JmrReviewResponse,
  JmrRun,
} from '@/types/jmr';
import {
  approvalCopy,
  buildCareCounts,
  buildCareHistory,
  buildMaintenanceRows,
  formatConfidence,
  formatDateTime,
  isExpired,
  parseSnapshot,
  phaseLabel,
  proposalExplanation,
  proposalHeadline,
  relativeTime,
  ruleLabel,
  shortMemoryId,
  shortProposalId,
  statusLabel,
  type CareHistoryItem,
  type CareTone,
  type SnapshotMemory,
} from './memoryCareModel';

/**
 * JarvisAI 智能记忆整理中心（JARVIS-NEXT-01-A）。
 *
 * 产品边界：
 * - 普通记忆由 JME 自动维护，这里不逐条要求用户审核；
 * - JMR 只读取授权数据、发现差异并提出建议，绝不直接改写权威记忆；
 * - 所有“确认/忽略”都调用真实 JMR 审核接口，由服务端决定结果；
 * - 没有数据时显示真实空状态，不使用演示数字。
 */

export interface JmrWorkspaceProps {
  /** 记忆 Tab 已有页面标题时设为 false（默认）。 */
  showHeader?: boolean;
}

const STATUS_FILTERS: readonly { value: JmrStatusFilter; label: string }[] = [
  { value: 'PENDING', label: '待确认' },
  { value: 'APPROVED', label: '已确认' },
  { value: 'REJECTED', label: '已忽略' },
  { value: 'VOID', label: '已失效' },
  { value: 'ALL', label: '全部' },
];

const TONE_COLORS: Record<CareTone, string> = {
  ok: '#16A34A',
  info: '#6E6E73',
  warn: '#D97706',
  danger: '#DC2626',
};

export function JmrWorkspace({ showHeader = false }: JmrWorkspaceProps) {
  const theme = useColorTheme();
  const jmeEnabled = useJmeStore((state) => state.settings.enabled);

  const overview = useJmeManagementStore((state) => state.overview);
  const governance = useJmeManagementStore((state) => state.governance);
  const careError = useJmeManagementStore((state) => state.error);
  const careLoading = useJmeManagementStore((state) => state.loading);
  const candidates = useJmeManagementStore((state) => state.candidates);
  const loadOverview = useJmeManagementStore((state) => state.loadOverview);
  const loadCandidates = useJmeManagementStore((state) => state.loadCandidates);
  const reviewCandidate = useJmeManagementStore(
    (state) => state.reviewCandidate,
  );
  const previewGovernance = useJmeManagementStore(
    (state) => state.previewGovernance,
  );
  const runGovernance = useJmeManagementStore((state) => state.runGovernance);
  const governanceBusy = useJmeManagementStore((state) => state.governanceBusy);
  const governanceMessage = useJmeManagementStore(
    (state) => state.governanceMessage,
  );

  const statusInfo = useJmrStore((state) => state.statusInfo);
  const statusPhase = useJmrStore((state) => state.statusPhase);
  const statusError = useJmrStore((state) => state.statusError);
  const pendingTotal = useJmrStore((state) => state.pendingTotal);
  const proposals = useJmrStore((state) => state.proposals);
  const proposalsTotal = useJmrStore((state) => state.proposalsTotal);
  const proposalsPage = useJmrStore((state) => state.proposalsPage);
  const proposalsPageSize = useJmrStore((state) => state.proposalsPageSize);
  const proposalsStatusFilter = useJmrStore(
    (state) => state.proposalsStatusFilter,
  );
  const proposalsPhase = useJmrStore((state) => state.proposalsPhase);
  const proposalsError = useJmrStore((state) => state.proposalsError);
  const selectedProposalId = useJmrStore((state) => state.selectedProposalId);
  const detail = useJmrStore((state) => state.detail);
  const detailPhase = useJmrStore((state) => state.detailPhase);
  const detailError = useJmrStore((state) => state.detailError);
  const historyProposals = useJmrStore((state) => state.historyProposals);
  const historyError = useJmrStore((state) => state.historyError);
  const reviewPhase = useJmrStore((state) => state.reviewPhase);
  const reviewError = useJmrStore((state) => state.reviewError);
  const reviewReceipt = useJmrStore((state) => state.reviewReceipt);
  const reviewProposalId = useJmrStore((state) => state.reviewProposalId);
  const runs = useJmrStore((state) => state.runs);
  const runsPhase = useJmrStore((state) => state.runsPhase);
  const runsError = useJmrStore((state) => state.runsError);
  const controlPhase = useJmrStore((state) => state.controlPhase);
  const controlTaskId = useJmrStore((state) => state.controlTaskId);
  const controlError = useJmrStore((state) => state.controlError);
  const controlMessage = useJmrStore((state) => state.controlMessage);

  const loadStatus = useJmrStore((state) => state.loadStatus);
  const loadProposals = useJmrStore((state) => state.loadProposals);
  const setProposalsStatusFilter = useJmrStore(
    (state) => state.setProposalsStatusFilter,
  );
  const loadHistoryProposals = useJmrStore(
    (state) => state.loadHistoryProposals,
  );
  const loadDetail = useJmrStore((state) => state.loadDetail);
  const clearDetail = useJmrStore((state) => state.clearDetail);
  const loadRuns = useJmrStore((state) => state.loadRuns);
  const review = useJmrStore((state) => state.review);
  const controlRun = useJmrStore((state) => state.controlRun);

  const [listExpanded, setListExpanded] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [detailVisible, setDetailVisible] = useState(false);
  const [pendingDecision, setPendingDecision] =
    useState<JmrReviewDecision | null>(null);
  const [reason, setReason] = useState('');

  const reload = useCallback(
    async (filter: JmrStatusFilter = 'PENDING') => {
      if (!jmeEnabled) {
        return;
      }
      await Promise.allSettled([
        loadStatus(),
        loadProposals({ status: filter, page: 1, pageSize: 10 }),
        loadHistoryProposals(),
        loadOverview(),
        loadCandidates(),
      ]);
    },
    [
      jmeEnabled,
      loadCandidates,
      loadHistoryProposals,
      loadOverview,
      loadProposals,
      loadStatus,
    ],
  );

  useEffect(() => {
    void reload('PENDING');
  }, [reload]);

  const counts = useMemo(() => buildCareCounts(governance), [governance]);
  const maintenance = useMemo(
    () =>
      buildMaintenanceRows({
        jmeEnabled,
        governance,
        jmrPhase: statusPhase,
        jmrConnected: statusPhase === 'ready',
        jmrAutomaticExecutionAuthorized:
          statusInfo?.automatic_execution_authorized ?? null,
        jmrBreakerTripped: statusInfo?.breaker_tripped ?? null,
        jmrSchemaInstalled: statusInfo?.p1_schema_installed ?? null,
        counts,
      }),
    [counts, governance, jmeEnabled, statusInfo, statusPhase],
  );
  const tone = useMemo(() => {
    if (maintenance.some((row) => row.tone === 'danger')) {
      return { label: '需要检查', tone: 'danger' as CareTone };
    }
    if (maintenance.some((row) => row.tone === 'warn')) {
      return { label: '部分受限', tone: 'warn' as CareTone };
    }
    return { label: '维护正常', tone: 'ok' as CareTone };
  }, [maintenance]);

  const conflictCandidates = useMemo(
    () =>
      candidates.filter(
        (item) => item.status === 'PENDING' && item.conflicts_with !== null,
      ),
    [candidates],
  );
  const sensitivePending =
    governance?.pending_sensitive ?? overview.sensitivePending;
  const issues =
    (pendingTotal ?? 0) + conflictCandidates.length + sensitivePending;

  const history = useMemo(
    () => buildCareHistory(governance, historyProposals, 6),
    [governance, historyProposals],
  );

  const totalPages = Math.max(1, Math.ceil(proposalsTotal / proposalsPageSize));
  const isProposalLoading =
    (proposalsPhase === 'loading' || proposalsPhase === 'idle') &&
    proposals.length === 0;
  const jmrUnavailable =
    statusPhase !== 'ready' && statusPhase !== 'loading' && statusPhase !== 'idle';

  const openDetail = (proposalId: string) => {
    setReason('');
    setPendingDecision(null);
    setDetailVisible(true);
    void loadDetail(proposalId);
  };

  const closeDetail = () => {
    setPendingDecision(null);
    setDetailVisible(false);
    clearDetail();
  };

  const confirmDecision = () => {
    if (detail === null || pendingDecision === null) {
      return;
    }
    void review(detail.proposal_id, pendingDecision, reason).then(() => {
      setPendingDecision(null);
    });
  };

  const confirmGovernance = useCallback(
    (kind: 'merge' | 'expire') => {
      void (async () => {
        const preview = await previewGovernance(kind);
        if (preview === null) {
          return;
        }
        Alert.alert(
          kind === 'merge' ? '整理重复记忆？' : '处理过期记忆？',
          preview,
          [
            { text: '取消', style: 'cancel' },
            {
              text: kind === 'merge' ? '开始整理' : '归档过期',
              onPress: () => {
                void runGovernance(kind);
              },
            },
          ],
          { cancelable: true },
        );
      })();
    },
    [previewGovernance, runGovernance],
  );

  const toggleAdvanced = () => {
    const next = !advancedOpen;
    setAdvancedOpen(next);
    if (next && !runsLoaded) {
      setRunsLoaded(true);
      void loadRuns();
    }
  };

  const preview = proposals
    .filter((proposal) => proposal.status === 'PENDING')
    .slice(0, 3);
  const careTint =
    theme.colorScheme === 'dark' ? theme.colors.bgElevated : theme.colors.bgSecondary;
  const careTintSecondary =
    theme.colorScheme === 'dark' ? theme.colors.bgSecondary : theme.colors.controlBg;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={styles.root}
    >
      {showHeader ? (
        <Text style={[styles.pageTitle, { color: theme.colors.text }]}>
          智能记忆整理
        </Text>
      ) : null}

      <Card style={[styles.hero, { backgroundColor: careTint }]}>
        <View
          style={[styles.heroGlow, { backgroundColor: careTintSecondary }]}
        />
        <View style={styles.heroHeader}>
          <View style={styles.heroTitleBlock}>
            <Text style={[styles.kicker, { color: theme.colors.accent }]}>
              JARVIS · 记忆整理
            </Text>
            <Text style={[styles.heroTitle, { color: theme.colors.text }]}>
              贾维斯在替你维护记忆
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: theme.colors.bgElevated },
            ]}
          >
            <View
              style={[
                styles.dot,
                { backgroundColor: TONE_COLORS[tone.tone] },
              ]}
            />
            <Text style={[styles.statusPillText, { color: theme.colors.text }]}>
              {tone.label}
            </Text>
          </View>
        </View>
        <Text style={[styles.heroBody, { color: theme.colors.textSecondary }]}>
          普通事实会自动保存、更新和去重。只有系统无法确定的情况，才会请你判断。
        </Text>

        <View style={styles.statGrid}>
          <Stat
            label="长期记忆"
            value={counts.activeMemories}
            caption="当前生效"
          />
          <Stat
            label="自动保存"
            value={counts.autoSaved}
            caption="累计"
          />
          <Stat label="自动合并" value={counts.merged} caption="累计" />
          <Stat
            label="待确认"
            value={pendingTotal}
            caption={issues > 0 ? '需要你留意' : '暂无'}
          />
        </View>

        <View style={styles.heroFooter}>
          <Text style={[styles.heroHint, { color: theme.colors.textSecondary }]}>
            最近一次整理：{relativeTime(counts.lastGovernanceAt)}
          </Text>
          <Button
            disabled={careLoading || statusPhase === 'loading'}
            onPress={() => void reload(proposalsStatusFilter)}
            style={styles.refreshButton}
            title={careLoading ? '读取中…' : '刷新'}
            variant="secondary"
          />
        </View>
        {governance !== null ? (
          <Text style={[styles.recentLine, { color: theme.colors.textTertiary }]}>
            最近 10 条治理记录：保存 {counts.recentAutoSaved ?? 0} · 更新{' '}
            {counts.recentAutoUpdated ?? 0} · 合并{' '}
            {counts.recentAutoMerged ?? 0} · 归档{' '}
            {counts.recentAutoExpired ?? 0}
          </Text>
        ) : null}
      </Card>

      {!jmeEnabled ? (
        <Banner
          message="在设置中启用 JME 后，普通记忆会自动保存，这里也会显示真实的整理状态。"
          title="长期记忆未连接"
          variant="warning"
        />
      ) : null}
      {careError !== null ? (
        <Banner message={careError} title="记忆状态读取失败" variant="danger" />
      ) : null}
      {jmeEnabled && jmrUnavailable ? (
        <Banner
          actionLabel="重试"
          message={
            statusError ??
            'JMR 整理建议暂时不可用。已保存的记忆不受影响，普通记忆仍由 JME 维护。'
          }
          onAction={() => void reload(proposalsStatusFilter)}
          title={`整理建议：${phaseLabel(statusPhase)}`}
          variant="warning"
        />
      ) : null}

      <CareSection title="记忆维护状态">
        <Card style={styles.maintenanceCard}>
          {maintenance.map((row, index) => (
            <View
              key={row.key}
              style={[
                styles.maintenanceRow,
                index > 0 && {
                  borderTopColor: theme.colors.separator,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View
                style={[
                  styles.dot,
                  { backgroundColor: TONE_COLORS[row.tone], marginTop: 6 },
                ]}
              />
              <View style={styles.maintenanceText}>
                <View style={styles.maintenanceHeader}>
                  <Text
                    style={[styles.maintenanceLabel, { color: theme.colors.text }]}
                  >
                    {row.label}
                  </Text>
                  <Text
                    style={[
                      styles.maintenanceValue,
                      { color: TONE_COLORS[row.tone] },
                    ]}
                  >
                    {row.value}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.maintenanceDetail,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {row.detail}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      </CareSection>

      <CareSection
        title="需要你留意"
        hint="只有系统无法安全决定的事项才会出现在这里。"
      >
        {issues === 0 ? (
          <Card style={styles.emptyCare}>
            <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>
              目前没有需要你判断的问题
            </Text>
            <Text
              style={[styles.emptyBody, { color: theme.colors.textSecondary }]}
            >
              贾维斯会继续自动维护普通记忆。新的差异只会在无法安全判断时出现。
            </Text>
          </Card>
        ) : (
          <>
            {pendingTotal !== null && pendingTotal > 0 ? (
              <Card style={styles.issueCard}>
                <View style={styles.issueHeader}>
                  <View
                    style={[
                      styles.issueIcon,
                      { backgroundColor: theme.colors.controlBg },
                    ]}
                  >
                    <Text style={{ color: theme.colors.warning, fontSize: 18 }}>
                      !
                    </Text>
                  </View>
                  <View style={styles.issueTitleBlock}>
                    <Text style={[styles.issueTitle, { color: theme.colors.text }]}>
                      记忆差异 {pendingTotal} 条
                    </Text>
                    <Text
                      style={[
                        styles.issueBody,
                        { color: theme.colors.textSecondary },
                      ]}
                    >
                      两条记忆在说同一件事，但内容不完全一样。系统没有自动覆盖任何一条。
                    </Text>
                  </View>
                </View>
                {preview.map((proposal) => (
                  <Pressable
                    accessibilityRole="button"
                    key={proposal.proposal_id}
                    onPress={() => openDetail(proposal.proposal_id)}
                    style={({ pressed }) => [
                      styles.previewRow,
                      { borderTopColor: theme.colors.separator },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.previewText}>
                      <Text
                        numberOfLines={1}
                        style={[styles.previewTitle, { color: theme.colors.text }]}
                      >
                        {proposalHeadline(proposal)}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.previewMeta,
                          { color: theme.colors.textTertiary },
                        ]}
                      >
                        {ruleLabel(proposal.rule)} ·{' '}
                        {relativeTime(proposal.created_at)}
                      </Text>
                    </View>
                    <Text style={[styles.chevron, { color: theme.colors.textTertiary }]}>
                      ›
                    </Text>
                  </Pressable>
                ))}
                <Button
                  onPress={() => setListExpanded((value) => !value)}
                  style={styles.issueAction}
                  title={
                    listExpanded
                      ? '收起完整列表'
                      : `查看全部 ${pendingTotal} 条`
                  }
                  variant="secondary"
                />
              </Card>
            ) : null}

            {sensitivePending > 0 ? (
              <Card style={styles.issueCard}>
                <Text style={[styles.issueTitle, { color: theme.colors.text }]}>
                  已保护 {sensitivePending} 条敏感信息
                </Text>
                <Text
                  style={[styles.issueBody, { color: theme.colors.textSecondary }]}
                >
                  这些内容没有自动写入长期记忆。当前版本不提供应用内敏感授权，系统会继续保持保护。
                </Text>
              </Card>
            ) : null}

            {conflictCandidates.length > 0 ? (
              <Card style={styles.issueCard}>
                <Text style={[styles.issueTitle, { color: theme.colors.text }]}>
                  待确认的记忆冲突 {conflictCandidates.length} 条
                </Text>
                <Text
                  style={[styles.issueBody, { color: theme.colors.textSecondary }]}
                >
                  同一属性出现了不同内容。系统保留了旧记忆，没有自动采用新内容。
                </Text>
                {conflictCandidates.slice(0, 3).map((candidate) => (
                  <CandidateRow
                    candidate={candidate}
                    key={candidate.id}
                    onDecision={reviewCandidate}
                  />
                ))}
                {conflictCandidates.length > 3 ? (
                  <Text
                    style={[
                      styles.hint,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    还有 {conflictCandidates.length - 3} 条，可稍后处理。
                  </Text>
                ) : null}
              </Card>
            ) : null}
          </>
        )}
      </CareSection>

      {listExpanded ? (
        <CareSection
          title="全部整理建议"
          hint="建议只是建议：未确认前不会改写任何记忆。"
        >
          <ScrollView
            contentContainerStyle={styles.filters}
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
          >
            {STATUS_FILTERS.map((option) => (
              <FilterChip
                key={option.value}
                label={option.label}
                onPress={() => {
                  void setProposalsStatusFilter(option.value);
                }}
                selected={proposalsStatusFilter === option.value}
              />
            ))}
          </ScrollView>

          {statusError !== null && jmrUnavailable ? (
            <Banner
              actionLabel="重试"
              message={statusError}
              onAction={() => void reload(proposalsStatusFilter)}
              title={phaseLabel(statusPhase)}
              variant="danger"
            />
          ) : null}
          {proposalsError !== null && proposals.length > 0 ? (
            <Banner
              actionLabel="重试"
              message={proposalsError}
              onAction={() =>
                void loadProposals({
                  status: proposalsStatusFilter,
                  page: proposalsPage,
                })
              }
              title="列表刷新失败"
              variant="warning"
            />
          ) : null}

          {isProposalLoading ? (
            <View style={styles.inlineLoading}>
              <ActivityIndicator color={theme.colors.accent} />
              <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
                正在读取整理建议…
              </Text>
            </View>
          ) : proposals.length === 0 ? (
            <EmptyState
              actionLabel={jmrUnavailable ? '重新连接' : '刷新'}
              description={
                proposalsError ??
                (jmrUnavailable
                  ? 'JMR 未连接或配置不完整，无法读取真实建议。已保存的记忆不受影响。'
                  : proposalsStatusFilter === 'PENDING'
                    ? '当前没有需要确认的记忆差异。'
                    : '当前筛选条件下没有记录。')
              }
              icon="checkmark.circle"
              onAction={() => void reload(proposalsStatusFilter)}
              title={
                jmrUnavailable
                  ? phaseLabel(statusPhase)
                  : proposalsStatusFilter === 'PENDING'
                    ? '没有待确认的差异'
                    : '没有记录'
              }
            />
          ) : (
            <View style={styles.list}>
              {proposals.map((proposal) => (
                <ProposalCard
                  key={proposal.proposal_id}
                  onPress={() => openDetail(proposal.proposal_id)}
                  proposal={proposal}
                />
              ))}
            </View>
          )}

          {proposalsTotal > proposalsPageSize ? (
            <View style={styles.pagination}>
              <Button
                disabled={proposalsPage <= 1 || proposalsPhase === 'loading'}
                onPress={() =>
                  void loadProposals({
                    status: proposalsStatusFilter,
                    page: proposalsPage - 1,
                  })
                }
                style={styles.pageButton}
                title="上一页"
                variant="secondary"
              />
              <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
                第 {proposalsPage} / {totalPages} 页
              </Text>
              <Button
                disabled={
                  proposalsPage >= totalPages || proposalsPhase === 'loading'
                }
                onPress={() =>
                  void loadProposals({
                    status: proposalsStatusFilter,
                    page: proposalsPage + 1,
                  })
                }
                style={styles.pageButton}
                title="下一页"
                variant="secondary"
              />
            </View>
          ) : null}
        </CareSection>
      ) : null}

      <CareSection
        title="整理历史"
        hint="已完成的操作与仅生成的建议分开记录。待确认事项不计入已完成。"
      >
        <Card style={styles.historyCard}>
          {history.length === 0 ? (
            <Text
              style={[styles.emptyBody, { color: theme.colors.textSecondary }]}
            >
              还没有整理记录。自动保存、更新、合并或处理建议后，会显示在这里。
            </Text>
          ) : (
            history.map((item, index) => (
              <HistoryRow
                first={index === 0}
                item={item}
                key={item.key}
              />
            ))
          )}
        </Card>
        {historyError !== null ? (
          <Text style={[styles.hint, { color: theme.colors.warning }]}>
            {historyError}
          </Text>
        ) : null}
      </CareSection>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: advancedOpen }}
        onPress={toggleAdvanced}
        style={({ pressed }) => [
          styles.advancedToggle,
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.advancedTitle, { color: theme.colors.textSecondary }]}>
          高级诊断与维护工具
        </Text>
        <Text style={[styles.chevron, { color: theme.colors.textTertiary }]}>
          {advancedOpen ? '⌄' : '›'}
        </Text>
      </Pressable>

      {advancedOpen ? (
        <>
          <GroupedSection title="服务状态">
            <Row title="JMR 连接" value={phaseLabel(statusPhase)} />
            <Row
              title="自动执行"
              value={
                statusInfo === null
                  ? '未提供'
                  : statusInfo.automatic_execution_authorized
                    ? '已授权（异常）'
                    : '未授权'
              }
            />
            <Row
              title="P1 任务表"
              value={
                statusInfo === null
                  ? '未提供'
                  : statusInfo.p1_schema_installed
                    ? '已安装'
                    : '缺失'
              }
            />
            <Row
              title="过期待处理"
              value={statusInfo === null ? '未提供' : String(statusInfo.expired_pending)}
            />
            <Row
              title="熔断器"
              value={
                statusInfo === null
                  ? '未提供'
                  : statusInfo.breaker_tripped
                    ? '已触发'
                    : '正常'
              }
            />
            <Row
              title="算法版本"
              value={statusInfo?.algorithm_version || '未提供'}
            />
            <Row title="待审核总数" value={pendingTotal === null ? '未提供' : String(pendingTotal)} />
          </GroupedSection>

          {statusInfo !== null && statusInfo.notes.length > 0 ? (
            <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
              服务端备注：{statusInfo.notes.join(' · ')}
            </Text>
          ) : null}

          <JmrAutoExecuteSection />

          <GroupedSection
            footer="审核使用共享 API Token；服务端会记录为“身份未验证”，不代表具体自然人。"
            title="审核身份"
          >
            <Row title="认证方式" value="共享 API Token" />
            <Row title="身份验证" value="未验证（NOT_VERIFIED）" />
          </GroupedSection>

          <GroupedSection
            footer="这些工具只处理已写入的重复/过期记忆，不触碰待确认建议。"
            title="维护工具"
          >
            <Row
              onPress={() => confirmGovernance('merge')}
              title="检查并整理重复记忆"
              value={governanceBusy ? '处理中…' : '预览后执行'}
            />
            <Row
              onPress={() => confirmGovernance('expire')}
              title="检查并归档过期记忆"
              value={governanceBusy ? '处理中…' : '预览后执行'}
            />
          </GroupedSection>
          {governanceMessage !== null ? (
            <Banner message={governanceMessage} title="维护结果" variant="success" />
          ) : null}

          <GroupedSection
            footer="运行记录从提案的 task_id 推导；后端没有任务列表接口。"
            title="最近运行"
          >
            {runsPhase === 'loading' && runs.length === 0 ? (
              <Row title="读取中" value="…" />
            ) : runs.length === 0 ? (
              <Row title="运行记录" value="暂无" />
            ) : (
              runs.map((run) => <RunRow key={run.task_id} run={run} />)
            )}
          </GroupedSection>
          {runsError !== null ? (
            <Text style={[styles.hint, { color: theme.colors.warning }]}>
              {runsError}
            </Text>
          ) : null}
          {controlMessage !== null ? (
            <Banner message={controlMessage} title="运行控制回执" variant="success" />
          ) : null}
          {controlError !== null ? (
            <Banner message={controlError} title="运行控制失败" variant="danger" />
          ) : null}
          {runs.length > 0 ? (
            <View style={styles.runActions}>
              {runs.map((run) => (
                <View key={`controls-${run.task_id}`} style={styles.runControlBlock}>
                  <Text
                    numberOfLines={1}
                    style={[styles.hint, { color: theme.colors.textSecondary }]}
                  >
                    {run.task_id}
                  </Text>
                  <RunControls
                    busy={
                      controlPhase === 'submitting' &&
                      controlTaskId === run.task_id
                    }
                    onAction={(action) => {
                      if (action === 'cancel') {
                        Alert.alert(
                          '取消 JMR 运行？',
                          `将请求取消任务 ${run.task_id}。已产生的建议不会被删除。`,
                          [
                            { text: '返回', style: 'cancel' },
                            {
                              text: '取消运行',
                              style: 'destructive',
                              onPress: () =>
                                void controlRun(run.task_id, 'cancel'),
                            },
                          ],
                        );
                        return;
                      }
                      void controlRun(run.task_id, action);
                    }}
                    run={run}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}

      <DetailModal
        decision={pendingDecision}
        detail={detail}
        error={detailError}
        onChangeReason={setReason}
        onClose={closeDetail}
        onConfirmDecision={confirmDecision}
        onRequestDecision={setPendingDecision}
        onRetry={() => {
          if (selectedProposalId !== null) {
            void loadDetail(selectedProposalId);
          }
        }}
        onCancelDecision={() => setPendingDecision(null)}
        phase={detailPhase}
        reason={reason}
        reviewError={reviewError}
        reviewPhase={reviewPhase}
        reviewProposalId={reviewProposalId}
        reviewReceipt={reviewReceipt}
        visible={detailVisible}
      />
    </ScrollView>
  );
}

function CareSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
          {title}
        </Text>
        {hint !== undefined ? (
          <Text style={[styles.sectionHint, { color: theme.colors.textTertiary }]}>
            {hint}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Stat({
  label,
  value,
  caption,
}: {
  label: string;
  value: number | null;
  caption: string;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: theme.colors.accent }]}>
        {value === null ? '—' : String(Math.max(0, value))}
      </Text>
      <Text style={[styles.statLabel, { color: theme.colors.text }]}>
        {label}
      </Text>
      <Text style={[styles.statCaption, { color: theme.colors.textTertiary }]}>
        {caption}
      </Text>
    </View>
  );
}

function FilterChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useColorTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected
            ? theme.colors.accent
            : theme.colors.controlBg,
        },
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.chipText,
          {
            color: selected
              ? theme.colors.userBubbleText
              : theme.colors.textSecondary,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function ProposalCard({
  proposal,
  onPress,
}: {
  proposal: JmrProposal;
  onPress: () => void;
}) {
  const theme = useColorTheme();
  const expired = proposal.status === 'PENDING' && isExpired(proposal.expires_at);
  return (
    <Card
      accessibilityLabel={`查看建议 ${proposal.proposal_id}`}
      onPress={onPress}
      style={styles.proposalCard}
    >
      <View style={styles.proposalHeader}>
        <Tag
          color={
            proposal.rule === 'CORRUPT'
              ? theme.colors.danger
              : theme.colors.accent
          }
          label={ruleLabel(proposal.rule)}
        />
        <Tag
          color={
            proposal.status === 'PENDING'
              ? theme.colors.warning
              : proposal.status === 'REJECTED'
                ? theme.colors.textTertiary
                : theme.colors.success
          }
          label={statusLabel(proposal.status)}
        />
        {expired ? <Tag color={theme.colors.danger} label="已过期" /> : null}
        <Text style={[styles.proposalDate, { color: theme.colors.textTertiary }]}>
          {relativeTime(proposal.created_at)}
        </Text>
      </View>
      <Text style={[styles.proposalTitle, { color: theme.colors.text }]}>
        {proposalHeadline(proposal)}
      </Text>
      <Text style={[styles.proposalMeta, { color: theme.colors.textSecondary }]}>
        {proposalExplanation(proposal)}
      </Text>
      <View style={styles.proposalFooter}>
        <Text style={[styles.proposalMeta, { color: theme.colors.textTertiary }]}>
          建议 {shortProposalId(proposal.proposal_id)}
          {proposal.confidence !== null
            ? ` · 可信度 ${formatConfidence(proposal.confidence)}`
            : ''}
        </Text>
        <Text style={[styles.chevron, { color: theme.colors.textTertiary }]}>
          ›
        </Text>
      </View>
    </Card>
  );
}

function CandidateRow({
  candidate,
  onDecision,
}: {
  candidate: JmeCandidate;
  onDecision: (id: string, decision: 'approve' | 'reject') => Promise<void>;
}) {
  const theme = useColorTheme();
  return (
    <View style={[styles.candidate, { borderTopColor: theme.colors.separator }]}>
      <Text style={[styles.candidateContent, { color: theme.colors.text }]}>
        {candidate.content}
      </Text>
      <Text style={[styles.candidateMeta, { color: theme.colors.textTertiary }]}>
        新内容 · 可信度 {formatConfidence(candidate.confidence)}
      </Text>
      <View style={styles.candidateActions}>
        <Button
          onPress={() => void onDecision(candidate.id, 'reject')}
          style={styles.candidateButton}
          title="保留旧值"
          variant="secondary"
        />
        <Button
          onPress={() => {
            Alert.alert(
              '保存新内容？',
              '新内容会新增一条记忆，原记忆不会被删除。如需替换旧值，请先在「记忆」页修改原记忆。',
              [
                { text: '取消', style: 'cancel' },
                {
                  text: '保存新内容',
                  onPress: () => void onDecision(candidate.id, 'approve'),
                },
              ],
            );
          }}
          style={styles.candidateButton}
          title="保存新内容"
        />
      </View>
    </View>
  );
}

function HistoryRow({
  item,
  first,
}: {
  item: CareHistoryItem;
  first: boolean;
}) {
  const theme = useColorTheme();
  const color =
    item.state === 'done'
      ? theme.colors.success
      : item.state === 'reviewed'
        ? theme.colors.accent
        : theme.colors.textTertiary;
  const stateLabel =
    item.state === 'done'
      ? '已完成'
      : item.state === 'reviewed'
        ? '已处理'
        : '已失效';
  return (
    <View
      style={[
        styles.historyRow,
        !first && {
          borderTopColor: theme.colors.separator,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: color, marginTop: 6 }]} />
      <View style={styles.historyText}>
        <View style={styles.historyHeader}>
          <Text style={[styles.historyTitle, { color: theme.colors.text }]}>
            {item.title}
          </Text>
          <Text style={[styles.historyState, { color }]}>{stateLabel}</Text>
        </View>
        <Text style={[styles.historyDetail, { color: theme.colors.textSecondary }]}>
          {item.detail}
        </Text>
        <Text style={[styles.historyTime, { color: theme.colors.textTertiary }]}>
          {item.timeLabel} {relativeTime(item.at)}
        </Text>
      </View>
    </View>
  );
}

function RunRow({ run }: { run: JmrRun }) {
  const theme = useColorTheme();
  return (
    <>
      <Row
        subtitle={run.last_event ?? '无最近事件'}
        title={run.task_id}
        value={run.status}
      />
      <Row
        title="事件数 / 重试"
        value={`${run.event_count} / ${run.retry_count}`}
      />
      {run.failure_reason.length > 0 ? (
        <Text style={[styles.hint, { color: theme.colors.danger }]}>
          失败原因：{run.failure_reason}
        </Text>
      ) : null}
    </>
  );
}

function RunControls({
  run,
  busy,
  onAction,
}: {
  run: JmrRun;
  busy: boolean;
  onAction: (action: 'pause' | 'resume' | 'cancel') => void;
}) {
  const canPause = run.status === 'RUNNING';
  const canResume = run.status === 'PAUSED';
  const canCancel =
    run.status === 'CREATED' ||
    run.status === 'RUNNING' ||
    run.status === 'PAUSED';
  if (!canPause && !canResume && !canCancel) {
    return null;
  }
  return (
    <View style={styles.runControlRow}>
      {canPause ? (
        <Button
          disabled={busy}
          onPress={() => onAction('pause')}
          style={styles.runControlButton}
          title="暂停"
          variant="secondary"
        />
      ) : null}
      {canResume ? (
        <Button
          disabled={busy}
          onPress={() => onAction('resume')}
          style={styles.runControlButton}
          title="恢复"
          variant="secondary"
        />
      ) : null}
      {canCancel ? (
        <Button
          disabled={busy}
          onPress={() => onAction('cancel')}
          style={styles.runControlButton}
          title="取消"
          variant="danger"
        />
      ) : null}
    </View>
  );
}

function Tag({ label, color }: { label: string; color: string }) {
  const theme = useColorTheme();
  return (
    <View style={[styles.tag, { backgroundColor: theme.colors.controlBg }]}>
      <Text style={[styles.tagText, { color }]}>{label}</Text>
    </View>
  );
}

type DetailModalProps = {
  visible: boolean;
  detail: JmrProposalDetail | null;
  phase: JmrPhase;
  error: string | null;
  reason: string;
  decision: JmrReviewDecision | null;
  reviewPhase: 'idle' | 'submitting' | 'success' | 'error';
  reviewError: string | null;
  reviewReceipt: JmrReviewResponse | null;
  reviewProposalId: string | null;
  onChangeReason: (value: string) => void;
  onRequestDecision: (decision: JmrReviewDecision) => void;
  onCancelDecision: () => void;
  onConfirmDecision: () => void;
  onClose: () => void;
  onRetry: () => void;
};

function DetailModal({
  visible,
  detail,
  phase,
  error,
  reason,
  decision,
  reviewPhase,
  reviewError,
  reviewReceipt,
  reviewProposalId,
  onChangeReason,
  onRequestDecision,
  onCancelDecision,
  onConfirmDecision,
  onClose,
  onRetry,
}: DetailModalProps) {
  const theme = useColorTheme();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const submitting = reviewPhase === 'submitting';
  const expired = detail !== null && isExpired(detail.expires_at);
  const canReview =
    detail !== null &&
    detail.status === 'PENDING' &&
    !expired &&
    detail.corrupt_reason === null;
  const receiptMatches =
    detail !== null &&
    reviewReceipt !== null &&
    reviewReceipt.proposal_id === detail.proposal_id;
  const errorMatches =
    detail !== null &&
    reviewError !== null &&
    reviewProposalId === detail.proposal_id;
  const before = detail !== null ? parseSnapshot(detail.before_state_json) : null;
  const after = detail !== null ? parseSnapshot(detail.after_state_json) : null;
  const copy = detail !== null ? approvalCopy(detail) : null;

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView
        style={[styles.modalRoot, { backgroundColor: theme.colors.bgGrouped }]}
      >
        <View style={styles.modalHeader}>
          <Button
            onPress={onClose}
            style={styles.modalClose}
            title="关闭"
            variant="secondary"
          />
          <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
            记忆差异详情
          </Text>
          <View style={styles.modalSpacer} />
        </View>

        {phase === 'loading' ? (
          <LoadingState label="正在读取详情…" />
        ) : detail === null ? (
          <View style={styles.modalError}>
            <Banner
              actionLabel="重试"
              message={error ?? '详情读取失败。'}
              onAction={onRetry}
              title={phaseLabel(phase)}
              variant="danger"
            />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.modalContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.detailHeader}>
              <Tag color={theme.colors.accent} label={ruleLabel(detail.rule)} />
              <Tag
                color={
                  detail.status === 'PENDING'
                    ? theme.colors.warning
                    : detail.status === 'REJECTED'
                      ? theme.colors.textTertiary
                      : theme.colors.success
                }
                label={statusLabel(detail.status)}
              />
              {expired ? <Tag color={theme.colors.danger} label="已过期" /> : null}
            </View>
            <Text style={[styles.detailTitle, { color: theme.colors.text }]}>
              {proposalHeadline(detail)}
            </Text>
            <Text
              style={[styles.detailBody, { color: theme.colors.textSecondary }]}
            >
              {proposalExplanation(detail)}
            </Text>

            <GroupedSection title="发现了什么">
              <Row title="发现时间" value={formatDateTime(detail.created_at)} />
              {detail.confidence !== null ? (
                <Row
                  title="可信度"
                  value={formatConfidence(detail.confidence)}
                />
              ) : null}
              <Row title="当前状态" value={statusLabel(detail.status)} />
              <Row
                title="来源记忆"
                value={`${detail.source_memory_ids.length} 条`}
              />
            </GroupedSection>

            <View style={styles.memoryBlock}>
              <Text
                style={[styles.blockTitle, { color: theme.colors.textSecondary }]}
              >
                涉及的记忆
              </Text>
              <MemorySnapshot
                fallbackId={detail.source_memory_ids[0] ?? null}
                label="记忆 A"
                snapshot={before}
              />
              <MemorySnapshot
                fallbackId={detail.source_memory_ids[1] ?? null}
                label="记忆 B"
                snapshot={after}
              />
              {before === null && after === null
                ? detail.source_memory_ids.map((memoryId) => (
                    <Text
                      key={memoryId}
                      style={[styles.hint, { color: theme.colors.textSecondary }]}
                    >
                      服务端未提供原文，仅提供来源编号 {shortMemoryId(memoryId)}。
                    </Text>
                  ))
                : null}
            </View>

            <GroupedSection title="系统当前的处理">
              <Row title="自动覆盖" value="没有" />
              <Row title="自动合并" value="没有" />
              <Row title="自动删除" value="没有" />
            </GroupedSection>
            <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
              两条记忆都保持原样。只有你在下面明确选择后，系统才会记录本次判断。
            </Text>

            {receiptMatches ? (
              <Banner
                message={`服务端返回 ${statusLabel(
                  reviewReceipt.status as JmrProposalStatus,
                )}，审计编号 ${
                  reviewReceipt.audit_id.length > 0
                    ? reviewReceipt.audit_id
                    : '未提供'
                }。`}
                title="审核回执"
                variant="success"
              />
            ) : null}
            {errorMatches ? (
              <Banner
                message={reviewError ?? '审核失败。'}
                title="审核失败"
                variant="danger"
              />
            ) : null}

            <View style={styles.reviewBlock}>
              <Text style={[styles.blockTitle, { color: theme.colors.text }]}>
                {detail.status === 'PENDING' ? '你可以怎么做' : '这条建议已结束'}
              </Text>
              {!canReview || copy === null ? (
                <Banner
                  message={
                    expired
                      ? '建议已过期，系统会将其置为失效，不能再确认。'
                      : detail.corrupt_reason !== null
                        ? '建议数据不完整，系统不允许据此改动记忆。'
                        : `当前状态为${statusLabel(detail.status)}，无需再次处理。`
                  }
                  title="不可操作"
                  variant="info"
                />
              ) : (
                <>
                  <Text
                    style={[
                      styles.reviewImpact,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {copy.approveImpact}
                  </Text>
                  <Button
                    disabled={submitting}
                    onPress={() => onRequestDecision('approve')}
                    title={submitting ? '提交中…' : copy.approveLabel}
                  />
                  <Button
                    disabled={submitting}
                    onPress={() => onRequestDecision('reject')}
                    title={copy.rejectLabel}
                    variant="secondary"
                  />
                  <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
                    {copy.rejectImpact}
                  </Text>
                  <TextInput
                    accessibilityLabel="判断说明"
                    multiline
                    maxLength={2000}
                    onChangeText={onChangeReason}
                    placeholder="补充说明（可选，最多 2000 字）"
                    placeholderTextColor={theme.colors.textTertiary}
                    style={[
                      styles.reasonInput,
                      {
                        backgroundColor: theme.colors.controlBg,
                        color: theme.colors.text,
                      },
                    ]}
                    textAlignVertical="top"
                    value={reason}
                  />
                  <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
                    提交后由服务端判定结果，前端不会先改状态。
                  </Text>
                </>
              )}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: advancedOpen }}
              onPress={() => setAdvancedOpen((value) => !value)}
              style={({ pressed }) => [
                styles.advancedToggle,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.advancedTitle,
                  { color: theme.colors.textSecondary },
                ]}
              >
                高级诊断
              </Text>
              <Text style={[styles.chevron, { color: theme.colors.textTertiary }]}>
                {advancedOpen ? '⌄' : '›'}
              </Text>
            </Pressable>
            {advancedOpen ? (
              <>
                <GroupedSection title="内部字段">
                  <Row
                    title="提案 ID"
                    value={shortProposalId(detail.proposal_id)}
                    valueLines={2}
                  />
                  <Row title="来源表" value={detail.source_table} />
                  <Row
                    title="来源记忆"
                    value={detail.source_memory_ids
                      .map(shortMemoryId)
                      .join(' / ') || '未提供'}
                    valueLines={2}
                  />
                  <Row
                    title="来源指纹"
                    value={
                      detail.source_fingerprint === null
                        ? '未提供'
                        : `${detail.source_fingerprint.slice(0, 16)}…`
                    }
                  />
                  <Row
                    title="算法版本"
                    value={detail.algorithm_version ?? '未提供'}
                  />
                  <Row title="任务 ID" value={detail.task_id ?? '未提供'} />
                  <Row title="运行 ID" value={detail.run_id ?? '未提供'} />
                  <Row
                    title="过期时间"
                    value={formatDateTime(detail.expires_at)}
                  />
                </GroupedSection>
                <Text
                  style={[styles.blockTitle, { color: theme.colors.textSecondary }]}
                >
                  变更前快照
                </Text>
                <View
                  style={[styles.codeBox, { backgroundColor: theme.colors.codeBg }]}
                >
                  <Text
                    selectable
                    style={[styles.codeText, { color: theme.colors.text }]}
                  >
                    {detail.before_state_json ?? '未提供'}
                  </Text>
                </View>
                <Text
                  style={[styles.blockTitle, { color: theme.colors.textSecondary }]}
                >
                  变更后快照
                </Text>
                <View
                  style={[styles.codeBox, { backgroundColor: theme.colors.codeBg }]}
                >
                  <Text
                    selectable
                    style={[styles.codeText, { color: theme.colors.text }]}
                  >
                    {detail.after_state_json ?? '未提供'}
                  </Text>
                </View>
                <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
                  审核使用共享 API Token；服务端会把操作者记录为“身份未验证”。
                </Text>
              </>
            ) : null}
          </ScrollView>
        )}

        {decision !== null && detail !== null && copy !== null ? (
          <View
            accessibilityViewIsModal
            style={[styles.overlay, { backgroundColor: theme.colors.overlay }]}
          >
            <View
              style={[styles.dialog, { backgroundColor: theme.colors.bgElevated }]}
            >
              <Text style={[styles.dialogTitle, { color: theme.colors.text }]}>
                {decision === 'approve'
                  ? copy.confirmTitle
                  : copy.rejectConfirmTitle}
              </Text>
              <Text
                style={[styles.dialogBody, { color: theme.colors.textSecondary }]}
              >
                {decision === 'approve'
                  ? copy.confirmBody
                  : '只会关闭这条建议，不会改写、合并或删除任何记忆。'}
              </Text>
              <Banner
                message="当前使用共享 API Token，服务端会记录为未验证身份。"
                variant="warning"
              />
              <View style={styles.dialogActions}>
                <Button
                  disabled={submitting}
                  onPress={onCancelDecision}
                  style={styles.dialogButton}
                  title="返回"
                  variant="secondary"
                />
                <Button
                  disabled={submitting}
                  onPress={onConfirmDecision}
                  style={styles.dialogButton}
                  title={
                    submitting
                      ? '提交中…'
                      : decision === 'approve'
                        ? '确认'
                        : copy.rejectConfirmLabel
                  }
                  variant={decision === 'approve' ? 'primary' : 'danger'}
                />
              </View>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function MemorySnapshot({
  label,
  snapshot,
  fallbackId,
}: {
  label: string;
  snapshot: SnapshotMemory | null;
  fallbackId: string | null;
}) {
  const theme = useColorTheme();
  return (
    <Card style={styles.snapshotCard}>
      <View style={styles.snapshotHeader}>
        <Text style={[styles.snapshotLabel, { color: theme.colors.accent }]}>
          {label}
        </Text>
        {snapshot?.createdAt !== null && snapshot?.createdAt !== undefined ? (
          <Text
            style={[styles.snapshotMeta, { color: theme.colors.textTertiary }]}
          >
            {formatDateTime(snapshot.createdAt)}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.snapshotContent, { color: theme.colors.text }]}>
        {snapshot?.content ??
          (fallbackId === null
            ? '服务端未提供这条记忆的原文。'
            : `服务端未提供原文（来源 ${shortMemoryId(fallbackId)}）。`)}
      </Text>
      {snapshot?.status !== null && snapshot?.status !== undefined ? (
        <Text style={[styles.snapshotMeta, { color: theme.colors.textTertiary }]}>
          当时状态：{snapshot.status}
        </Text>
      ) : null}
    </Card>
  );
}

// TextInput 单独导入，保持与其它页面一致的输入样式。

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { gap: spacing.lg, paddingBottom: spacing.xl },
  pageTitle: { ...typography.title1, fontWeight: '700' },
  hero: {
    gap: spacing.md,
    overflow: 'hidden',
  },
  heroGlow: {
    borderRadius: 160,
    height: 260,
    opacity: 0.75,
    position: 'absolute',
    right: -90,
    top: -140,
    width: 260,
  },
  heroHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroTitleBlock: { flex: 1, gap: 2, minWidth: 0 },
  kicker: { ...typography.caption, fontWeight: '700', letterSpacing: 0.6 },
  heroTitle: { ...typography.title2, fontWeight: '700' },
  statusPill: {
    alignItems: 'center',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  statusPillText: { ...typography.caption, fontWeight: '600' },
  dot: { borderRadius: 4, height: 8, width: 8 },
  heroBody: { ...typography.subheadline },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 1,
  },
  statValue: { ...typography.title2, fontWeight: '700' },
  statLabel: { ...typography.footnote, fontWeight: '600' },
  statCaption: { ...typography.caption },
  heroFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroHint: { ...typography.footnote, flexShrink: 1 },
  recentLine: { ...typography.caption },
  refreshButton: { marginLeft: 'auto', minHeight: 36, paddingVertical: spacing.xs },
  section: { gap: spacing.sm },
  sectionHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  sectionTitle: { ...typography.title2, fontWeight: '600' },
  sectionHint: { ...typography.footnote, flexShrink: 1 },
  maintenanceCard: { gap: 0, padding: 0 },
  maintenanceRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  maintenanceText: { flex: 1, gap: 2, minWidth: 0 },
  maintenanceHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  maintenanceLabel: { ...typography.subheadline, flexShrink: 1, fontWeight: '600' },
  maintenanceValue: { ...typography.footnote, fontWeight: '600' },
  maintenanceDetail: { ...typography.footnote },
  emptyCare: { gap: spacing.xs },
  emptyTitle: { ...typography.subheadline, fontWeight: '600' },
  emptyBody: { ...typography.footnote },
  issueCard: { gap: spacing.sm },
  issueHeader: { flexDirection: 'row', gap: spacing.sm },
  issueIcon: {
    alignItems: 'center',
    borderRadius: 14,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  issueTitleBlock: { flex: 1, gap: 2, minWidth: 0 },
  issueTitle: { ...typography.subheadline, fontWeight: '700' },
  issueBody: { ...typography.footnote },
  issueAction: { minHeight: 38, paddingVertical: spacing.xs },
  previewRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  previewText: { flex: 1, gap: 1, minWidth: 0 },
  previewTitle: { ...typography.subheadline, fontWeight: '600' },
  previewMeta: { ...typography.caption },
  chevron: { ...typography.title2, fontWeight: '300' },
  candidate: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  candidateContent: { ...typography.body },
  candidateMeta: { ...typography.caption },
  candidateActions: { flexDirection: 'row', gap: spacing.sm },
  candidateButton: { flex: 1, minHeight: 36, paddingVertical: spacing.xs },
  filters: { gap: spacing.sm, paddingRight: spacing.page },
  chip: {
    borderRadius: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipText: { ...typography.subheadline, fontWeight: '600' },
  list: { gap: spacing.md },
  inlineLoading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  hint: { ...typography.footnote },
  proposalCard: { gap: spacing.xs },
  proposalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  proposalDate: { ...typography.caption, marginLeft: 'auto' },
  proposalTitle: { ...typography.body, fontWeight: '600' },
  proposalMeta: { ...typography.footnote },
  proposalFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  tag: { borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  tagText: { ...typography.caption, fontWeight: '600' },
  pagination: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'center',
  },
  pageButton: { minHeight: 40, paddingVertical: spacing.sm },
  historyCard: { gap: 0, padding: 0 },
  historyRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  historyText: { flex: 1, gap: 1, minWidth: 0 },
  historyHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  historyTitle: { ...typography.subheadline, flexShrink: 1, fontWeight: '600' },
  historyState: { ...typography.caption, fontWeight: '600' },
  historyDetail: { ...typography.footnote },
  historyTime: { ...typography.caption },
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  advancedTitle: { ...typography.subheadline, fontWeight: '600' },
  runActions: { gap: spacing.md },
  runControlBlock: { gap: spacing.xs },
  runControlRow: { flexDirection: 'row', gap: spacing.sm },
  runControlButton: { flex: 1, minHeight: 38, paddingVertical: spacing.xs },
  pressed: { opacity: 0.6 },
  modalRoot: { flex: 1 },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  modalClose: { minHeight: 40, paddingVertical: spacing.sm },
  modalTitle: { ...typography.title2, flex: 1, fontWeight: '600', textAlign: 'center' },
  modalSpacer: { width: 64 },
  modalError: { padding: spacing.page },
  modalContent: { gap: spacing.lg, padding: spacing.page, paddingBottom: spacing.xxxl },
  detailHeader: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  detailTitle: { ...typography.title2, fontWeight: '700' },
  detailBody: { ...typography.body },
  memoryBlock: { gap: spacing.sm },
  blockTitle: { ...typography.footnote, fontWeight: '600', textTransform: 'uppercase' },
  snapshotCard: { gap: spacing.xs, padding: spacing.md },
  snapshotHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  snapshotLabel: { ...typography.footnote, fontWeight: '700' },
  snapshotMeta: { ...typography.caption },
  snapshotContent: { ...typography.body },
  reviewBlock: { gap: spacing.sm },
  reviewImpact: { ...typography.footnote },
  reasonInput: {
    ...typography.body,
    borderRadius: radii.small,
    minHeight: 84,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  codeBox: { borderRadius: radii.small, padding: spacing.md },
  codeText: {
    ...typography.footnote,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: undefined,
    }),
  },
  overlay: {
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    padding: spacing.page,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  dialog: { borderRadius: radii.large, gap: spacing.md, padding: spacing.lg },
  dialogTitle: { ...typography.title2, fontWeight: '700' },
  dialogBody: { ...typography.body },
  dialogActions: { flexDirection: 'row', gap: spacing.sm },
  dialogButton: { flex: 1 },
});


