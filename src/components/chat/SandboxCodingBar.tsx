import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JaiApprovalRequest } from '@/services/jai/types';
import type { RuntimeHealthState } from '@/services/sandbox/sandboxTypes';

export interface SandboxCodingBarProps {
  enabled: boolean;
  onToggle: (next: boolean) => void;
  onOpenManager: () => void;
  isRunning: boolean;
  onAbort: () => void;
  pendingApproval: JaiApprovalRequest | null;
  onApprove: (requestId: string) => void;
  onReject: (requestId: string) => void;
  workspaceName?: string;
  onOpenWorkspaceSwitcher?: () => void;
  healthState?: RuntimeHealthState;
}

export function SandboxCodingBar({
  enabled,
  onToggle,
  onOpenManager,
  isRunning,
  onAbort,
  pendingApproval,
  onApprove,
  onReject,
  workspaceName,
  onOpenWorkspaceSwitcher,
  healthState,
}: SandboxCodingBarProps) {
  const theme = useColorTheme();
  const isDark = theme.colorScheme === 'dark';

  return (
    <View style={styles.wrap}>
      {pendingApproval !== null ? (
        <View
          style={[
            styles.approvalBar,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.text,
            },
          ]}
          testID="sandbox-l23-approval-bar"
        >
          <View style={styles.approvalHeader}>
            <View
              style={[
                styles.riskBadge,
                {
                  backgroundColor:
                    pendingApproval.riskLevel === 'L3'
                      ? theme.colors.danger
                      : theme.colors.primaryFill,
                },
              ]}
            >
              <Text style={[styles.riskBadgeText, { color: theme.colors.primaryFillText }]}>
                {pendingApproval.riskLevel}
              </Text>
            </View>
            <Text numberOfLines={1} style={[styles.approvalTitle, { color: theme.colors.text }]}>
              {pendingApproval.toolLabel} · 需人工审批
            </Text>
          </View>
          <Text numberOfLines={3} style={[styles.approvalSummary, { color: theme.colors.textSecondary }]}>
            {pendingApproval.argsSummary || pendingApproval.reason}
          </Text>
          <View style={styles.approvalActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onApprove(pendingApproval.requestId)}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.primaryFill,
                  borderColor: theme.colors.primaryFill,
                },
              ]}
              testID="sandbox-approval-approve"
            >
              <Text style={[styles.actionBtnText, { color: theme.colors.primaryFillText }]}>
                批准
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => onReject(pendingApproval.requestId)}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.card,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="sandbox-approval-reject"
            >
              <Text style={[styles.actionBtnText, { color: theme.colors.text }]}>拒绝</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onAbort}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.card,
                  borderColor: theme.colors.danger,
                },
              ]}
              testID="sandbox-approval-abort"
            >
              <Text style={[styles.actionBtnText, { color: theme.colors.danger }]}>
                一键中止
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View
        style={[
          styles.toggleBar,
          {
            backgroundColor: theme.colors.bgElevated,
            borderTopColor: theme.colors.separator,
          },
        ]}
      >
        <View style={styles.toggleLeft}>
          <View style={styles.titleRow}>
            <Text style={[styles.toggleLabel, { color: theme.colors.text }]}>
              随身编程沙盒
            </Text>
            {enabled && healthState === 'SAFE_MODE' ? (
              <Pressable
                accessibilityRole="button"
                onPress={onOpenManager}
                style={[
                  styles.statusBadge,
                  {
                    borderColor: theme.colors.danger,
                    backgroundColor: theme.colors.card,
                  },
                ]}
                testID="sandbox-bar-safe-mode-pill"
              >
                <Text style={[styles.statusBadgeText, { color: theme.colors.danger }]}>
                  安全模式
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={[styles.toggleSub, { color: theme.colors.textSecondary }]}>
            {enabled ? '已开启 · L2/L3 需审批' : '未开启'}
          </Text>
        </View>
        <View style={styles.toggleRight}>
          {enabled && onOpenWorkspaceSwitcher ? (
            <Pressable
              accessibilityLabel={`当前工作区 ${workspaceName || 'default'}，点击切换`}
              accessibilityRole="button"
              onPress={onOpenWorkspaceSwitcher}
              style={[
                styles.workspacePill,
                {
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.controlBg,
                },
              ]}
              testID="sandbox-active-workspace-pill"
            >
              <Text
                numberOfLines={1}
                style={[styles.workspacePillText, { color: theme.colors.text }]}
              >
                {workspaceName || 'default'} ⌄
              </Text>
            </Pressable>
          ) : null}
          {enabled && isRunning ? (
            <Pressable
              accessibilityRole="button"
              onPress={onAbort}
              style={[
                styles.pillBtn,
                {
                  borderColor: theme.colors.danger,
                  backgroundColor: theme.colors.card,
                },
              ]}
              testID="sandbox-running-abort"
            >
              <Text style={[styles.pillBtnText, { color: theme.colors.danger }]}>
                一键中止
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={onOpenManager}
            style={[
              styles.pillBtn,
              {
                borderColor: theme.colors.cardBorder,
                backgroundColor: theme.colors.card,
              },
            ]}
            testID="sandbox-open-manager"
          >
            <Text style={[styles.pillBtnText, { color: theme.colors.text }]}>沙盒</Text>
          </Pressable>
          <Switch
            ios_backgroundColor={isDark ? '#2C2C2E' : '#D4D4D8'}
            onValueChange={onToggle}
            testID="chat-coding-sandbox-toggle"
            thumbColor={
              enabled
                ? isDark
                  ? '#111111'
                  : '#FFFFFF'
                : isDark
                  ? '#8E8E93'
                  : '#F4F4F5'
            }
            trackColor={{
              false: isDark ? '#2C2C2E' : '#D4D4D8',
              true: isDark ? '#FFFFFF' : '#111111',
            }}
            value={enabled}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
  },
  approvalBar: {
    borderWidth: 1,
    borderRadius: radii.medium,
    marginHorizontal: spacing.page,
    marginBottom: spacing.xs,
    padding: spacing.md,
    gap: spacing.xs,
  },
  approvalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  riskBadge: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  riskBadgeText: {
    ...typography.caption,
    fontWeight: '700',
  },
  approvalTitle: {
    ...typography.subheadline,
    fontWeight: '600',
    flex: 1,
  },
  approvalSummary: {
    ...typography.footnote,
    lineHeight: 18,
  },
  approvalActions: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  actionBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  actionBtnText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  toggleBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  toggleLeft: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  statusBadge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  statusBadgeText: {
    ...typography.caption,
    fontWeight: '700',
  },
  workspacePill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    maxWidth: 112,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  workspacePillText: {
    ...typography.caption,
    fontWeight: '600',
  },
  toggleLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  toggleSub: {
    ...typography.caption,
  },
  toggleRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pillBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  pillBtnText: {
    ...typography.caption,
    fontWeight: '600',
  },
});
