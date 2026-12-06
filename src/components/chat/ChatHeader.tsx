import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { GradientCard } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * UI-POLISH-02：顶部瘦身。
 *
 * 只保留一行：返回 / 会话标题（含品牌标识与下拉指示）/ 新建 / 会话列表。
 * 模型与思考强度移入输入框上方的 ModelReasoningBar，项目胶囊单独一行。
 */

type ChatHeaderProps = {
  title: string;
  onNewConversation: () => void;
  onOpenConversations: () => void;
  onOpenConversationPicker?: () => void;
  onOpenDrawer?: () => void;
  onOpenVoiceMode?: () => void;
  onBack?: () => void;
  isGenerating?: boolean;
};

type HeaderButtonProps = {
  accessibilityLabel: string;
  onPress: () => void;
  symbol: 'chevron.left' | 'square.and.pencil' | 'list.bullet' | 'waveform';
  fallback: string;
  tintColor: string;
};

function HeaderButton({
  accessibilityLabel,
  onPress,
  symbol,
  fallback,
  tintColor,
}: HeaderButtonProps) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && styles.iconButtonPressed,
      ]}
    >
      <SymbolView
        fallback={
          <Text style={[styles.fallbackIcon, { color: tintColor }]}>
            {fallback}
          </Text>
        }
        name={symbol}
        size={21}
        tintColor={tintColor}
      />
    </Pressable>
  );
}

export function ChatHeader({
  title,
  onNewConversation,
  onOpenConversations,
  onOpenConversationPicker,
  onOpenDrawer,
  onOpenVoiceMode,
  onBack,
  isGenerating = false,
}: ChatHeaderProps) {
  const theme = useColorTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bgElevated,
          borderBottomColor: theme.colors.separator,
        },
      ]}
    >
      {onBack !== undefined ? (
        <HeaderButton
          accessibilityLabel="返回"
          fallback="‹"
          onPress={onBack}
          symbol="chevron.left"
          tintColor={theme.colors.accent}
        />
      ) : onOpenDrawer !== undefined ? (
        <Pressable
          accessibilityLabel="打开菜单抽屉"
          accessibilityRole="button"
          hitSlop={4}
          onPress={onOpenDrawer}
          style={[
            styles.drawerMenuButton,
            { backgroundColor: theme.colors.controlBg },
          ]}
          testID="chat-header-menu"
        >
          <Text style={[styles.drawerMenuText, { color: theme.colors.text }]}>=</Text>
        </Pressable>
      ) : null}

      <Pressable
        accessibilityLabel="切换会话"
        accessibilityRole="button"
        disabled={onOpenConversationPicker === undefined}
        onPress={onOpenConversationPicker}
        style={({ pressed }) => [
          styles.titleBlock,
          pressed && styles.iconButtonPressed,
        ]}
      >
        <GradientCard
          padding={4}
          style={styles.logoBadge}
          testID="chat-header-logo"
        >
          <SymbolView
            fallback={
              <Text style={[styles.logoFallback, { color: theme.colors.brandText }]}>
                ✦
              </Text>
            }
            name="sparkles"
            size={14}
            tintColor={theme.colors.brandText}
          />
        </GradientCard>
        <Text
          ellipsizeMode="tail"
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          style={[styles.title, { color: theme.colors.text }]}
        >
          {title}
        </Text>
        {isGenerating ? (
          <Text
            maxFontSizeMultiplier={1.2}
            style={[styles.generating, { color: theme.colors.accent }]}
          >
            生成中
          </Text>
        ) : null}
        {onOpenConversationPicker !== undefined ? (
          <SymbolView
            fallback={
              <Text style={[styles.chevronFallback, { color: theme.colors.textTertiary }]}>
                ⌄
              </Text>
            }
            name="chevron.down"
            size={12}
            tintColor={theme.colors.textTertiary}
          />
        ) : null}
      </Pressable>

      {onOpenVoiceMode !== undefined ? (
        <HeaderButton
          accessibilityLabel="打开连续语音模式"
          fallback="🎙"
          onPress={onOpenVoiceMode}
          symbol="waveform"
          tintColor={theme.colors.accent}
        />
      ) : null}

      <HeaderButton
        accessibilityLabel="新建会话"
        fallback="＋"
        onPress={onNewConversation}
        symbol="square.and.pencil"
        tintColor={theme.colors.accent}
      />
      {onOpenDrawer === undefined ? (
        <HeaderButton
          accessibilityLabel="打开会话列表"
          fallback="☰"
          onPress={onOpenConversations}
          symbol="list.bullet"
          tintColor={theme.colors.accent}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  logoBadge: {
    alignItems: 'center',
    borderRadius: 11,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  logoFallback: {
    fontSize: 12,
    lineHeight: 14,
  },
  titleBlock: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'flex-start',
    minWidth: 0,
    paddingVertical: spacing.xs,
  },
  title: {
    ...typography.body,
    flexShrink: 1,
    fontWeight: '700',
  },
  generating: {
    ...typography.caption,
    fontWeight: '600',
  },
  iconButton: {
    alignItems: 'center',
    borderRadius: 22,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  iconButtonPressed: {
    opacity: 0.55,
  },
  drawerMenuButton: {
    alignItems: 'center',
    borderRadius: 17,
    height: 34,
    justifyContent: 'center',
    width: 34,
  },
  drawerMenuText: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
  },
  fallbackIcon: {
    ...typography.title2,
    lineHeight: 26,
  },
  chevronFallback: {
    ...typography.footnote,
    fontWeight: '700',
    lineHeight: 16,
  },
});
