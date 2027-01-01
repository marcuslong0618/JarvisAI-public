import { useEffect, useState } from 'react';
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
import {
  LARGE_FILE_READONLY_BYTES,
  type SandboxFileReadResult,
} from '@/services/sandbox/sandboxTypes';

export interface FilePreviewEditorModalProps {
  visible: boolean;
  filePath: string | null;
  content: string | null;
  readMeta: SandboxFileReadResult | null;
  loading?: boolean;
  onClose: () => void;
  onSave: (relPath: string, nextContent: string) => Promise<void> | void;
  onLoadNextChunk: () => Promise<void> | void;
  onShare: (relPath: string) => Promise<void> | void;
}

const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtBadge(filePath: string | null): string {
  if (!filePath) return 'TXT';
  const base = filePath.split('/').pop() ?? '';
  const parts = base.split('.');
  if (parts.length < 2) return 'TXT';
  return (parts.pop() ?? 'TXT').toUpperCase().slice(0, 5);
}

export function FilePreviewEditorModal({
  visible,
  filePath,
  content,
  readMeta,
  loading = false,
  onClose,
  onSave,
  onLoadNextChunk,
  onShare,
}: FilePreviewEditorModalProps) {
  const theme = useColorTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const isLargeReadOnly = Boolean(
    readMeta?.readOnlyLargeFile || (readMeta?.totalBytes ?? 0) > LARGE_FILE_READONLY_BYTES,
  );

  useEffect(() => {
    setDraft(content ?? '');
    setEditing(false);
  }, [filePath, visible]);

  useEffect(() => {
    if (!editing) {
      setDraft(content ?? '');
    }
  }, [content, editing]);

  const handleSave = async () => {
    if (!filePath || isLargeReadOnly || saving) return;
    setSaving(true);
    try {
      await onSave(filePath, draft);
      setEditing(false);
    } catch (err) {
      Alert.alert('保存失败', err instanceof Error ? err.message : '无法保存文件');
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async () => {
    if (!filePath) return;
    try {
      await onShare(filePath);
    } catch (err) {
      Alert.alert('分享导出失败', err instanceof Error ? err.message : '无法导出该文件');
    }
  };

  const loadedBytes = readMeta?.readBytes ?? (content?.length ?? 0);
  const totalBytes = readMeta?.totalBytes ?? (content?.length ?? 0);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible && filePath !== null}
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
          testID="file-preview-editor-modal"
        >
          <View style={styles.header}>
            <View style={styles.titleWrap}>
              <View
                style={[
                  styles.extBadge,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <Text style={[styles.extBadgeText, { color: theme.colors.text }]}>
                  {getFileExtBadge(filePath)}
                </Text>
              </View>
              <Text numberOfLines={1} style={[styles.filePath, { color: theme.colors.text }]}>
                {filePath ?? ''}
              </Text>
            </View>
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
              testID="file-editor-close"
            >
              <Text style={[styles.closePillText, { color: theme.colors.text }]}>×</Text>
            </Pressable>
          </View>

          {isLargeReadOnly ? (
            <View
              style={[
                styles.largeBanner,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-preview-large-readonly-banner"
            >
              <Text style={[styles.largeBannerTitle, { color: theme.colors.text }]}>
                ! 大文件分片只读模式
              </Text>
              <Text style={[styles.largeBannerDesc, { color: theme.colors.textSecondary }]}>
                已加载 {formatBytes(loadedBytes)} / 共 {formatBytes(totalBytes)}
                （超过 128 KB 自动锁定只读，按分片安全浏览）
              </Text>
            </View>
          ) : null}

          {editing && !isLargeReadOnly ? (
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              onChangeText={setDraft}
              style={[
                styles.editorInput,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.codeBg,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-editor-input"
              value={draft}
            />
          ) : (
            <ScrollView
              style={[
                styles.previewScroll,
                {
                  backgroundColor: theme.colors.codeBg,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-preview-scroll"
            >
              <Text selectable style={[styles.codeText, { color: theme.colors.text }]}>
                {content ?? ''}
              </Text>
            </ScrollView>
          )}

          {isLargeReadOnly && readMeta?.truncated ? (
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={() => void onLoadNextChunk()}
              style={[
                styles.chunkButton,
                {
                  backgroundColor: loading ? theme.colors.controlBg : theme.colors.primaryFill,
                },
              ]}
              testID="file-preview-load-next-chunk"
            >
              <Text
                style={[
                  styles.chunkButtonText,
                  {
                    color: loading
                      ? theme.colors.textTertiary
                      : theme.colors.primaryFillText,
                  },
                ]}
              >
                {loading ? '正在加载下一分片…' : '加载下一分片'}
              </Text>
            </Pressable>
          ) : null}

          <View style={styles.footer}>
            {!isLargeReadOnly ? (
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => setEditing((prev) => !prev)}
                style={[
                  styles.secondaryPill,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="file-editor-toggle-edit"
              >
                <Text style={[styles.pillText, { color: theme.colors.text }]}>
                  {editing ? '预览' : '编辑'}
                </Text>
              </Pressable>
            ) : null}

            {!isLargeReadOnly && editing ? (
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void handleSave()}
                style={[
                  styles.primaryPill,
                  {
                    backgroundColor: saving
                      ? theme.colors.controlBg
                      : theme.colors.primaryFill,
                  },
                ]}
                testID="file-editor-save"
              >
                <Text
                  style={[
                    styles.pillText,
                    {
                      color: saving
                        ? theme.colors.textTertiary
                        : theme.colors.primaryFillText,
                    },
                  ]}
                >
                  {saving ? '保存中…' : '保存'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={() => void handleShare()}
              style={[
                styles.secondaryPill,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="file-editor-share"
            >
              <Text style={[styles.pillText, { color: theme.colors.text }]}>分享导出</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[
                styles.secondaryPill,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              <Text style={[styles.pillText, { color: theme.colors.text }]}>关闭</Text>
            </Pressable>
          </View>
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
    gap: spacing.md,
    height: '86%',
    padding: spacing.lg,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  titleWrap: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
  },
  extBadge: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  extBadgeText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  filePath: {
    ...typography.subheadline,
    flex: 1,
    fontFamily: MONO_FONT,
    fontWeight: '600',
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
  largeBanner: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  largeBannerTitle: {
    ...typography.footnote,
    fontWeight: '700',
  },
  largeBannerDesc: {
    ...typography.caption,
  },
  previewScroll: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    padding: spacing.md,
  },
  editorInput: {
    borderRadius: radii.small,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: 13,
    lineHeight: 20,
    padding: spacing.md,
    textAlignVertical: 'top',
  },
  codeText: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 19,
  },
  chunkButton: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.lg,
  },
  chunkButtonText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'flex-end',
  },
  primaryPill: {
    borderRadius: 999,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  secondaryPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
});
