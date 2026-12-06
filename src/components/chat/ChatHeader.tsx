import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { ScalePressable } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { ReasoningEffort } from '@/types/chat';

export type ChatHeaderProps = {
  /** 当前选中模型名称（本地模式）。 */
  modelName?: string | null;
  /** 当前思考档位（非 default 时在胶囊里附带极简标记）。 */
  reasoningEffort?: ReasoningEffort;
  /** 是否处于远程项目模式。 */
  remoteMode?: boolean;
  /** 远程项目名称。 */
  remoteProjectName?: string | null;
  /** 点击中间胶囊（本地切模型/思考，远程切项目）。 */
  onOpenModelMenu?: () => void;
  /** 远程模式下点击胶囊右侧退出。 */
  onExitRemote?: () => void;
  /** 右上角新建对话。 */
  onNewConversation: () => void;
  /** 左上角打开抽屉。 */
  onOpenDrawer?: () => void;
  /** 独立详情页返回。 */
  onBack?: () => void;
  isGenerating?: boolean;
};

const EFFORT_SHORT_LABEL: Record<ReasoningEffort, string | null> = {
  default: null,
  low: '低',
  medium: '中',
  high: '深',
};

export function ChatHeader({
  modelName,
  reasoningEffort = 'default',
  remoteMode = false,
  remoteProjectName,
  onOpenModelMenu,
  onExitRemote,
  onNewConversation,
  onOpenDrawer,
  onBack,
  isGenerating = false,
}: ChatHeaderProps) {
  const theme = useColorTheme();
  const effortSuffix = !remoteMode ? EFFORT_SHORT_LABEL[reasoningEffort] : null;
  const pillLabel = remoteMode
    ? `远程 · ${remoteProjectName ?? '项目'}`
    : `${modelName ?? '选择模型'}${effortSuffix ? ` · ${effortSuffix}` : ''}`;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bg,
        },
      ]}
    >
      {/* 左上圆形按钮：抽屉菜单 = 或返回 */}
      {onBack !== undefined ? (
        <ScalePressable
          accessibilityLabel="返回"
          accessibilityRole="button"
          hitSlop={6}
          onPress={onBack}
          style={[
            styles.circleButton,
            {
              backgroundColor: theme.colors.controlBg,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          <SymbolView
            fallback={
              <Text style={[styles.fallbackIcon, { color: theme.colors.text }]}>
                ‹
              </Text>
            }
            name="chevron.left"
            size={18}
            tintColor={theme.colors.text}
          />
        </ScalePressable>
      ) : onOpenDrawer !== undefined ? (
        <ScalePressable
          accessibilityLabel="打开菜单抽屉"
          accessibilityRole="button"
          hitSlop={6}
          onPress={onOpenDrawer}
          style={[
            styles.circleButton,
            {
              backgroundColor: theme.colors.controlBg,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="chat-header-menu"
        >
          <Text style={[styles.drawerMenuText, { color: theme.colors.text }]}>
            =
          </Text>
        </ScalePressable>
      ) : (
        <View style={styles.circleSpacer} />
      )}

      {/* 中间圆角胶囊：模型与思考档位 / 远程项目名 + 退出 */}
      <View style={styles.centerSlot}>
        <View
          style={[
            styles.centerPillWrap,
            {
              backgroundColor: theme.colors.controlBg,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          <ScalePressable
            accessibilityLabel={remoteMode ? '远程项目菜单' : '切换模型'}
            accessibilityRole="button"
            disabled={onOpenModelMenu === undefined}
            onPress={onOpenModelMenu}
            style={styles.centerPillPress}
            testID="chat-header-model-pill"
          >
            <Text
              ellipsizeMode="tail"
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={[styles.centerPillText, { color: theme.colors.text }]}
            >
              {pillLabel}
            </Text>
            {isGenerating ? (
              <Text
                maxFontSizeMultiplier={1.1}
                style={[styles.generatingDot, { color: theme.colors.textSecondary }]}
              >
                •
              </Text>
            ) : null}
            {!remoteMode ? (
              <SymbolView
                fallback={
                  <Text
                    style={[
                      styles.chevronFallback,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    ⌄
                  </Text>
                }
                name="chevron.down"
                size={11}
                tintColor={theme.colors.textSecondary}
              />
            ) : null}
          </ScalePressable>

          {remoteMode && onExitRemote !== undefined ? (
            <ScalePressable
              accessibilityLabel="退出远程模式"
              accessibilityRole="button"
              hitSlop={6}
              onPress={onExitRemote}
              style={[
                styles.exitRemoteBtn,
                { borderLeftColor: theme.colors.cardBorder },
              ]}
              testID="header-exit-remote"
            >
              <Text
                style={[
                  styles.exitRemoteText,
                  { color: theme.colors.textSecondary },
                ]}
              >
                ×
              </Text>
            </ScalePressable>
          ) : null}
        </View>
      </View>

      {/* 右上圆形新建对话按钮 */}
      <ScalePressable
        accessibilityLabel="新建会话"
        accessibilityRole="button"
        hitSlop={6}
        onPress={onNewConversation}
        style={[
          styles.circleButton,
          {
            backgroundColor: theme.colors.controlBg,
            borderColor: theme.colors.cardBorder,
          },
        ]}
        testID="chat-header-new"
      >
        <SymbolView
          fallback={
            <Text style={[styles.fallbackIcon, { color: theme.colors.text }]}>
              ＋
            </Text>
          }
          name="square.and.pencil"
          size={16}
          tintColor={theme.colors.text}
        />
      </ScalePressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.xs,
  },
  circleButton: {
    alignItems: 'center',
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  circleSpacer: {
    height: 38,
    width: 38,
  },
  drawerMenuText: {
    fontSize: 19,
    fontWeight: '600',
    lineHeight: 20,
  },
  fallbackIcon: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 20,
  },
  centerSlot: {
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  centerPillWrap: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    maxWidth: '100%',
    minHeight: 36,
    overflow: 'hidden',
  },
  centerPillPress: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    maxWidth: 230,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  centerPillText: {
    ...typography.subheadline,
    flexShrink: 1,
    fontWeight: '600',
  },
  generatingDot: {
    fontSize: 14,
    lineHeight: 14,
  },
  chevronFallback: {
    fontSize: 12,
    lineHeight: 14,
  },
  exitRemoteBtn: {
    alignItems: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
  },
  exitRemoteText: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 16,
  },
});
