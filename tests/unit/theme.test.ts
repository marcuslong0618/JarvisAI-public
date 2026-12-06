import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import {
  darkTheme,
  lightTheme,
  radii,
  spacing,
  typography,
} from '@/constants/theme';
import { resolveTheme, useColorTheme } from '@/hooks/useColorTheme';
import { useSettingsStore } from '@/stores/settingsStore';

describe('theme', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
  });

  it('defines light and dark monochrome color schemes', () => {
    expect(lightTheme.colorScheme).toBe('light');
    expect(darkTheme.colorScheme).toBe('dark');
    expect(lightTheme.colors.bg).toBe('#FFFFFF');
    expect(darkTheme.colors.bg).toBe('#000000');
    expect(lightTheme.colors.primaryFill).toBe('#000000');
    expect(lightTheme.colors.primaryFillText).toBe('#FFFFFF');
    expect(darkTheme.colors.primaryFill).toBe('#FFFFFF');
    expect(darkTheme.colors.primaryFillText).toBe('#000000');
    expect(lightTheme.colors.bg).not.toBe(darkTheme.colors.bg);
  });

  it('uses 4-point spacing values', () => {
    for (const value of Object.values(spacing)) {
      expect(value % 4).toBe(0);
    }
  });

  it('keeps line heights at least as large as font sizes', () => {
    for (const token of Object.values(typography)) {
      expect(token.lineHeight).toBeGreaterThanOrEqual(token.fontSize);
    }
  });

  it('defines the three radius steps in ascending order', () => {
    expect(radii.small).toBeLessThan(radii.medium);
    expect(radii.medium).toBeLessThan(radii.large);
  });

  it('resolves explicit and system preferences', () => {
    expect(resolveTheme('dark', 'light').colorScheme).toBe('dark');
    expect(resolveTheme('light', 'dark').colorScheme).toBe('light');
    expect(resolveTheme('system', 'dark').colorScheme).toBe('dark');
    expect(resolveTheme('system', null).colorScheme).toBe('light');
  });

  it('switches the active theme when the settings store changes', async () => {
    const { result } = await renderHook(() => useColorTheme());

    await act(async () => {
      useSettingsStore.getState().setThemePreference('dark');
    });
    expect(result.current.colorScheme).toBe('dark');

    await act(async () => {
      useSettingsStore.getState().setThemePreference('light');
    });
    expect(result.current.colorScheme).toBe('light');

    await act(async () => {
      useSettingsStore.getState().setThemePreference('system');
    });
    expect(result.current.colorScheme).toBe('light');
  });
});
