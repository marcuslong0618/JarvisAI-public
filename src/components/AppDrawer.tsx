import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { radii, spacing, typography } from '@/constants/theme';
import { ScalePressable } from '@/components/ui';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  isHighlightedMembershipTier,
  resolveMembershipTierLabel,
  useCloudSession,
  type CloudSessionSnapshot,
} from '@/services/auth/authClient';
import type { Conversation } from '@/types/chat';
import type { Id } from '@/types/jarvis-contracts';

/**
 * 沉浸式首页左侧滑出抽屉（纯 React Native Animated + PanResponder，100% Expo Go 兼容）。
 *
 * 布局结构：
 * - 顶部：粗体 JarvisAI + 圆形搜索按钮（点击原地展开搜索框实时过滤会话）
 * - 功能入口区（线框图标 + 中文标签）：远程项目、记忆、知识图谱、成本控制
 * - 会话列表区：置顶（支持长按置顶/取消置顶）+ 最近（当前会话浅灰圆角高亮）
 * - 底部悬浮双按钮：左下高对比单色胶囊「✎ 聊天」 + 右下圆形头像按钮（直达设置页）
 */

export type DrawerNavTarget = 'remote' | 'files' | 'sandbox' | 'memory' | 'jkg' | 'budget' | 'settings';

export interface AppDrawerProps {
  visible: boolean;
  onClose: () => void;
  conversations: readonly Conversation[];
  currentConversationId: Id | null;
  pinnedIds: readonly Id[];
  onSelectConversation: (conversationId: Id) => void;
  onTogglePin: (conversationId: Id) => void;
  onDeleteConversation?: (conversationId: Id) => void;
  onNewConversation: () => void;
  onNavigate: (target: DrawerNavTarget) => void;
  userInitial: string;
  progress?: Animated.Value;
  cloudSession?: CloudSessionSnapshot;
  onOpenAccount?: () => void;
}

const NAV_ITEMS: readonly {
  key: Exclude<DrawerNavTarget, 'settings'>;
  label: string;
  symbol:
    | 'folder'
    | 'externaldrive'
    | 'terminal'
    | 'brain'
    | 'point.3.connected.trianglepath.dotted'
    | 'yensign.circle';
  fallback: string;
}[] = [
  { key: 'remote', label: '远程项目', symbol: 'folder', fallback: '⌘' },
  { key: 'files', label: '文件管理', symbol: 'externaldrive', fallback: '▤' },
  { key: 'sandbox', label: 'Linux 沙盒', symbol: 'terminal', fallback: '>_ ' },
  { key: 'memory', label: '记忆', symbol: 'brain', fallback: '◎' },
  {
    key: 'jkg',
    label: '知识图谱',
    symbol: 'point.3.connected.trianglepath.dotted',
    fallback: '◈',
  },
  { key: 'budget', label: '成本控制', symbol: 'yensign.circle', fallback: '¥' },
];

function formatCredits(value: number | undefined | null): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(2).replace(/\.?0+$/, '');
}

export function AppDrawer({
  visible,
  onClose,
  conversations,
  currentConversationId,
  pinnedIds,
  onSelectConversation,
  onTogglePin,
  onDeleteConversation,
  onNewConversation,
  onNavigate,
  userInitial,
  progress,
  cloudSession: cloudSessionOverride,
  onOpenAccount,
}: AppDrawerProps) {
  const theme = useColorTheme();
  const storeCloudSession = useCloudSession();
  const cloudSession = cloudSessionOverride ?? storeCloudSession;
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = Math.min(310, Math.round(windowWidth * 0.82));
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [reduceMotion, setReduceMotion] = useState(false);
  const internalTranslateX = useRef(new Animated.Value(visible ? 0 : -drawerWidth)).current;
  const internalBackdropOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (progress === undefined) {
      if (reduceMotion) {
        Animated.parallel([
          Animated.timing(internalTranslateX, {
            toValue: visible ? 0 : -drawerWidth,
            duration: 0,
            useNativeDriver: true,
          }),
          Animated.timing(internalBackdropOpacity, {
            toValue: visible ? 1 : 0,
            duration: 120,
            useNativeDriver: true,
          }),
        ]).start();
      } else {
        Animated.parallel([
          Animated.spring(internalTranslateX, {
            toValue: visible ? 0 : -drawerWidth,
            tension: 68,
            friction: 12,
            useNativeDriver: true,
          }),
          Animated.timing(internalBackdropOpacity, {
            toValue: visible ? 1 : 0,
            duration: 210,
            useNativeDriver: true,
          }),
        ]).start();
      }
    }
    if (!visible) {
      setSearchOpen(false);
      setQuery('');
    }
  }, [visible, progress, drawerWidth, reduceMotion, internalTranslateX, internalBackdropOpacity]);

  const translateX = progress
    ? progress.interpolate({
        inputRange: [0, 1],
        outputRange: [-drawerWidth, 0],
      })
    : internalTranslateX;

  const backdropOpacity = progress
    ? progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 1],
      })
    : internalBackdropOpacity;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dx < -14 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_, gesture) => {
          if (gesture.dx < 0) {
            if (progress) {
              const ratio = Math.max(0, 1 + gesture.dx / drawerWidth);
              progress.setValue(ratio);
            } else {
              internalTranslateX.setValue(Math.max(-drawerWidth, gesture.dx));
            }
          }
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx < -drawerWidth * 0.28 || gesture.vx < -0.45) {
            onClose();
          } else if (progress) {
            Animated.spring(progress, {
              toValue: 1,
              tension: 68,
              friction: 12,
              useNativeDriver: true,
            }).start();
          } else {
            Animated.spring(internalTranslateX, {
              toValue: 0,
              useNativeDriver: true,
            }).start();
          }
        },
      }),
    [onClose, progress, drawerWidth, internalTranslateX],
  );

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (q.length === 0) {
      return sorted;
    }
    return sorted.filter((conv) => conv.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const pinnedConversations = useMemo(
    () => filtered.filter((conv) => pinnedSet.has(conv.id)),
    [filtered, pinnedSet],
  );
  const recentConversations = useMemo(
    () => filtered.filter((conv) => !pinnedSet.has(conv.id)),
    [filtered, pinnedSet],
  );

  const confirmDeleteConversation = (conv: Conversation) => {
    if (!onDeleteConversation) {
      return;
    }
    Alert.alert(
      '删除会话？',
      `“${conv.title}”及其所有消息将被删除，且无法恢复。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => onDeleteConversation(conv.id),
        },
      ],
    );
  };

  const handleConversationLongPress = (conv: Conversation, isPinned: boolean) => {
    if (!onDeleteConversation) {
      onTogglePin(conv.id);
      return;
    }
    Alert.alert(conv.title, undefined, [
      {
        text: isPinned ? '取消置顶' : '置顶会话',
        onPress: () => onTogglePin(conv.id),
      },
      {
        text: '删除会话',
        style: 'destructive',
        onPress: () => confirmDeleteConversation(conv),
      },
      { text: '取消', style: 'cancel' },
    ]);
  };

  const renderConversationRow = (conv: Conversation, isPinned: boolean) => {
    const active = conv.id === currentConversationId;
    return (
      <View
        key={conv.id}
        style={[
          styles.convRowWrap,
          active && { backgroundColor: theme.colors.bgSecondary },
        ]}
      >
        <Pressable
          accessibilityHint={
            isPinned ? '长按可取消置顶或删除' : '长按可置顶或删除'
          }
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          onLongPress={() => handleConversationLongPress(conv, isPinned)}
          onPress={() => {
            onSelectConversation(conv.id);
            onClose();
          }}
          style={({ pressed }) => [styles.convRow, pressed && { opacity: 0.75 }]}
          testID={`drawer-conv-${conv.id}`}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.convTitle,
              { color: theme.colors.text },
              active && styles.convTitleActive,
            ]}
          >
            {conv.title}
          </Text>
          {active ? (
            <View
              style={[
                styles.convActiveDot,
                { backgroundColor: theme.colors.text },
              ]}
            />
          ) : null}
        </Pressable>
        {onDeleteConversation ? (
          <Pressable
            accessibilityLabel={`删除会话 ${conv.title}`}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => confirmDeleteConversation(conv)}
            style={({ pressed }) => [
              styles.convDeleteBtn,
              pressed && { opacity: 0.6 },
            ]}
            testID={`drawer-conv-delete-${conv.id}`}
          >
            <SymbolView
              fallback={
                <Text
                  style={[
                    styles.convDeleteFallback,
                    { color: theme.colors.textTertiary },
                  ]}
                >
                  ×
                </Text>
              }
              name="trash"
              size={14}
              tintColor={theme.colors.textTertiary}
            />
          </Pressable>
        ) : null}
      </View>
    );
  };

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.overlay} testID="app-drawer">
      <Animated.View
        style={[
          styles.backdrop,
          { backgroundColor: theme.colors.overlay, opacity: backdropOpacity },
        ]}
      >
        <Pressable
          accessibilityLabel="关闭抽屉"
          accessibilityRole="button"
          onPress={onClose}
          style={styles.backdropPress}
          testID="drawer-backdrop"
        />
      </Animated.View>

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.drawer,
          {
            backgroundColor: theme.colors.bgElevated,
            borderRightColor: theme.colors.separator,
            paddingBottom: Math.max(insets.bottom, spacing.md),
            paddingTop: Math.max(insets.top, spacing.md),
            transform: [{ translateX }],
            width: drawerWidth,
          },
        ]}
      >
        <View style={styles.header}>
          <Text style={[styles.brand, { color: theme.colors.text }]}>JarvisAI</Text>
          <Pressable
            accessibilityLabel="搜索会话"
            accessibilityRole="button"
            accessibilityState={{ expanded: searchOpen }}
            hitSlop={4}
            onPress={() => {
              setSearchOpen((prev) => {
                if (prev) setQuery('');
                return !prev;
              });
            }}
            style={({ pressed }) => [
              styles.searchCircle,
              {
                backgroundColor: pressed ? theme.colors.controlSelectedBg : theme.colors.bgSecondary,
                borderColor: theme.colors.separator,
              },
            ]}
            testID="drawer-search-button"
          >
            <SymbolView
              fallback={
                <Text style={[styles.iconFallback, { color: theme.colors.text }]}>⌕</Text>
              }
              name="magnifyingglass"
              size={16}
              tintColor={theme.colors.text}
            />
          </Pressable>
        </View>

        {searchOpen ? (
          <View style={styles.searchWrap}>
            <TextInput
              autoFocus
              onChangeText={setQuery}
              placeholder="搜索历史会话…"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.searchInput,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                  color: theme.colors.text,
                },
              ]}
              testID="drawer-search-input"
              value={query}
            />
          </View>
        ) : null}

        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.scroll}
        >
          <View style={styles.navSection}>
            {NAV_ITEMS.map((item) => (
              <Pressable
                accessibilityLabel={item.label}
                accessibilityRole="button"
                key={item.key}
                onPress={() => {
                  onClose();
                  onNavigate(item.key);
                }}
                style={({ pressed }) => [
                  styles.navRow,
                  pressed && { backgroundColor: theme.colors.bgSecondary },
                ]}
                testID={`drawer-nav-${item.key}`}
              >
                <SymbolView
                  fallback={
                    <Text style={[styles.navIconFallback, { color: theme.colors.text }]}>
                      {item.fallback}
                    </Text>
                  }
                  name={item.symbol}
                  size={18}
                  tintColor={theme.colors.text}
                />
                <Text style={[styles.navLabel, { color: theme.colors.text }]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View
            style={[styles.divider, { backgroundColor: theme.colors.separator }]}
          />

          {pinnedConversations.length > 0 ? (
            <View style={styles.listSection} testID="drawer-pinned-section">
              <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
                置顶
              </Text>
              {pinnedConversations.map((conv) =>
                renderConversationRow(conv, true),
              )}
            </View>
          ) : null}

          <View style={styles.listSection} testID="drawer-recent-section">
            <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>
              最近
            </Text>
            {recentConversations.length === 0 ? (
              <Text style={[styles.emptyHint, { color: theme.colors.textSecondary }]}>
                {query.trim().length > 0 ? '没有匹配的会话' : '暂无历史会话'}
              </Text>
            ) : (
              recentConversations.map((conv) =>
                renderConversationRow(conv, false),
              )
            )}
          </View>
        </ScrollView>

        <View style={styles.accountWrap}>
          {cloudSession.loggedIn && cloudSession.quota ? (
            <ScalePressable
              accessibilityLabel="管理云端账号与积分额度"
              accessibilityRole="button"
              onPress={() => {
                onClose();
                if (onOpenAccount) {
                  onOpenAccount();
                } else {
                  void import('expo-router').then(({ router }) => {
                    router.push('/account');
                  });
                }
              }}
              style={[
                styles.accountCard,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                },
              ]}
              testID="drawer-cloud-account-card"
            >
              <View style={styles.accountLeft}>
                <Text
                  numberOfLines={1}
                  style={[styles.accountEmail, { color: theme.colors.text }]}
                >
                  {cloudSession.quota.email}
                </Text>
                <View
                  style={[
                    styles.tierBadge,
                    isHighlightedMembershipTier(cloudSession.quota.membership_tier)
                      ? { backgroundColor: theme.colors.primaryFill }
                      : {
                          borderColor: theme.colors.separator,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                  ]}
                  testID="drawer-membership-badge"
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tierBadgeText,
                      {
                        color: isHighlightedMembershipTier(
                          cloudSession.quota.membership_tier,
                        )
                          ? theme.colors.primaryFillText
                          : theme.colors.textSecondary,
                      },
                    ]}
                  >
                    {resolveMembershipTierLabel(
                      cloudSession.quota.membership_tier,
                      cloudSession.quota.membership_tier_label,
                    )}
                  </Text>
                </View>
              </View>
              <Text
                style={[styles.accountCredits, { color: theme.colors.text }]}
                testID="drawer-cloud-credits"
              >
                {formatCredits(cloudSession.quota.balance_credits)} 积分
              </Text>
            </ScalePressable>
          ) : (
            <ScalePressable
              accessibilityLabel="登录或注册领免费积分"
              accessibilityRole="button"
              onPress={() => {
                onClose();
                if (onOpenAccount) {
                  onOpenAccount();
                } else {
                  void import('expo-router').then(({ router }) => {
                    router.push('/account');
                  });
                }
              }}
              style={[
                styles.authCtaButton,
                { backgroundColor: theme.colors.primaryFill },
              ]}
              testID="drawer-cloud-auth-cta"
            >
              <Text
                style={[
                  styles.authCtaText,
                  { color: theme.colors.primaryFillText },
                ]}
              >
                登录 / 注册领免费积分
              </Text>
            </ScalePressable>
          )}
        </View>

        <View style={[styles.footer, { borderTopColor: theme.colors.separator }]}>
          <ScalePressable
            accessibilityLabel="新建聊天"
            accessibilityRole="button"
            onPress={() => {
              onNewConversation();
              onClose();
            }}
            style={[
              styles.newChatPill,
              { backgroundColor: theme.colors.primaryFill },
            ]}
            testID="drawer-new-chat"
          >
            <SymbolView
              fallback={
                <Text style={[styles.newChatPillText, { color: theme.colors.primaryFillText }]}>
                  ✎
                </Text>
              }
              name="square.and.pencil"
              size={15}
              tintColor={theme.colors.primaryFillText}
            />
            <Text style={[styles.newChatPillText, { color: theme.colors.primaryFillText }]}>
              聊天
            </Text>
          </ScalePressable>

          <ScalePressable
            accessibilityLabel="打开设置"
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onNavigate('settings');
            }}
            style={[
              styles.avatarButton,
              {
                backgroundColor: theme.colors.bgSecondary,
                borderColor: theme.colors.separator,
              },
            ]}
            testID="drawer-avatar-settings"
          >
            <Text style={[styles.avatarInitial, { color: theme.colors.text }]}>
              {userInitial}
            </Text>
          </ScalePressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 40,
  },
  backdrop: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  backdropPress: {
    flex: 1,
  },
  drawer: {
    borderRightWidth: StyleSheet.hairlineWidth,
    bottom: 0,
    left: 0,
    paddingHorizontal: spacing.md,
    position: 'absolute',
    top: 0,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  brand: {
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 28,
  },
  searchCircle: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  iconFallback: {
    fontSize: 16,
    fontWeight: '600',
  },
  searchWrap: {
    marginBottom: spacing.sm,
  },
  searchInput: {
    ...typography.subheadline,
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
  },
  scroll: {
    flex: 1,
  },
  navSection: {
    gap: 2,
    paddingBottom: spacing.sm,
  },
  navRow: {
    alignItems: 'center',
    borderRadius: radii.medium,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  navIconFallback: {
    fontSize: 16,
    textAlign: 'center',
    width: 20,
  },
  navLabel: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 22,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: spacing.xs,
  },
  listSection: {
    gap: 2,
    paddingTop: spacing.sm,
  },
  sectionTitle: {
    ...typography.footnote,
    fontWeight: '600',
    marginBottom: 4,
    paddingHorizontal: spacing.sm,
  },
  convRowWrap: {
    alignItems: 'center',
    borderRadius: radii.medium,
    flexDirection: 'row',
    minHeight: 44,
    paddingLeft: spacing.sm,
    paddingRight: spacing.xs,
  },
  convRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    minHeight: 44,
    minWidth: 0,
    paddingRight: spacing.xs,
  },
  convDeleteBtn: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  convDeleteFallback: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 18,
  },
  convTitle: {
    ...typography.subheadline,
    flex: 1,
  },
  convTitleActive: {
    fontWeight: '600',
  },
  convActiveDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  emptyHint: {
    ...typography.footnote,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  accountWrap: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  authCtaButton: {
    alignItems: 'center',
    borderRadius: radii.medium,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  authCtaText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  accountCard: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
  },
  accountLeft: {
    alignItems: 'flex-start',
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  accountEmail: {
    ...typography.footnote,
    fontWeight: '600',
  },
  tierBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  tierBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 13,
  },
  accountCredits: {
    ...typography.footnote,
    flexShrink: 0,
    fontWeight: '700',
  },
  footer: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
  },
  newChatPill: {
    alignItems: 'center',
    borderRadius: 22,
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.lg,
  },
  newChatPillText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  avatarButton: {
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  avatarInitial: {
    ...typography.subheadline,
    fontWeight: '700',
  },
});
