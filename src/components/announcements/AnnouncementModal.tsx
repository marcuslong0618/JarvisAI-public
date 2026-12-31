import { useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  filterUnreadAnnouncements,
  formatAnnouncementTime,
  getAnnouncementLevelLabel,
  type AnnouncementItem,
} from '@/services/announcements/announcementService';
import { useAnnouncementStore } from '@/stores/announcementStore';

export function AnnouncementModal() {
  const theme = useColorTheme();
  const modalVisible = useAnnouncementStore((s) => s.modalVisible);
  const modalMode = useAnnouncementStore((s) => s.modalMode);
  const items = useAnnouncementStore((s) => s.items);
  const readIds = useAnnouncementStore((s) => s.readIds);
  const loading = useAnnouncementStore((s) => s.loading);
  const currentIndex = useAnnouncementStore((s) => s.currentIndex);
  const acknowledgeCurrent = useAnnouncementStore((s) => s.acknowledgeCurrent);
  const markAllRead = useAnnouncementStore((s) => s.markAllRead);
  const closeModal = useAnnouncementStore((s) => s.closeModal);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadItems = useMemo(
    () => filterUnreadAnnouncements(items, readIds),
    [items, readIds],
  );

  if (!modalVisible) {
    return null;
  }

  const isUnreadMode = modalMode === 'unread';
  const activeUnread: AnnouncementItem | undefined =
    unreadItems[currentIndex] ?? unreadItems[0];

  if (isUnreadMode && !activeUnread) {
    return null;
  }

  const hasMultipleUnread = isUnreadMode && unreadItems.length > 1;
  const isLastUnread =
    isUnreadMode &&
    (unreadItems.length <= 1 || currentIndex >= unreadItems.length - 1);

  return (
    <Modal
      animationType="fade"
      onRequestClose={closeModal}
      transparent
      visible={modalVisible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="关闭系统公告弹窗"
          onPress={closeModal}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.separator,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
                系统公告
              </Text>
              {hasMultipleUnread ? (
                <View
                  style={[
                    styles.countPill,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.countPillText,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {Math.min(currentIndex + 1, unreadItems.length)} /{' '}
                    {unreadItems.length}
                  </Text>
                </View>
              ) : null}
            </View>
            <Pressable
              accessibilityLabel="关闭"
              accessibilityRole="button"
              onPress={closeModal}
              style={[
                styles.closeBtn,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                },
              ]}
            >
              <Text style={[styles.closeBtnText, { color: theme.colors.text }]}>
                关闭
              </Text>
            </Pressable>
          </View>

          {isUnreadMode && activeUnread ? (
            <>
              <View style={styles.metaRow}>
                <View
                  style={[
                    styles.levelPill,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                    },
                  ]}
                >
                  <Text
                    style={[styles.levelPillText, { color: theme.colors.text }]}
                  >
                    {getAnnouncementLevelLabel(activeUnread.level)}
                  </Text>
                </View>
                {activeUnread.pinned ? (
                  <View
                    style={[
                      styles.levelPill,
                      {
                        backgroundColor: theme.colors.primaryFill,
                        borderColor: theme.colors.primaryFill,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.levelPillText,
                        { color: theme.colors.primaryFillText },
                      ]}
                    >
                      置顶
                    </Text>
                  </View>
                ) : null}
                {formatAnnouncementTime(
                  activeUnread.starts_at ?? activeUnread.created_at,
                ) ? (
                  <Text
                    style={[
                      styles.timeText,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    {formatAnnouncementTime(
                      activeUnread.starts_at ?? activeUnread.created_at,
                    )}
                  </Text>
                ) : null}
              </View>

              <Text style={[styles.itemTitle, { color: theme.colors.text }]}>
                {activeUnread.title}
              </Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                style={styles.bodyScroll}
              >
                <Text
                  selectable
                  style={[
                    styles.bodyText,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {activeUnread.content}
                </Text>
              </ScrollView>

              <View style={styles.actionsRow}>
                {hasMultipleUnread ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void markAllRead()}
                    style={[
                      styles.secondaryPillBtn,
                      styles.flexBtn,
                      {
                        backgroundColor: theme.colors.bgSecondary,
                        borderColor: theme.colors.separator,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.secondaryPillBtnText,
                        { color: theme.colors.text },
                      ]}
                    >
                      全部已读
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void acknowledgeCurrent()}
                  style={[
                    styles.primaryPillBtn,
                    styles.flexBtn,
                    { backgroundColor: theme.colors.primaryFill },
                  ]}
                >
                  <Text
                    style={[
                      styles.primaryPillBtnText,
                      { color: theme.colors.primaryFillText },
                    ]}
                  >
                    {isLastUnread ? '知道了' : '下一条'}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <ScrollView
                showsVerticalScrollIndicator={false}
                style={styles.listScroll}
              >
                {loading && items.length === 0 ? (
                  <Text
                    style={[
                      styles.emptyText,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    正在加载公告...
                  </Text>
                ) : items.length === 0 ? (
                  <Text
                    style={[
                      styles.emptyText,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    当前暂无生效中的系统公告
                  </Text>
                ) : (
                  items.map((item) => {
                    const isUnread = !readSet.has(item.id);
                    const timeStr = formatAnnouncementTime(
                      item.starts_at ?? item.created_at,
                    );
                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.listItemCard,
                          {
                            backgroundColor: theme.colors.bgSecondary,
                            borderColor: theme.colors.separator,
                          },
                        ]}
                      >
                        <View style={styles.metaRow}>
                          <View
                            style={[
                              styles.levelPill,
                              {
                                backgroundColor: theme.colors.bgElevated,
                                borderColor: theme.colors.separator,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.levelPillText,
                                { color: theme.colors.text },
                              ]}
                            >
                              {getAnnouncementLevelLabel(item.level)}
                            </Text>
                          </View>
                          {item.pinned ? (
                            <View
                              style={[
                                styles.levelPill,
                                {
                                  backgroundColor: theme.colors.primaryFill,
                                  borderColor: theme.colors.primaryFill,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.levelPillText,
                                  { color: theme.colors.primaryFillText },
                                ]}
                              >
                                置顶
                              </Text>
                            </View>
                          ) : null}
                          {isUnread ? (
                            <View
                              accessibilityLabel="未读"
                              style={[
                                styles.unreadDot,
                                { backgroundColor: theme.colors.text },
                              ]}
                            />
                          ) : null}
                          {timeStr ? (
                            <Text
                              style={[
                                styles.timeText,
                                { color: theme.colors.textTertiary },
                              ]}
                            >
                              {timeStr}
                            </Text>
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.listItemTitle,
                            { color: theme.colors.text },
                          ]}
                        >
                          {item.title}
                        </Text>
                        <Text
                          selectable
                          style={[
                            styles.listItemBody,
                            { color: theme.colors.textSecondary },
                          ]}
                        >
                          {item.content}
                        </Text>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {unreadItems.length > 0 ? (
                <View style={styles.actionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void markAllRead()}
                    style={[
                      styles.primaryPillBtn,
                      styles.flexBtn,
                      { backgroundColor: theme.colors.primaryFill },
                    ]}
                  >
                    <Text
                      style={[
                        styles.primaryPillBtnText,
                        { color: theme.colors.primaryFillText },
                      ]}
                    >
                      全部标为已读
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '84%',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  countPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  countPillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  closeBtn: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  levelPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  levelPillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  timeText: {
    fontSize: 11.5,
    marginLeft: 'auto',
  },
  itemTitle: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
    marginBottom: 10,
  },
  bodyScroll: {
    maxHeight: 260,
    marginBottom: 16,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  listScroll: {
    maxHeight: 380,
  },
  listItemCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    marginBottom: 10,
  },
  listItemTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 20,
    marginBottom: 6,
  },
  listItemBody: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  emptyText: {
    fontSize: 13.5,
    textAlign: 'center',
    paddingVertical: 32,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  flexBtn: {
    flex: 1,
  },
  primaryPillBtn: {
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPillBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryPillBtn: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryPillBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
