import { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { SandboxWorkspaceMeta } from '@/services/sandbox/sandboxTypes';

export interface WorkspaceSwitcherModalProps {
  visible: boolean;
  workspaces: readonly SandboxWorkspaceMeta[];
  activeWorkspaceId: string;
  loading?: boolean;
  onClose: () => void;
  onSelectWorkspace: (id: string) => void | Promise<void>;
  onCreateWorkspace: (name: string) => void | Promise<void>;
  onRenameWorkspace: (id: string, newName: string) => void | Promise<void>;
  onDeleteWorkspace: (id: string) => void | Promise<void>;
}

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCreatedDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '—';
  const date = new Date(epochMs);
  const pad = (v: number) => (v < 10 ? `0${v}` : String(v));
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function WorkspaceSwitcherModal({
  visible,
  workspaces,
  activeWorkspaceId,
  loading = false,
  onClose,
  onSelectWorkspace,
  onCreateWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
}: WorkspaceSwitcherModalProps) {
  const theme = useColorTheme();
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canDelete = workspaces.length > 1;

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onCreateWorkspace(trimmed);
      setNewName('');
    } catch (err) {
      Alert.alert('创建失败', err instanceof Error ? err.message : '无法创建工作区');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelect = async (id: string) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSelectWorkspace(id);
      onClose();
    } catch (err) {
      Alert.alert('切换失败', err instanceof Error ? err.message : '无法切换工作区');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRename = async (id: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onRenameWorkspace(id, trimmed);
      setRenamingId(null);
      setRenameDraft('');
    } catch (err) {
      Alert.alert('重命名失败', err instanceof Error ? err.message : '无法重命名工作区');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestDelete = (ws: SandboxWorkspaceMeta) => {
    if (!canDelete || submitting) return;
    Alert.alert(
      '删除工作区',
      `确定删除工作区「${ws.name}」及其全部文件吗？此操作不可撤销。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setSubmitting(true);
              try {
                await onDeleteWorkspace(ws.id);
              } catch (err) {
                Alert.alert('删除失败', err instanceof Error ? err.message : '无法删除工作区');
              } finally {
                setSubmitting(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="workspace-switcher-modal"
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.colors.text }]}>工作区管理</Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[
                styles.closePill,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="workspace-switcher-close"
            >
              <Text style={[styles.closePillText, { color: theme.colors.text }]}>×</Text>
            </Pressable>
          </View>

          <View style={styles.createRow}>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              editable={!loading && !submitting}
              onChangeText={setNewName}
              placeholder="输入新工作区名称，例如 api-demo"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.createInput,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="workspace-create-input"
              value={newName}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!newName.trim() || loading || submitting}
              onPress={() => void handleCreate()}
              style={[
                styles.primaryPill,
                {
                  backgroundColor:
                    !newName.trim() || loading || submitting
                      ? theme.colors.controlBg
                      : theme.colors.primaryFill,
                },
              ]}
              testID="workspace-create-submit"
            >
              <Text
                style={[
                  styles.primaryPillText,
                  {
                    color:
                      !newName.trim() || loading || submitting
                        ? theme.colors.textTertiary
                        : theme.colors.primaryFillText,
                  },
                ]}
              >
                + 新建
              </Text>
            </Pressable>
          </View>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {workspaces.map((ws) => {
              const isActive = ws.id === activeWorkspaceId;
              const isRenaming = renamingId === ws.id;
              return (
                <View
                  key={ws.id}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: isActive ? theme.colors.text : theme.colors.cardBorder,
                    },
                  ]}
                  testID={`workspace-item-${ws.id}`}
                >
                  <Pressable
                    accessibilityRole="button"
                    disabled={loading || submitting}
                    onPress={() => void handleSelect(ws.id)}
                    style={styles.itemMain}
                    testID={`workspace-select-${ws.id}`}
                  >
                    <View style={styles.itemTitleRow}>
                      <Text
                        style={[
                          styles.activeMark,
                          { color: isActive ? theme.colors.text : theme.colors.textTertiary },
                        ]}
                      >
                        {isActive ? '✓' : '·'}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.itemName, { color: theme.colors.text }]}
                      >
                        {ws.name}
                      </Text>
                      {isActive ? (
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: theme.colors.primaryFill },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              { color: theme.colors.primaryFillText },
                            ]}
                          >
                            当前
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.itemMeta, { color: theme.colors.textSecondary }]}>
                      {ws.fileCount} 个文件 · {formatBytes(ws.sizeBytes)} · 创建于{' '}
                      {formatCreatedDate(ws.createdAt)}
                    </Text>
                  </Pressable>

                  {isRenaming ? (
                    <View style={styles.renameRow}>
                      <TextInput
                        autoCapitalize="none"
                        autoCorrect={false}
                        onChangeText={setRenameDraft}
                        placeholder="输入新名称"
                        placeholderTextColor={theme.colors.textTertiary}
                        style={[
                          styles.renameInput,
                          {
                            color: theme.colors.text,
                            backgroundColor: theme.colors.card,
                            borderColor: theme.colors.cardBorder,
                          },
                        ]}
                        testID="workspace-rename-input"
                        value={renameDraft}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={!renameDraft.trim() || submitting}
                        onPress={() => void handleConfirmRename(ws.id)}
                        style={[
                          styles.smallPrimaryPill,
                          { backgroundColor: theme.colors.primaryFill },
                        ]}
                        testID="workspace-rename-confirm"
                      >
                        <Text
                          style={[
                            styles.smallPillText,
                            { color: theme.colors.primaryFillText },
                          ]}
                        >
                          保存
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setRenamingId(null);
                          setRenameDraft('');
                        }}
                        style={[
                          styles.smallSecondaryPill,
                          {
                            backgroundColor: theme.colors.card,
                            borderColor: theme.colors.cardBorder,
                          },
                        ]}
                      >
                        <Text style={[styles.smallPillText, { color: theme.colors.text }]}>
                          取消
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.itemActions}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={loading || submitting}
                        onPress={() => {
                          setRenamingId(ws.id);
                          setRenameDraft(ws.name);
                        }}
                        style={[
                          styles.smallSecondaryPill,
                          {
                            backgroundColor: theme.colors.card,
                            borderColor: theme.colors.cardBorder,
                          },
                        ]}
                        testID={`workspace-rename-btn-${ws.id}`}
                      >
                        <Text style={[styles.smallPillText, { color: theme.colors.text }]}>
                          重命名
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={!canDelete || loading || submitting}
                        onPress={() => handleRequestDelete(ws)}
                        style={[
                          styles.smallSecondaryPill,
                          {
                            backgroundColor: theme.colors.card,
                            borderColor: theme.colors.cardBorder,
                            opacity: canDelete ? 1 : 0.4,
                          },
                        ]}
                        testID={`workspace-delete-btn-${ws.id}`}
                      >
                        <Text
                          style={[
                            styles.smallPillText,
                            {
                              color: canDelete
                                ? theme.colors.text
                                : theme.colors.textTertiary,
                            },
                          ]}
                        >
                          删除
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radii.large,
    borderTopRightRadius: radii.large,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: '82%',
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
  closePill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  closePillText: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
  },
  createRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  createInput: {
    ...typography.subheadline,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  primaryPill: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.lg,
  },
  primaryPillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  list: {
    maxHeight: 420,
  },
  itemCard: {
    borderRadius: radii.medium,
    borderWidth: 1,
    marginBottom: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  itemMain: {
    gap: spacing.xs,
  },
  itemTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  activeMark: {
    ...typography.subheadline,
    fontWeight: '700',
    width: 16,
  },
  itemName: {
    ...typography.subheadline,
    flex: 1,
    fontWeight: '600',
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    ...typography.caption,
    fontWeight: '600',
  },
  itemMeta: {
    ...typography.caption,
    marginLeft: 20,
  },
  itemActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
  },
  renameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  renameInput: {
    ...typography.footnote,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    minHeight: 34,
    paddingHorizontal: spacing.md,
  },
  smallPrimaryPill: {
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  smallSecondaryPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  smallPillText: {
    ...typography.caption,
    fontWeight: '600',
  },
});
