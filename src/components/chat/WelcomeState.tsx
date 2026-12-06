import { StyleSheet, Text, View } from 'react-native';
import { WELCOME_SUGGESTIONS } from '@/constants/welcome';
import { FadeSlideIn, ScalePressable } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type WelcomeStateProps = {
  onSuggestion: (suggestion: string) => void;
  jmrPending?: number | null;
  budgetRatio?: number | null;
  budgetLabel?: string | null;
  projectName?: string | null;
};

/**
 * 极简空态首页：大片纯色留白，输入框正上方展示 3 条单色线框快捷建议。
 */
export function WelcomeState({ onSuggestion }: WelcomeStateProps) {
  const theme = useColorTheme();

  return (
    <View style={styles.container} testID="welcome-minimal-state">
      <View style={styles.spacer} />
      <FadeSlideIn duration={220} offset={10} style={styles.heroBlock}>
        <Text style={[styles.brandMark, { color: theme.colors.text }]}>
          JarvisAI
        </Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          本地优先个人 AI 中枢
        </Text>
      </FadeSlideIn>

      <View style={styles.suggestions}>
        {WELCOME_SUGGESTIONS.map((suggestion, index) => (
          <FadeSlideIn
            delay={index * 45}
            duration={220}
            key={suggestion}
            offset={10}
          >
            <ScalePressable
              accessibilityRole="button"
              onPress={() => onSuggestion(suggestion)}
              style={[
                styles.suggestion,
                {
                  backgroundColor: theme.colors.bg,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[styles.suggestionText, { color: theme.colors.text }]}
              >
                {suggestion}
              </Text>
              <Text
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[
                  styles.suggestionChevron,
                  { color: theme.colors.textTertiary },
                ]}
              >
                ↗
              </Text>
            </ScalePressable>
          </FadeSlideIn>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.xl,
  },
  spacer: {
    flex: 1,
  },
  heroBlock: {
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xxxl,
  },
  brandMark: {
    ...typography.title1,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  subtitle: {
    ...typography.footnote,
  },
  suggestions: {
    gap: spacing.sm,
  },
  suggestion: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  suggestionText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 22,
  },
  suggestionChevron: {
    ...typography.subheadline,
    marginLeft: spacing.sm,
  },
});
