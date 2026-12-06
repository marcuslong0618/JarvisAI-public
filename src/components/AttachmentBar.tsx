import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatBytes, type ChatAttachment } from '@/services/multimodal/types';

type AttachmentBarProps = {
  attachments: readonly ChatAttachment[];
  onRemove: (id: string) => void;
  onPreviewImage?: (uri: string) => void;
};

export function AttachmentBar({
  attachments,
  onRemove,
  onPreviewImage,
}: AttachmentBarProps) {
  const theme = useColorTheme();

  if (attachments.length === 0) return null;

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
    >
      {attachments.map((item) => {
        if (item.kind === 'image') {
          return (
            <View key={item.id} style={styles.imageCard}>
              <Pressable
                accessibilityLabel={`预览图片 ${item.name}`}
                onPress={() => onPreviewImage?.(item.localUri)}
              >
                <Image source={{ uri: item.localUri }} style={styles.thumb} />
              </Pressable>
              <Pressable
                accessibilityLabel={`移除图片 ${item.name}`}
                hitSlop={6}
                onPress={() => onRemove(item.id)}
                style={[
                  styles.removeBadge,
                  { backgroundColor: theme.colors.bgElevated, borderColor: theme.colors.cardBorder },
                ]}
              >
                <Text style={[styles.removeText, { color: theme.colors.text }]}>×</Text>
              </Pressable>
            </View>
          );
        }

        return (
          <View
            key={item.id}
            style={[
              styles.docChip,
              {
                backgroundColor: theme.colors.controlBg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <SymbolView
              fallback={<Text style={{ color: theme.colors.accent }}>📄</Text>}
              name="doc.text"
              size={15}
              tintColor={theme.colors.accent}
            />
            <View style={styles.docMeta}>
              <Text
                numberOfLines={1}
                style={[styles.docName, { color: theme.colors.text }]}
              >
                {item.name}
              </Text>
              <Text style={[styles.docSize, { color: theme.colors.textSecondary }]}>
                {formatBytes(item.sizeBytes)}
              </Text>
            </View>
            <Pressable
              accessibilityLabel={`移除文档 ${item.name}`}
              hitSlop={6}
              onPress={() => onRemove(item.id)}
            >
              <Text style={[styles.docClose, { color: theme.colors.textSecondary }]}>×</Text>
            </Pressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

type ImagePreviewModalProps = {
  uri: string | null;
  onClose: () => void;
};

export function ImagePreviewModal({ uri, onClose }: ImagePreviewModalProps) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={uri !== null}
    >
      <Pressable onPress={onClose} style={styles.previewOverlay}>
        <Pressable onPress={onClose} style={styles.previewCloseBtn}>
          <Text style={styles.previewCloseText}>关闭</Text>
        </Pressable>
        {uri !== null ? (
          <Image
            resizeMode="contain"
            source={{ uri }}
            style={styles.previewImage}
          />
        ) : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  docChip: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    maxWidth: 190,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  docClose: {
    fontSize: 16,
    fontWeight: '600',
    paddingLeft: 4,
  },
  docMeta: {
    flexShrink: 1,
    gap: 1,
  },
  docName: {
    ...typography.caption,
    fontWeight: '500',
  },
  docSize: {
    fontSize: 10,
  },
  imageCard: {
    position: 'relative',
  },
  previewCloseBtn: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    position: 'absolute',
    right: 20,
    top: 54,
    zIndex: 2,
  },
  previewCloseText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  previewImage: {
    height: '82%',
    width: '94%',
  },
  previewOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.92)',
    flex: 1,
    justifyContent: 'center',
  },
  removeBadge: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    height: 18,
    justifyContent: 'center',
    position: 'absolute',
    right: -4,
    top: -4,
    width: 18,
  },
  removeText: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  scroll: {
    marginBottom: spacing.xs,
    maxHeight: 62,
  },
  scrollContent: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 2,
    paddingTop: 4,
  },
  thumb: {
    borderRadius: radii.small,
    height: 48,
    width: 48,
  },
});
