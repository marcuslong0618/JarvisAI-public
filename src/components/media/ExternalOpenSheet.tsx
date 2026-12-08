import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { JaiMediaFileItem } from '@/services/jai/types';
import {
  copyStreamUrl,
  EXTERNAL_PLAYERS,
  openInExternalPlayer,
  shareFileWithOtherApps,
  type ExternalPlayerId,
} from '@/services/files/externalOpenService';

export interface ExternalOpenSheetProps {
  visible: boolean;
  item: JaiMediaFileItem | null;
  onClose: () => void;
  onEnsureToken?: (item: JaiMediaFileItem) => Promise<JaiMediaFileItem | null>;
}

export function ExternalOpenSheet({
  visible,
  item,
  onClose,
  onEnsureToken,
}: ExternalOpenSheetProps) {
  const theme = useColorTheme();
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  if (!visible || !item) return null;

  const isDark = theme.colors.bg === '#000000';
  const sheetBg = isDark ? '#0B0B0B' : '#FFFFFF';
  const border = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
  const isPlayable = item.kind === 'video' || item.kind === 'audio';

  const resolveReadyItem = async (): Promise<JaiMediaFileItem | null> => {
    if (item.streamUrl || item.previewUrl) return item;
    if (!onEnsureToken) return item;
    return onEnsureToken(item);
  };

  const handlePlayer = async (player: ExternalPlayerId, label: string) => {
    setBusyLabel(`正在拉起 ${label}…`);
    try {
      const ready = await resolveReadyItem();
      const url = ready?.streamUrl ?? ready?.hlsUrl;
      if (!url) {
        Alert.alert('无法拉起', '未获取到有效流媒体地址，请刷新后重试。');
        return;
      }
      await openInExternalPlayer(player, url);
      onClose();
    } catch {
      Alert.alert(
        `未检测到 ${label}`,
        `无法打开 ${label}，请确认手机已安装该应用，或改用「复制流链接」。`,
      );
    } finally {
      setBusyLabel(null);
    }
  };

  const handleCopy = async () => {
    setBusyLabel('正在复制流链接…');
    try {
      const ready = await resolveReadyItem();
      const url = ready?.streamUrl ?? ready?.previewUrl;
      if (!url) {
        Alert.alert('复制失败', '暂无可用流地址。');
        return;
      }
      await copyStreamUrl(url);
      onClose();
      Alert.alert('已复制流链接', '可在任意播放器中粘贴打开（4 小时内有效）。');
    } catch (err) {
      Alert.alert('复制失败', err instanceof Error ? err.message : '请稍后再试');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleShare = async () => {
    setBusyLabel('正在缓存文件用于分享…');
    try {
      const ready = await resolveReadyItem();
      const url = ready?.streamUrl ?? ready?.previewUrl;
      if (!ready || !url) {
        Alert.alert('分享失败', '暂无可用文件地址。');
        return;
      }
      await shareFileWithOtherApps(url, ready.name);
      onClose();
    } catch (err) {
      Alert.alert('分享失败', err instanceof Error ? err.message : '请稍后再试');
    } finally {
      setBusyLabel(null);
    }
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <Pressable onPress={onClose} style={styles.backdrop}>
        <Pressable
          onPress={() => {}}
          style={[styles.sheet, { backgroundColor: sheetBg, borderColor: border }]}
        >
          <View style={styles.header}>
            <Text numberOfLines={1} style={[styles.title, { color: theme.colors.text }]}>
              {item.name}
            </Text>
            <Pressable hitSlop={8} onPress={onClose}>
              <Text style={[styles.closeText, { color: theme.colors.textSecondary }]}>
                取消
              </Text>
            </Pressable>
          </View>

          {busyLabel ? (
            <View style={styles.busyRow}>
              <ActivityIndicator color={theme.colors.text} size="small" />
              <Text style={[styles.busyText, { color: theme.colors.text }]}>{busyLabel}</Text>
            </View>
          ) : null}

          {isPlayable ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary }]}>
                第三方播放器直连
              </Text>
              {EXTERNAL_PLAYERS.map((p) => (
                <Pressable
                  key={p.id}
                  disabled={busyLabel !== null}
                  onPress={() => void handlePlayer(p.id, p.label)}
                  style={({ pressed }) => [
                    styles.rowBtn,
                    { borderTopColor: border, opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Text style={[styles.rowTitle, { color: theme.colors.text }]}>{p.label}</Text>
                  <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                    {p.subtitle}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary }]}>
              通用操作
            </Text>
            <Pressable
              disabled={busyLabel !== null}
              onPress={() => void handleCopy()}
              style={({ pressed }) => [
                styles.rowBtn,
                { borderTopColor: border, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.rowTitle, { color: theme.colors.text }]}>复制流链接</Text>
              <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                4 小时内免登录直连播放或下载
              </Text>
            </Pressable>

            <Pressable
              disabled={busyLabel !== null}
              onPress={() => void handleShare()}
              style={({ pressed }) => [
                styles.rowBtn,
                { borderTopColor: border, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.rowTitle, { color: theme.colors.text }]}>
                用其他应用打开 / 系统分享
              </Text>
              <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                缓存后呼出系统分享面板（WPS / 微信 / 图书 / 备忘录等）
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 32,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  closeText: {
    fontSize: 14,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  busyText: {
    fontSize: 13,
  },
  section: {
    gap: 2,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  rowBtn: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  rowSub: {
    fontSize: 12,
  },
});
