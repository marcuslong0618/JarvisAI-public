import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type ProgressTone = 'accent' | 'warning' | 'danger' | 'success' | 'brand';

type ProgressBarProps = {
  value: number;
  tone?: ProgressTone;
  label?: string;
  testID?: string;
};

export function ProgressBar({
  value,
  tone = 'accent',
  label,
  testID,
}: ProgressBarProps) {
  const theme = useColorTheme();
  const clamped = Math.min(1, Math.max(0, value));
  const fillColor =
    tone === 'brand' || tone === 'accent'
      ? theme.colors.primaryFill
      : theme.colors[tone];

  return (
    <View style={styles.container}>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: 100,
          now: Math.round(clamped * 100),
        }}
        style={[styles.track, { backgroundColor: theme.colors.controlBg }]}
        testID={testID}
      >
        <View
          style={[
            styles.fill,
            {
              backgroundColor: fillColor,
              width: `${clamped * 100}%`,
            },
          ]}
        />
      </View>
      {label !== undefined ? (
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  track: {
    borderRadius: 2,
    height: 4,
    overflow: 'hidden',
  },
  fill: {
    borderRadius: 2,
    height: 4,
  },
  label: {
    ...typography.footnote,
  },
});
