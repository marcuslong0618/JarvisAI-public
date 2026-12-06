import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Screen } from '@/components/ui';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('SubpageHeader & Screen sticky header', () => {
  it('renders sticky SubpageHeader outside ScrollView when onBack is provided', async () => {
    const onBack = jest.fn();
    const onRefresh = jest.fn();

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <Screen
          onBack={onBack}
          rightAction={{ label: '刷新', onPress: onRefresh, testID: 'hdr-right' }}
          title="成本"
        >
          <Text>页面正文</Text>
        </Screen>
      </SafeAreaProvider>,
    );

    expect(screen.getByTestId('subpage-header')).toBeTruthy();
    expect(screen.getByText('成本')).toBeTruthy();
    expect(screen.getByText('页面正文')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('screen-back-button'));
    expect(onBack).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('hdr-right'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
