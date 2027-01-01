import { useMemo, useState } from 'react';
import {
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
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { SandboxFileEntry } from '@/services/sandbox/sandboxTypes';

export interface WorkspaceFileBrowserProps {
  workspaceName: string;
  currentRelPath: string;
  files: readonly SandboxFileEntry[];
  viewMode: 'list' | 'tree';
  sortBy: 'name' | 'modifiedAt';
  expandedDirs: Readonly<Record<string, boolean>>;
  loading?: boolean;
  onChangeViewMode: (mode: 'list' | 'tree') => void;
  onChangeSortBy: (sortBy: 'name' | 'modifiedAt') => void;
  onToggleDirExpanded: (path: string) => void;
  onNavigateDir: (relPath: string) => void;
  onGoParent: () => void;
  onOpenFile: (relPath: string) => void;
  onCreateFile: (relPath: string, content: string) => Promise<void> | void;
  onCreateFolder: (relPath: string) => Promise<void> | void;
  onRenameEntry: (oldPath: string, newPath: string) => Promise<void> | void;
  onDeleteEntry: (relPath: string) => Promise<void> | void;
  onShareFile: (relPath: string) => Promise<void> | void;
  onRefresh: () => void;
}

const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

function getEntryBadge(entry: SandboxFileEntry): string {
  if (entry.isDirectory) return 'DIR';
  const rawExt = entry.extension ?? entry.name.split('.').pop() ?? '';
  const ext = rawExt.replace(/^\./, '').trim().toUpperCase();
  if (!ext || ext === entry.name.toUpperCase()) return 'TXT';
  return ext.slice(0, 5);
}

function sortEntries(
  entries: readonly SandboxFileEntry[],
  sortBy: 'name' | 'modifiedAt',
): SandboxFileEntry[] {
  const copy = [...entries];
  copy.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    if (sortBy === 'modifiedAt') {
      const diff = (b.modifiedAt || 0) - (a.modifiedAt || 0);
      if (diff !== 0) return diff;
    }
    return a.name.localeCompare(b.name);
  });
  return copy;
}

function joinRelPath(base: string, name: string): string {
  const cleanName = name.trim().replace(/^\/+/, '');
  if (!base) return cleanName;
  return `${base.replace(/\/+$/, '')}/${cleanName}`;
}

function computeRenamedPath(oldPath: string, nextName: string): string {
  const trimmed = nextName.trim().replace(/^\/+/, '');
  if (trimmed.includes('/')) return trimmed;
  const parts = oldPath.split('/').filter(Boolean);
  parts.pop();
  return parts.length > 0 ? `${parts.join('/')}/${trimmed}` : trimmed;
}

export function WorkspaceFileBrowser({
  workspaceName,
  currentRelPath,
  files,
  viewMode,
  sortBy,
  expandedDirs,
  loading = false,
  onChangeViewMode,
  onChangeSortBy,
  onToggleDirExpanded,
  onNavigateDir,
  onGoParent,
  onOpenFile,
  onCreateFile,
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
  onShareFile,
  onRefresh,
}: WorkspaceFileBrowserProps) {
  const theme = useColorTheme();
  const [expandedActionPath, setExpandedActionPath] = useState<string | null>(null);

  const [newFileModalVisible, setNewFileModalVisible] = useState(false);
  const [newFileName, setNewFileName] = useState('hello.py');
  const [newFileContent, setNewFileContent] = useState('print("Hello JarvisAI")\n');

  const [newFolderModalVisible, setNewFolderModalVisible] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [renameTarget, setRenameTarget] = useState<SandboxFileEntry | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const sortedTopLevel = useMemo(() => sortEntries(files, sortBy), [files, sortBy]);

  const handleConfirmCreateFile = async () => {
    const trimmed = newFileName.trim();
    if (!trimmed) {
      Alert.alert('文件名不能为空', '请输入有效文件名，例如 main.py');
      return;
    }
    const relPath = joinRelPath(viewMode === 'list' ? currentRelPath : '', trimmed);
    try {
      await onCreateFile(relPath, newFileContent);
      setNewFileModalVisible(false);
    } catch (err) {
      Alert.alert('创建文件失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const handleConfirmCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      Alert.alert('文件夹名不能为空', '请输入文件夹名称');
      return;
    }
    const relPath = joinRelPath(viewMode === 'list' ? currentRelPath : '', trimmed);
    try {
      await onCreateFolder(relPath);
      setNewFolderName('');
      setNewFolderModalVisible(false);
    } catch (err) {
      Alert.alert('创建文件夹失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      Alert.alert('名称不能为空', '请输入新的名称');
      return;
    }
    const nextPath = computeRenamedPath(renameTarget.path, trimmed);
    if (nextPath === renameTarget.path) {
      setRenameTarget(null);
      return;
    }
    try {
      await onRenameEntry(renameTarget.path, nextPath);
      setRenameTarget(null);
      setExpandedActionPath(null);
    } catch (err) {
      Alert.alert('重命名失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const handleRequestDelete = (entry: SandboxFileEntry) => {
    Alert.alert(
      entry.isDirectory ? '删除文件夹' : '删除文件',
      `确定删除「${entry.name}」吗？此操作不可恢复。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await onDeleteEntry(entry.path);
                setExpandedActionPath(null);
              } catch (err) {
                Alert.alert('删除失败', err instanceof Error ? err.message : '未知错误');
              }
            })();
          },
        },
      ],
    );
  };

  const renderEntry = (entry: SandboxFileEntry, depth: number) => {
    const isExpanded = Boolean(expandedDirs[entry.path]);
    const showActions = expandedActionPath === entry.path;
    const badge = getEntryBadge(entry);
    const children =
      viewMode === 'tree' && entry.isDirectory && isExpanded && entry.children
        ? sortEntries(entry.children, sortBy)
        : [];

    return (
      <View key={entry.path}>
        <View
          style={[
            styles.entryRow,
            {
              borderBottomColor: theme.colors.separator,
              paddingLeft: spacing.md + depth * 16,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (entry.isDirectory) {
                if (viewMode === 'tree') {
                  onToggleDirExpanded(entry.path);
                } else {
                  onNavigateDir(entry.path);
                }
              } else {
                onOpenFile(entry.path);
              }
            }}
            style={styles.entryMain}
            testID={`file-entry-${entry.path}`}
          >
            <Text style={[styles.chevron, { color: theme.colors.textSecondary }]}>
              {entry.isDirectory ? (viewMode === 'tree' && isExpanded ? '▾' : '▸') : ' '}
            </Text>
            <View
              style={[
                styles.typeBadge,
                {
                  backgroundColor: entry.isDirectory
                    ? theme.colors.primaryFill
                    : theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.typeBadgeText,
                  {
                    color: entry.isDirectory
                      ? theme.colors.primaryFillText
                      : theme.colors.text,
                  },
                ]}
              >
                {badge}
              </Text>
            </View>
            <Text numberOfLines={1} style={[styles.entryName, { color: theme.colors.text }]}>
              {entry.name}
            </Text>
            {!entry.isDirectory ? (
              <Text style={[styles.entrySize, { color: theme.colors.textTertiary }]}>
                {formatBytes(entry.size)}
              </Text>
            ) : null}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              setExpandedActionPath((prev) => (prev === entry.path ? null : entry.path))
            }
            style={[
              styles.morePill,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID={`file-entry-actions-${entry.path}`}
          >
            <Text style={[styles.morePillText, { color: theme.colors.text }]}>···</Text>
          </Pressable>
        </View>

        {showActions ? (
          <View
            style={[
              styles.actionBar,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderBottomColor: theme.colors.separator,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setRenameTarget(entry);
                setRenameDraft(entry.name);
              }}
              style={[
                styles.actionPill,
                {
                  backgroundColor: theme.colors.card,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID={`file-entry-rename-${entry.path}`}
            >
              <Text style={[styles.actionPillText, { color: theme.colors.text }]}>重命名</Text>
            </Pressable>
            {!entry.isDirectory ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void onShareFile(entry.path)}
                style={[
                  styles.actionPill,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID={`file-entry-share-${entry.path}`}
              >
                <Text style={[styles.actionPillText, { color: theme.colors.text }]}>分享</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => handleRequestDelete(entry)}
              style={[
                styles.actionPill,
                {
                  backgroundColor: theme.colors.card,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID={`file-entry-delete-${entry.path}`}
            >
              <Text style={[styles.actionPillText, { color: theme.colors.text }]}>删除</Text>
            </Pressable>
          </View>
        ) : null}

        {children.map((child) => renderEntry(child, depth + 1))}
      </View>
    );
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.card,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="workspace-file-browser"
    >
      <View style={styles.pathHeader}>
        <Text numberOfLines={1} style={[styles.pathText, { color: theme.colors.text }]}>
          /workspace/{workspaceName}
          {viewMode === 'list' && currentRelPath ? `/${currentRelPath}` : ''}
        </Text>
        <Text style={[styles.countText, { color: theme.colors.textTertiary }]}>
          {loading ? '加载中…' : `${files.length} 项`}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.toolbarRow}
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => onChangeViewMode('list')}
          style={[
            styles.toolPill,
            {
              backgroundColor:
                viewMode === 'list' ? theme.colors.primaryFill : theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-mode-list"
        >
          <Text
            style={[
              styles.toolPillText,
              {
                color:
                  viewMode === 'list' ? theme.colors.primaryFillText : theme.colors.text,
              },
            ]}
          >
            列表
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => onChangeViewMode('tree')}
          style={[
            styles.toolPill,
            {
              backgroundColor:
                viewMode === 'tree' ? theme.colors.primaryFill : theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-mode-tree"
        >
          <Text
            style={[
              styles.toolPillText,
              {
                color:
                  viewMode === 'tree' ? theme.colors.primaryFillText : theme.colors.text,
              },
            ]}
          >
            目录树
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => onChangeSortBy('name')}
          style={[
            styles.toolPill,
            {
              backgroundColor:
                sortBy === 'name' ? theme.colors.primaryFill : theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-sort-name"
        >
          <Text
            style={[
              styles.toolPillText,
              {
                color: sortBy === 'name' ? theme.colors.primaryFillText : theme.colors.text,
              },
            ]}
          >
            按名称
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => onChangeSortBy('modifiedAt')}
          style={[
            styles.toolPill,
            {
              backgroundColor:
                sortBy === 'modifiedAt' ? theme.colors.primaryFill : theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-sort-time"
        >
          <Text
            style={[
              styles.toolPillText,
              {
                color:
                  sortBy === 'modifiedAt' ? theme.colors.primaryFillText : theme.colors.text,
              },
            ]}
          >
            按时间
          </Text>
        </Pressable>

        {viewMode === 'list' && currentRelPath.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={onGoParent}
            style={[
              styles.toolPill,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="file-browser-parent"
          >
            <Text style={[styles.toolPillText, { color: theme.colors.text }]}>上级</Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => setNewFileModalVisible(true)}
          style={[
            styles.toolPill,
            {
              backgroundColor: theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-new-file"
        >
          <Text style={[styles.toolPillText, { color: theme.colors.text }]}>+ 新建文件</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setNewFolderModalVisible(true)}
          style={[
            styles.toolPill,
            {
              backgroundColor: theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-new-folder"
        >
          <Text style={[styles.toolPillText, { color: theme.colors.text }]}>+ 新建文件夹</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onRefresh}
          style={[
            styles.toolPill,
            {
              backgroundColor: theme.colors.bgSecondary,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="file-browser-refresh"
        >
          <Text style={[styles.toolPillText, { color: theme.colors.text }]}>刷新</Text>
        </Pressable>
      </ScrollView>

      <View style={[styles.listWrap, { borderTopColor: theme.colors.separator }]}>
        {sortedTopLevel.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.colors.textTertiary }]}>
            当前目录为空，可点击「+ 新建文件」或让 AI 直接生成代码。
          </Text>
        ) : (
          sortedTopLevel.map((entry) => renderEntry(entry, 0))
        )}
      </View>

      {/* 新建文件 Modal */}
      <Modal
        animationType="fade"
        onRequestClose={() => setNewFileModalVisible(false)}
        transparent
        visible={newFileModalVisible}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>新建文件</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setNewFileName}
              placeholder="文件名，例如 main.py"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.modalInput,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-browser-new-file-name"
              value={newFileName}
            />
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              onChangeText={setNewFileContent}
              placeholder="文件内容（可选）"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.modalTextarea,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.codeBg,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-browser-new-file-content"
              value={newFileContent}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNewFileModalVisible(false)}
                style={[
                  styles.modalSecondaryPill,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text style={[styles.modalPillText, { color: theme.colors.text }]}>取消</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleConfirmCreateFile()}
                style={[
                  styles.modalPrimaryPill,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="file-browser-new-file-submit"
              >
                <Text
                  style={[styles.modalPillText, { color: theme.colors.primaryFillText }]}
                >
                  保存
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 新建文件夹 Modal */}
      <Modal
        animationType="fade"
        onRequestClose={() => setNewFolderModalVisible(false)}
        transparent
        visible={newFolderModalVisible}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>新建文件夹</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setNewFolderName}
              placeholder="文件夹名称，例如 src"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.modalInput,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-browser-new-folder-name"
              value={newFolderName}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNewFolderModalVisible(false)}
                style={[
                  styles.modalSecondaryPill,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text style={[styles.modalPillText, { color: theme.colors.text }]}>取消</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleConfirmCreateFolder()}
                style={[
                  styles.modalPrimaryPill,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="file-browser-new-folder-submit"
              >
                <Text
                  style={[styles.modalPillText, { color: theme.colors.primaryFillText }]}
                >
                  创建
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 重命名 Modal */}
      <Modal
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
        transparent
        visible={renameTarget !== null}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>重命名</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setRenameDraft}
              placeholder="输入新名称"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.modalInput,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-browser-rename-input"
              value={renameDraft}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRenameTarget(null)}
                style={[
                  styles.modalSecondaryPill,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text style={[styles.modalPillText, { color: theme.colors.text }]}>取消</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleConfirmRename()}
                style={[
                  styles.modalPrimaryPill,
                  { backgroundColor: theme.colors.primaryFill },
                ]}
                testID="file-browser-rename-submit"
              >
                <Text
                  style={[styles.modalPillText, { color: theme.colors.primaryFillText }]}
                >
                  确认
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pathHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  pathText: {
    ...typography.footnote,
    flex: 1,
    fontFamily: MONO_FONT,
    fontWeight: '600',
  },
  countText: {
    ...typography.caption,
  },
  toolbarRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  toolPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  toolPillText: {
    ...typography.caption,
    fontWeight: '600',
  },
  listWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  emptyText: {
    ...typography.footnote,
    padding: spacing.lg,
    textAlign: 'center',
  },
  entryRow: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: 44,
    paddingRight: spacing.md,
    gap: spacing.xs,
  },
  entryMain: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  chevron: {
    fontSize: 12,
    textAlign: 'center',
    width: 14,
  },
  typeBadge: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 34,
    paddingHorizontal: 5,
    paddingVertical: 2,
    alignItems: 'center',
  },
  typeBadgeText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  entryName: {
    ...typography.subheadline,
    flex: 1,
  },
  entrySize: {
    ...typography.caption,
    fontFamily: MONO_FONT,
  },
  morePill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  morePillText: {
    ...typography.caption,
    fontWeight: '700',
  },
  actionBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  actionPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  actionPillText: {
    ...typography.caption,
    fontWeight: '600',
  },
  modalBackdrop: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
    padding: spacing.lg,
    width: '100%',
  },
  modalTitle: {
    ...typography.body,
    fontWeight: '700',
  },
  modalInput: {
    ...typography.subheadline,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  modalTextarea: {
    ...typography.footnote,
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT,
    minHeight: 120,
    padding: spacing.md,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
  },
  modalPrimaryPill: {
    borderRadius: 999,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  modalSecondaryPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  modalPillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
});
