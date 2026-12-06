export type ThemeColorScheme = 'light' | 'dark';

/** 图标徽章的语义色名，与 IconBadge 的 tone 一一对应。 */
export type IconToneName =
  | 'blue'
  | 'purple'
  | 'green'
  | 'orange'
  | 'teal'
  | 'red';

export type IconToneValue = {
  bg: string;
  fg: string;
};

export type ThemeColors = {
  bg: string;
  bgGrouped: string;
  bgElevated: string;
  bgSecondary: string;
  card: string;
  cardBorder: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  separator: string;
  accent: string;
  /** 主按钮 / 发送按钮的实心填充色，配 primaryFillText，对比度 ≥ 4.5:1。 */
  primaryFill: string;
  primaryFillText: string;
  brandStart: string;
  brandEnd: string;
  brandText: string;
  userBubble: string;
  userBubbleText: string;
  aiBubble: string;
  aiBubbleText: string;
  danger: string;
  warning: string;
  success: string;
  estimate: string;
  codeBg: string;
  overlay: string;
  controlBg: string;
  controlSelectedBg: string;
  iconTones: Record<IconToneName, IconToneValue>;
};

export const typography = {
  largeTitle: { fontSize: 34, lineHeight: 41 },
  title1: { fontSize: 28, lineHeight: 34 },
  title2: { fontSize: 22, lineHeight: 28 },
  body: { fontSize: 17, lineHeight: 22 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 11, lineHeight: 13 },
} as const;

export type Typography = typeof typography;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  page: 16,
} as const;

export type Spacing = typeof spacing;

export const radii = {
  small: 10,
  medium: 16,
  card: 18,
  large: 22,
} as const;

export type Radii = typeof radii;

/** 卡片阴影令牌：亮色使用柔和阴影，暗色用 cardBorder 代替。 */
export type CardShadow = {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  elevation: number;
};

export type Theme = {
  colorScheme: ThemeColorScheme;
  colors: ThemeColors;
  typography: Typography;
  spacing: Spacing;
  radii: Radii;
  cardShadow: CardShadow;
  touchTarget: number;
};

export const lightTheme: Theme = {
  colorScheme: 'light',
  colors: {
    bg: '#FFFFFF',
    bgGrouped: '#F5F5F5',
    bgElevated: '#FFFFFF',
    bgSecondary: '#F5F5F5',
    card: '#FFFFFF',
    cardBorder: 'rgba(0,0,0,0.08)',
    text: '#000000',
    textSecondary: '#6E6E73',
    textTertiary: '#8E8E93',
    separator: 'rgba(0,0,0,0.08)',
    accent: '#000000',
    primaryFill: '#000000',
    primaryFillText: '#FFFFFF',
    brandStart: '#1C1C1E',
    brandEnd: '#000000',
    brandText: '#FFFFFF',
    userBubble: '#F2F2F7',
    userBubbleText: '#000000',
    aiBubble: 'transparent',
    aiBubbleText: '#000000',
    danger: '#DC2626',
    warning: '#D97706',
    success: '#16A34A',
    estimate: '#8E8E93',
    codeBg: '#F5F5F5',
    overlay: 'rgba(0,0,0,0.35)',
    controlBg: '#EFEFEF',
    controlSelectedBg: '#FFFFFF',
    iconTones: {
      blue: { bg: '#F5F5F5', fg: '#000000' },
      purple: { bg: '#F5F5F5', fg: '#000000' },
      green: { bg: '#F5F5F5', fg: '#000000' },
      orange: { bg: '#F5F5F5', fg: '#000000' },
      teal: { bg: '#F5F5F5', fg: '#000000' },
      red: { bg: 'rgba(239, 68, 68, 0.12)', fg: '#DC2626' },
    },
  },
  typography,
  spacing,
  radii,
  cardShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  touchTarget: 44,
};

export const darkTheme: Theme = {
  colorScheme: 'dark',
  colors: {
    bg: '#000000',
    bgGrouped: '#000000',
    bgElevated: '#141414',
    bgSecondary: '#1C1C1E',
    card: '#141414',
    cardBorder: 'rgba(255,255,255,0.10)',
    text: '#FFFFFF',
    textSecondary: '#8E8E93',
    textTertiary: '#636366',
    separator: 'rgba(255,255,255,0.10)',
    accent: '#FFFFFF',
    primaryFill: '#FFFFFF',
    primaryFillText: '#000000',
    brandStart: '#1C1C1E',
    brandEnd: '#262626',
    brandText: '#FFFFFF',
    userBubble: '#1C1C1E',
    userBubbleText: '#FFFFFF',
    aiBubble: 'transparent',
    aiBubbleText: '#FFFFFF',
    danger: '#F87171',
    warning: '#FBBF24',
    success: '#4ADE80',
    estimate: '#8E8E93',
    codeBg: '#141414',
    overlay: 'rgba(0,0,0,0.68)',
    controlBg: '#1C1C1E',
    controlSelectedBg: '#262626',
    iconTones: {
      blue: { bg: '#1C1C1E', fg: '#FFFFFF' },
      purple: { bg: '#1C1C1E', fg: '#FFFFFF' },
      green: { bg: '#1C1C1E', fg: '#FFFFFF' },
      orange: { bg: '#1C1C1E', fg: '#FFFFFF' },
      teal: { bg: '#1C1C1E', fg: '#FFFFFF' },
      red: { bg: 'rgba(248, 113, 113, 0.18)', fg: '#F87171' },
    },
  },
  typography,
  spacing,
  radii,
  cardShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  touchTarget: 44,
};