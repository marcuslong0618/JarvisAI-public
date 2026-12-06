import type { ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  SubpageHeader,
  type SubpageHeaderAction,
} from '@/components/common/SubpageHeader';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type ScreenProps = {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: SubpageHeaderAction;
  children: ReactNode;
  scroll?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
};

export function Screen({
  title,
  subtitle,
  onBack,
  rightAction,
  children,
  scroll = true,
  contentContainerStyle,
}: ScreenProps) {
  const theme = useColorTheme();

  const content = (
    <View style={[styles.content, contentContainerStyle]}>
      {onBack === undefined && title !== undefined ? (
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: theme.colors.text }]}
        >
          {title}
        </Text>
      ) : null}
      {subtitle !== undefined ? (
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          {subtitle}
        </Text>
      ) : null}
      {children}
    </View>
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safe, { backgroundColor: theme.colors.bg }]}
    >
      {onBack !== undefined ? (
        <SubpageHeader
          onBack={onBack}
          rightAction={rightAction}
          title={title}
        />
      ) : null}
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {content}
        </ScrollView>
      ) : (
        <View style={styles.fill}>{content}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
    gap: spacing.lg,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  title: {
    ...typography.largeTitle,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
});
