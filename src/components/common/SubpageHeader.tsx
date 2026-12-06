import { StyleSheet, Text, View } from 'react-native';
import { ScalePressable } from '@/components/ui/AnimatedMotion';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type SubpageHeaderAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
};

export type SubpageHeaderProps = {
  title?: string;
  onBack: () => void;
  rightAction?: SubpageHeaderAction;
  backAccessibilityLabel?: string;
};

/**
 * 全站二级与抽屉子页统一吸顶返回导航栏。
 *
 * 必须渲染在 ScrollView / FlatList 外部顶部，确保页面下滑时
 * 左上角 `< 返回` 始终固定可见。
 */
export function SubpageHeader({
  title,
  onBack,
  rightAction,
  backAccessibilityLabel = '返回聊天',
}: SubpageHeaderProps) {
  const theme = useColorTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bg,
          borderBottomColor: theme.colors.separator,
        },
      ]}
      testID="subpage-header"
    >
      <View style={styles.leftSlot}>
        <ScalePressable
          accessibilityLabel={backAccessibilityLabel}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={styles.backButton}
          testID="screen-back-button"
        >
          <Text style={[styles.backText, { color: theme.colors.text }]}>
            ‹ 返回
          </Text>
        </ScalePressable>
      </View>

      <View pointerEvents="none" style={styles.titleSlot}>
        {title !== undefined ? (
          <Text
            accessibilityRole="header"
            ellipsizeMode="tail"
            numberOfLines={1}
            style={[styles.title, { color: theme.colors.text }]}
          >
            {title}
          </Text>
        ) : null}
      </View>

      <View style={styles.rightSlot}>
        {rightAction !== undefined ? (
          <ScalePressable
            accessibilityRole="button"
            accessibilityState={{ disabled: Boolean(rightAction.disabled) }}
            disabled={rightAction.disabled}
            hitSlop={8}
            onPress={rightAction.onPress}
            style={styles.rightButton}
            testID={rightAction.testID}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.rightText,
                {
                  color: rightAction.disabled
                    ? theme.colors.textTertiary
                    : theme.colors.text,
                },
              ]}
            >
              {rightAction.label}
            </Text>
          </ScalePressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    height: 48,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
  },
  leftSlot: {
    alignItems: 'flex-start',
    minWidth: 72,
    zIndex: 1,
  },
  backButton: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-start',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing.xs,
  },
  backText: {
    ...typography.body,
    fontSize: 16,
    fontWeight: '500',
  },
  titleSlot: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    left: 72,
    position: 'absolute',
    right: 72,
    top: 0,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 22,
  },
  rightSlot: {
    alignItems: 'flex-end',
    minWidth: 72,
    zIndex: 1,
  },
  rightButton: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing.xs,
  },
  rightText: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
});
