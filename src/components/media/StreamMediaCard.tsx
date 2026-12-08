import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JaiMediaFileItem } from '@/services/jai/types';
import { formatBytes } from '@/services/multimodal/types';

const KIND_LABELS: Record<JaiMediaFileItem['kind'], string> = {
  video: '视频',
  audio: '音频',
  image: '图片',
  doc: '文档',
};

export interface StreamMediaCardProps {
  items: readonly JaiMediaFileItem[];
  onOpenItem: (item: JaiMediaFileItem) => void;
  onExternalOpen?: (item: JaiMediaFileItem) => void;
}

export function StreamMediaCard({ items, onOpenItem, onExternalOpen }: StreamMediaCardProps) {
  const theme = useColorTheme();
  if (items.length === 0) return null;

  const isDark = theme.colors.bg === '#000000';
  const cardBg = isDark ? '#000000' : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)';
  const badgeBg = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)';
  const btnBg = isDark ? '#FFFFFF' : '#000000';
  const btnText = isDark ? '#000000' : '#FFFFFF';

  return (
    <View style={[styles.container, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
          电脑端文件 · 免下载流媒体
        </Text>
        <Text style={[styles.headerCount, { color: theme.colors.textSecondary }]}>
          {items.length} 项
        </Text>
      </View>

      <View style={styles.list}>
        {items.map((item) => {
          const isPlayable = item.kind === 'video' || item.kind === 'audio';
          const actionLabel = isPlayable ? '在线播放' : '在线预览';
          const location = item.deviceName
            ? `${item.deviceName} · ${item.rootLabel}`
            : item.rootLabel;

          return (
            <View
              key={item.fileId}
              style={[styles.itemRow, { borderTopColor: cardBorder }]}
            >
              <View style={styles.metaCol}>
                <View style={styles.titleRow}>
                  <View style={[styles.kindBadge, { backgroundColor: badgeBg }]}>
                    <Text style={[styles.kindText, { color: theme.colors.text }]}>
                      {KIND_LABELS[item.kind]}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.fileName, { color: theme.colors.text }]}
                  >
                    {item.name}
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.subText, { color: theme.colors.textSecondary }]}
                >
                  {formatBytes(item.sizeBytes)} · {location}
                  {item.readable === false ? ' · 无读权限' : ''}
                  {item.needsTranscode && !item.hlsUrl ? ' · 需转码' : ''}
                </Text>
              </View>

              <View style={styles.actionsRow}>
                {onExternalOpen ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`第三方打开 ${item.name}`}
                    onPress={() => onExternalOpen(item)}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      { borderColor: cardBorder, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: theme.colors.text }]}>
                      第三方打开
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${actionLabel} ${item.name}`}
                  onPress={() => onOpenItem(item)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    { backgroundColor: btnBg, opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Text style={[styles.actionBtnText, { color: btnText }]}>
                    {actionLabel}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: '94%',
    borderRadius: radii.medium,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 2,
  },
  headerTitle: {
    ...typography.caption,
    fontWeight: '600',
  },
  headerCount: {
    ...typography.caption,
  },
  list: {
    gap: 2,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  metaCol: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kindBadge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  kindText: {
    fontSize: 10,
    fontWeight: '600',
  },
  fileName: {
    ...typography.body,
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  subText: {
    ...typography.caption,
    fontSize: 11,
  },
  actionBtn: {
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryBtn: {
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  secondaryBtnText: {
    fontSize: 11,
    fontWeight: '500',
  },
});
