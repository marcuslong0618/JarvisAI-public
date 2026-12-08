import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SubpageHeader } from '@/components/common/SubpageHeader';
import { ExternalOpenSheet } from '@/components/media/ExternalOpenSheet';
import { StreamPlayerModal } from '@/components/media/StreamPlayerModal';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  MediaOpsClient,
  type BrowseFolderEntry,
  type BrowseRootEntry,
  type RemoteMediaFileEntry,
} from '@/services/bridge/mediaOpsClient';
import type { JaiMediaFileItem } from '@/services/jai/types';
import { formatBytes } from '@/services/multimodal/types';
import { getDesktopLinkStore, type DesktopLink } from '@/services/security/apiKeyStore';

type FileKindFilter = 'all' | 'video' | 'image' | 'doc' | 'audio';

const KIND_FILTERS: ReadonlyArray<{ key: FileKindFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'video', label: '视频' },
  { key: 'image', label: '图片' },
  { key: 'doc', label: '文档' },
  { key: 'audio', label: '音频' },
];

const KIND_ICON: Record<RemoteMediaFileEntry['kind'], string> = {
  video: '▶',
  audio: '♫',
  image: '▣',
  doc: '▤',
};

function toMediaItem(
  entry: RemoteMediaFileEntry,
  deviceName?: string,
  rootLabel?: string,
): JaiMediaFileItem {
  return {
    fileId: entry.file_id,
    name: entry.name,
    kind: entry.kind,
    mimeType: entry.mime_type,
    sizeBytes: entry.size_bytes,
    rootLabel: rootLabel || entry.root_label || '电脑',
    ...(deviceName ? { deviceName } : {}),
    canDirectPlay: entry.can_direct_play,
    needsTranscode: entry.needs_transcode,
    ...(typeof entry.readable === 'boolean' ? { readable: entry.readable } : {}),
    streamUrl: null,
    hlsUrl: null,
    previewUrl: null,
  };
}

type ListRow =
  | { type: 'root'; key: string; root: BrowseRootEntry }
  | { type: 'folder'; key: string; folder: BrowseFolderEntry }
  | { type: 'file'; key: string; file: RemoteMediaFileEntry };

export default function FilesScreen() {
  const theme = useColorTheme();
  const isDark = theme.colors.bg === '#000000';
  const border = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)';
  const chipBg = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)';
  const activeBg = isDark ? '#FFFFFF' : '#000000';
  const activeText = isDark ? '#000000' : '#FFFFFF';

  const [link, setLink] = useState<DesktopLink | null>(null);
  const [checkingLink, setCheckingLink] = useState(true);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [rootId, setRootId] = useState<string>('');
  const [rootLabel, setRootLabel] = useState<string>('');
  const [relPath, setRelPath] = useState<string>('');
  const [kind, setKind] = useState<FileKindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [roots, setRoots] = useState<BrowseRootEntry[]>([]);
  const [folders, setFolders] = useState<BrowseFolderEntry[]>([]);
  const [files, setFiles] = useState<RemoteMediaFileEntry[]>([]);

  const [activeMedia, setActiveMedia] = useState<JaiMediaFileItem | null>(null);
  const [externalMedia, setExternalMedia] = useState<JaiMediaFileItem | null>(null);

  const client = useMemo(
    () => (link ? new MediaOpsClient({ link }) : null),
    [link],
  );

  const loadDirectory = useCallback(
    async (
      targetClient: MediaOpsClient,
      nextRootId: string,
      nextPath: string,
      nextKind: FileKindFilter,
      queryText: string,
    ) => {
      setLoading(true);
      setNotice(null);
      try {
        const trimmed = queryText.trim();
        if (trimmed.length > 0) {
          const res = await targetClient.searchFiles(trimmed, nextKind, 40);
          setFolders([]);
          setFiles(res.items);
          return;
        }
        const res = await targetClient.browseFiles({
          rootId: nextRootId,
          path: nextPath,
          kind: nextKind,
          sort: 'time',
        });
        if (res.mode === 'roots') {
          setRoots(res.roots ?? []);
          setFolders([]);
          setFiles([]);
        } else {
          setRootLabel(res.root_label ?? '');
          setFolders(res.folders);
          setFiles(res.files);
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : '加载目录失败');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const store = await getDesktopLinkStore();
        const saved = await store.readLink();
        if (cancelled) return;
        setLink(saved);
        if (saved) {
          const c = new MediaOpsClient({ link: saved });
          await loadDirectory(c, '', '', 'all', '');
        }
      } finally {
        if (!cancelled) setCheckingLink(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadDirectory]);

  const handleRefresh = useCallback(() => {
    if (!client) return;
    void loadDirectory(client, rootId, relPath, kind, searchQuery);
  }, [client, kind, loadDirectory, relPath, rootId, searchQuery]);

  const handleSelectRoot = (entry: BrowseRootEntry) => {
    if (!client) return;
    setSearchQuery('');
    setRootId(entry.root_id);
    setRootLabel(entry.label);
    setRelPath('');
    void loadDirectory(client, entry.root_id, '', kind, '');
  };

  const handleEnterFolder = (folder: BrowseFolderEntry) => {
    if (!client) return;
    setSearchQuery('');
    setRelPath(folder.path);
    void loadDirectory(client, rootId, folder.path, kind, '');
  };

  const handleBreadcrumb = (targetRootId: string, targetPath: string) => {
    if (!client) return;
    setSearchQuery('');
    setRootId(targetRootId);
    setRelPath(targetPath);
    if (!targetRootId) setRootLabel('');
    void loadDirectory(client, targetRootId, targetPath, kind, '');
  };

  const handleKindChange = (nextKind: FileKindFilter) => {
    setKind(nextKind);
    if (client) {
      void loadDirectory(client, rootId, relPath, nextKind, searchQuery);
    }
  };

  const ensureTokenForFile = useCallback(
    async (item: JaiMediaFileItem): Promise<JaiMediaFileItem | null> => {
      if (!client) return item;
      const tok = await client.issueStreamToken(item.fileId);
      return {
        ...item,
        streamUrl: tok.stream_url,
        hlsUrl: tok.hls_url,
        previewUrl: tok.preview_url,
        expiresAt: tok.expires_at,
      };
    },
    [client],
  );

  const handleOpenFile = async (entry: RemoteMediaFileEntry) => {
    const base = toMediaItem(entry, link?.deviceName, rootLabel || entry.root_label);
    if (base.readable === false) {
      setActiveMedia(base);
      return;
    }
    try {
      const ready = await ensureTokenForFile(base);
      setActiveMedia(ready ?? base);
    } catch {
      setActiveMedia(base);
    }
  };

  const handleOpenExternalMenu = async (entry: RemoteMediaFileEntry) => {
    const base = toMediaItem(entry, link?.deviceName, rootLabel || entry.root_label);
    try {
      const ready = await ensureTokenForFile(base);
      setExternalMedia(ready ?? base);
    } catch {
      setExternalMedia(base);
    }
  };

  const rows: ListRow[] = useMemo(() => {
    if (!rootId && searchQuery.trim().length === 0) {
      return roots.map((r) => ({ type: 'root', key: `root-${r.root_id}`, root: r }));
    }
    const fRows: ListRow[] = folders.map((f) => ({
      type: 'folder',
      key: `dir-${f.path}`,
      folder: f,
    }));
    const fileRows: ListRow[] = files.map((file) => ({
      type: 'file',
      key: `file-${file.file_id}`,
      file,
    }));
    return [...fRows, ...fileRows];
  }, [files, folders, rootId, roots, searchQuery]);

  const pathSegments = useMemo(
    () => (relPath ? relPath.split('/').filter(Boolean) : []),
    [relPath],
  );

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: theme.colors.bg }]}
    >
      <SubpageHeader
        onBack={() => router.back()}
        rightAction={
          link
            ? {
                label: loading ? '刷新中' : '刷新',
                onPress: handleRefresh,
                disabled: loading,
              }
            : undefined
        }
        title="文件管理"
      />

      {checkingLink ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={theme.colors.text} size="small" />
          <Text style={[styles.hintText, { color: theme.colors.textSecondary }]}>
            正在检查电脑连接…
          </Text>
        </View>
      ) : !link ? (
        <View style={styles.centerBox}>
          <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>
            尚未连接电脑端
          </Text>
          <Text style={[styles.hintText, { color: theme.colors.textSecondary }]}>
            请先在「设置 → 接受服务端连接」中完成扫码或令牌配对，即可直接浏览与播放电脑文件。
          </Text>
          <Pressable
            onPress={() => router.navigate('/(tabs)/settings')}
            style={[styles.primaryBtn, { backgroundColor: activeBg }]}
          >
            <Text style={[styles.primaryBtnText, { color: activeText }]}>
              前往设置配对
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.body}>
          <View style={[styles.searchRow, { borderColor: border, backgroundColor: chipBg }]}>
            <TextInput
              onChangeText={setSearchQuery}
              onSubmitEditing={handleRefresh}
              placeholder={`搜索 ${link.deviceName} 中的文件或视频…`}
              placeholderTextColor={theme.colors.textSecondary}
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.colors.text }]}
              value={searchQuery}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                hitSlop={8}
                onPress={() => {
                  setSearchQuery('');
                  if (client) void loadDirectory(client, rootId, relPath, kind, '');
                }}
              >
                <Text style={[styles.clearText, { color: theme.colors.textSecondary }]}>
                  清除
                </Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            contentContainerStyle={styles.filterBar}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.horizontalScroll}
          >
            {KIND_FILTERS.map((item) => {
              const selected = kind === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => handleKindChange(item.key)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: selected ? activeBg : chipBg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      { color: selected ? activeText : theme.colors.text },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            contentContainerStyle={styles.breadcrumbBar}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.horizontalScroll, styles.breadcrumbScroll, { borderBottomColor: border }]}
          >
            <Pressable onPress={() => handleBreadcrumb('', '')}>
              <Text style={[styles.crumbText, { color: theme.colors.text }]}>
                {link.deviceName}
              </Text>
            </Pressable>
            {rootId ? (
              <>
                <Text style={[styles.crumbSep, { color: theme.colors.textSecondary }]}>
                  /
                </Text>
                <Pressable onPress={() => handleBreadcrumb(rootId, '')}>
                  <Text style={[styles.crumbText, { color: theme.colors.text }]}>
                    {rootLabel || '目录'}
                  </Text>
                </Pressable>
              </>
            ) : null}
            {pathSegments.map((seg, idx) => {
              const segPath = pathSegments.slice(0, idx + 1).join('/');
              return (
                <View key={segPath} style={styles.crumbItem}>
                  <Text style={[styles.crumbSep, { color: theme.colors.textSecondary }]}>
                    /
                  </Text>
                  <Pressable onPress={() => handleBreadcrumb(rootId, segPath)}>
                    <Text style={[styles.crumbText, { color: theme.colors.text }]}>
                      {seg}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>

          {notice ? (
            <View style={[styles.noticeBar, { borderColor: border }]}>
              <Text style={[styles.noticeText, { color: theme.colors.textSecondary }]}>
                {notice}
              </Text>
            </View>
          ) : null}

          {loading && rows.length === 0 ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={theme.colors.text} size="small" />
            </View>
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(item) => item.key}
              style={styles.listFlex}
              ListEmptyComponent={
                <View style={styles.centerBox}>
                  <Text style={[styles.hintText, { color: theme.colors.textSecondary }]}>
                    当前目录下没有符合条件的文件
                  </Text>
                </View>
              }
              renderItem={({ item }) => {
                if (item.type === 'root') {
                  return (
                    <Pressable
                      onPress={() => handleSelectRoot(item.root)}
                      style={[styles.rowItem, { borderBottomColor: border }]}
                    >
                      <Text style={[styles.rowIcon, { color: theme.colors.text }]}>▤</Text>
                      <View style={styles.rowMeta}>
                        <Text style={[styles.rowTitle, { color: theme.colors.text }]}>
                          {item.root.label}
                        </Text>
                        <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                          授权根目录{item.root.readable ? '' : ' · 无读权限'}
                        </Text>
                      </View>
                      <Text style={[styles.chevron, { color: theme.colors.textSecondary }]}>
                        ›
                      </Text>
                    </Pressable>
                  );
                }

                if (item.type === 'folder') {
                  return (
                    <Pressable
                      onPress={() => handleEnterFolder(item.folder)}
                      style={[styles.rowItem, { borderBottomColor: border }]}
                    >
                      <Text style={[styles.rowIcon, { color: theme.colors.text }]}>▢</Text>
                      <View style={styles.rowMeta}>
                        <Text
                          numberOfLines={1}
                          style={[styles.rowTitle, { color: theme.colors.text }]}
                        >
                          {item.folder.name}
                        </Text>
                        <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                          文件夹 · {item.folder.modified_at.slice(0, 10)}
                        </Text>
                      </View>
                      <Text style={[styles.chevron, { color: theme.colors.textSecondary }]}>
                        ›
                      </Text>
                    </Pressable>
                  );
                }

                const f = item.file;
                return (
                  <Pressable
                    onPress={() => void handleOpenFile(f)}
                    style={[styles.rowItem, { borderBottomColor: border }]}
                  >
                    <Text style={[styles.rowIcon, { color: theme.colors.text }]}>
                      {KIND_ICON[f.kind]}
                    </Text>
                    <View style={styles.rowMeta}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowTitle, { color: theme.colors.text }]}
                      >
                        {f.name}
                      </Text>
                      <Text style={[styles.rowSub, { color: theme.colors.textSecondary }]}>
                        {formatBytes(f.size_bytes)} · {f.modified_at.slice(0, 10)}
                        {f.readable === false ? ' · 无读权限' : ''}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityLabel={`更多操作 ${f.name}`}
                      hitSlop={10}
                      onPress={() => void handleOpenExternalMenu(f)}
                      style={styles.moreBtn}
                    >
                      <Text style={[styles.moreText, { color: theme.colors.text }]}>···</Text>
                    </Pressable>
                  </Pressable>
                );
              }}
            />
          )}
        </View>
      )}

      <StreamPlayerModal
        item={activeMedia}
        onClose={() => setActiveMedia(null)}
        onRefreshToken={async (fileId) => {
          if (!activeMedia || activeMedia.fileId !== fileId) return null;
          return ensureTokenForFile(activeMedia);
        }}
        visible={activeMedia !== null}
      />

      <ExternalOpenSheet
        item={externalMedia}
        onClose={() => setExternalMedia(null)}
        onEnsureToken={ensureTokenForFile}
        visible={externalMedia !== null}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { flex: 1 },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  hintText: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginTop: 4,
  },
  primaryBtnText: { fontSize: 14, fontWeight: '600' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    height: 38,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  clearText: { fontSize: 12 },
  filterBar: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    alignItems: 'center',
  },
  horizontalScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  listFlex: {
    flex: 1,
  },
  filterChip: {
    borderRadius: 15,
    minHeight: 30,
    paddingHorizontal: 14,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  breadcrumbScroll: {
    width: '100%',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  breadcrumbBar: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    flexDirection: 'row',
  },
  crumbItem: { flexDirection: 'row', alignItems: 'center' },
  crumbText: { fontSize: 12, fontWeight: '500' },
  crumbSep: { fontSize: 12, marginHorizontal: 6 },
  noticeBar: {
    marginHorizontal: 14,
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: { fontSize: 12 },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowIcon: { fontSize: 16, width: 22, textAlign: 'center' },
  rowMeta: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 14, fontWeight: '500' },
  rowSub: { fontSize: 11 },
  chevron: { fontSize: 18 },
  moreBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  moreText: { fontSize: 16, fontWeight: '700', letterSpacing: 1 },
});
