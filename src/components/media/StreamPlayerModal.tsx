import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { JaiMediaFileItem } from '@/services/jai/types';
import { ExternalOpenSheet } from './ExternalOpenSheet';

export interface StreamPlayerModalProps {
  visible: boolean;
  item: JaiMediaFileItem | null;
  onClose: () => void;
  onRefreshToken?: (fileId: string) => Promise<JaiMediaFileItem | null>;
}

function VideoStreamBody({
  uri,
  onExpiredOrError,
}: {
  uri: string;
  onExpiredOrError: () => void;
}) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
    instance.play();
  });

  useEffect(() => {
    const sub = player.addListener('statusChange', (event) => {
      if (event.status === 'error') {
        onExpiredOrError();
      }
    });
    return () => {
      sub.remove();
    };
  }, [onExpiredOrError, player]);

  return (
    <View style={styles.videoWrap}>
      <VideoView
        allowsPictureInPicture
        fullscreenOptions={{ enable: true }}
        nativeControls
        player={player}
        style={styles.videoView}
      />
    </View>
  );
}

export function StreamPlayerModal({
  visible,
  item,
  onClose,
  onRefreshToken,
}: StreamPlayerModalProps) {
  const [activeItem, setActiveItem] = useState<JaiMediaFileItem | null>(item);
  const [docText, setDocText] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [retriedRefresh, setRetriedRefresh] = useState(false);
  const [externalSheetOpen, setExternalSheetOpen] = useState(false);

  useEffect(() => {
    setActiveItem(item);
    setDocText(null);
    setErrorText(
      item?.readable === false
        ? '该文件在电脑端无读取权限（可能是外接磁盘权限位为 0000 或 macOS 隐私权限未开启）。'
        : null,
    );
    setRetriedRefresh(false);
  }, [item]);

  const tryRefreshOnce = async (): Promise<JaiMediaFileItem | null> => {
    if (retriedRefresh || !activeItem || !onRefreshToken) return null;
    setRetriedRefresh(true);
    try {
      const next = await onRefreshToken(activeItem.fileId);
      if (next) {
        setActiveItem(next);
        setErrorText(null);
      }
      return next;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!visible || !activeItem || activeItem.kind !== 'doc') return;
    let cancelled = false;
    const loadDoc = async (target: JaiMediaFileItem) => {
      const url = target.previewUrl;
      if (!url) {
        setErrorText('暂无可用预览地址，请重新检索文件。');
        return;
      }
      setDocLoading(true);
      setErrorText(null);
      try {
        let resp = await fetch(url);
        if (resp.status === 410) {
          const refreshed = await tryRefreshOnce();
          if (refreshed?.previewUrl) {
            resp = await fetch(refreshed.previewUrl);
          }
        }
        if (!resp.ok) {
          throw new Error(`预览请求失败 (${resp.status})`);
        }
        const json = (await resp.json()) as { content?: string; truncated?: boolean };
        if (!cancelled) {
          const body = json.content ?? '';
          setDocText(json.truncated ? `${body}\n\n[已截断：仅展示前 64KB 内容]` : body);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorText(err instanceof Error ? err.message : '文档加载失败');
        }
      } finally {
        if (!cancelled) setDocLoading(false);
      }
    };
    void loadDoc(activeItem);
    return () => {
      cancelled = true;
    };
  }, [activeItem, visible]);

  if (!visible || !activeItem) return null;

  const isPlayable = activeItem.kind === 'video' || activeItem.kind === 'audio';
  const playUri = activeItem.hlsUrl ?? activeItem.streamUrl;

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      visible={visible}
    >
      <View style={styles.root}>
        <View style={styles.topBar}>
          <Text numberOfLines={1} style={styles.title}>
            {activeItem.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="第三方打开"
            onPress={() => setExternalSheetOpen(true)}
            style={styles.extBtn}
          >
            <Text style={styles.extText}>第三方打开</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭播放器"
            onPress={onClose}
            style={styles.closeBtn}
          >
            <Text style={styles.closeText}>关闭</Text>
          </Pressable>
        </View>

        <View style={styles.body}>
          {errorText ? (
            <View style={styles.centerBox}>
              <Text style={styles.errorText}>{errorText}</Text>
            </View>
          ) : isPlayable ? (
            playUri ? (
              <VideoStreamBody
                onExpiredOrError={() => {
                  void (async () => {
                    try {
                      const probe = await fetch(playUri, { headers: { Range: 'bytes=0-0' } });
                      if (probe.status === 403) {
                        const body = (await probe.json()) as { error?: { message?: string } };
                        setErrorText(
                          body?.error?.message ??
                            '电脑端无权读取该文件，请检查系统隐私权限或文件读权限。',
                        );
                        return;
                      }
                    } catch {
                      /* fall through to token refresh */
                    }
                    const next = await tryRefreshOnce();
                    if (!next) {
                      setErrorText('流媒体加载失败或令牌已过期，请重新搜索。');
                    }
                  })();
                }}
                uri={playUri}
              />
            ) : (
              <View style={styles.centerBox}>
                <Text style={styles.errorText}>
                  未获取到流媒体播放地址，请重新搜索文件。
                </Text>
              </View>
            )
          ) : activeItem.kind === 'image' ? (
            activeItem.previewUrl ? (
              <Image
                resizeMode="contain"
                source={{ uri: activeItem.previewUrl }}
                style={styles.imagePreview}
              />
            ) : (
              <View style={styles.centerBox}>
                <Text style={styles.errorText}>暂无可用图片预览地址。</Text>
              </View>
            )
          ) : docLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#FFFFFF" size="small" />
              <Text style={styles.loadingText}>正在加载文档预览…</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.docScroll}>
              <Text selectable style={styles.docText}>
                {docText ?? ''}
              </Text>
            </ScrollView>
          )}
        </View>
      </View>
      <ExternalOpenSheet
        item={activeItem}
        onClose={() => setExternalSheetOpen(false)}
        onEnsureToken={
          onRefreshToken ? async (target) => onRefreshToken(target.fileId) : undefined
        }
        visible={externalSheetOpen}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
    paddingTop: Platform.OS === 'ios' ? 52 : 24,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.2)',
    gap: 12,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  closeBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  closeText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '600',
  },
  extBtn: {
    borderColor: 'rgba(255,255,255,0.45)',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  extText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '500',
  },
  body: {
    flex: 1,
    backgroundColor: '#000000',
  },
  videoWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  videoView: {
    width: '100%',
    height: '100%',
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 10,
  },
  loadingText: {
    color: '#FFFFFF',
    fontSize: 13,
  },
  errorText: {
    color: '#FFFFFF',
    fontSize: 14,
    textAlign: 'center',
  },
  docScroll: {
    padding: 16,
  },
  docText: {
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 20,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
