import type { ComponentType } from 'react';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { FadeSlideIn, ScalePressable } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  buildJarvisUiDocument,
  clampSandboxHeight,
  DEFAULT_SANDBOX_HEIGHT,
  SANDBOX_MEASURE_HEIGHT_JS,
} from './htmlSanitizer';

export type JarvisUiSandboxCardProps = {
  html: string;
  testID?: string;
};

/**
 * 流式未闭合占位：极简黑白骨架卡片，绝不露出半截 HTML 源码。
 */
export function JarvisUiPendingPlaceholder() {
  const theme = useColorTheme();
  return (
    <View
      style={[
        styles.pendingCard,
        {
          backgroundColor: theme.colors.bgSecondary,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      testID="jarvis-ui-pending"
    >
      <ActivityIndicator color={theme.colors.textSecondary} size="small" />
      <Text style={[styles.pendingText, { color: theme.colors.textSecondary }]}>
        正在生成视觉卡片…
      </Text>
    </View>
  );
}

/**
 * 拦截一切非 about:blank 导航请求，防止沙盒内发生外跳。
 */
export function shouldAllowSandboxRequest(url: string): boolean {
  const normalized = url.trim().toLowerCase();
  return normalized === 'about:blank' || normalized.startsWith('about:blank#');
}

function resolveWebView(): ComponentType<WebViewProps> | null {
  try {
    // 懒加载避免未 mock react-native-webview 的纯 Node/Jest 测试在模块顶层触发 TurboModuleRegistry 报错
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview') as {
      WebView?: ComponentType<WebViewProps>;
      default?: ComponentType<WebViewProps>;
    };
    return mod.WebView ?? mod.default ?? null;
  } catch {
    return null;
  }
}

/**
 * 全场景自由视觉卡片安全沙盒（HTML/CSS/内联 SVG）：
 * - 严格 CSP + 纯黑/纯白自适应 CSS 变量；
 * - 禁用内部滚动，按实际内容高度自动撑开（60..1200px）；
 * - 右上角提供极简「全屏」查看按钮，支持可滚动缩放查看复杂架构图/信息图。
 */
export function JarvisUiSandboxCard({
  html,
  testID = 'jarvis-ui-sandbox-card',
}: JarvisUiSandboxCardProps) {
  const theme = useColorTheme();
  const [height, setHeight] = useState(DEFAULT_SANDBOX_HEIGHT);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const WebViewComponent = useMemo(() => resolveWebView(), []);

  const documentHtml = useMemo(
    () => buildJarvisUiDocument(html, theme.colorScheme),
    [html, theme.colorScheme],
  );

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as {
        type?: unknown;
        height?: unknown;
      };
      if (
        payload.type === 'jarvis-ui-height' &&
        typeof payload.height === 'number'
      ) {
        setHeight(clampSandboxHeight(payload.height));
      }
    } catch {
      // 忽略非预期消息
    }
  };

  return (
    <FadeSlideIn duration={200} offset={8} style={styles.wrapper}>
      <View
        style={[
          styles.card,
          {
            borderColor: theme.colors.cardBorder,
          },
        ]}
        testID={testID}
      >
        <View style={styles.toolbar}>
          <ScalePressable
            accessibilityLabel="全屏查看视觉卡片"
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => setFullscreenOpen(true)}
            style={[
              styles.fullscreenBtn,
              {
                backgroundColor: theme.colors.controlBg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
            testID="jarvis-ui-fullscreen-btn"
          >
            <Text
              style={[styles.fullscreenBtnText, { color: theme.colors.textSecondary }]}
            >
              全屏查看
            </Text>
          </ScalePressable>
        </View>

        {WebViewComponent !== null ? (
          <WebViewComponent
            bounces={false}
            injectedJavaScript={SANDBOX_MEASURE_HEIGHT_JS}
            javaScriptEnabled
            onMessage={handleMessage}
            onShouldStartLoadWithRequest={(req) => shouldAllowSandboxRequest(req.url)}
            originWhitelist={['about:blank']}
            scrollEnabled={false}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            source={{ html: documentHtml }}
            style={[styles.webview, { height }]}
            testID="jarvis-ui-webview"
          />
        ) : (
          <Text style={[styles.pendingText, { color: theme.colors.textSecondary }]}>
            当前环境不支持 WebView 沙盒预览
          </Text>
        )}
      </View>

      <Modal
        animationType="fade"
        onRequestClose={() => setFullscreenOpen(false)}
        visible={fullscreenOpen}
      >
        <SafeAreaView
          edges={['top', 'bottom', 'left', 'right']}
          style={[styles.modalSafe, { backgroundColor: theme.colors.bg }]}
          testID="jarvis-ui-fullscreen-modal"
        >
          <View
            style={[
              styles.modalHeader,
              { borderBottomColor: theme.colors.separator },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              视觉卡片
            </Text>
            <ScalePressable
              accessibilityLabel="关闭全屏视觉卡片"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setFullscreenOpen(false)}
              style={styles.modalCloseBtn}
              testID="jarvis-ui-fullscreen-close"
            >
              <Text style={[styles.modalCloseText, { color: theme.colors.text }]}>
                关闭
              </Text>
            </ScalePressable>
          </View>
          {WebViewComponent !== null ? (
            <WebViewComponent
              bounces
              javaScriptEnabled={false}
              onShouldStartLoadWithRequest={(req) =>
                shouldAllowSandboxRequest(req.url)
              }
              originWhitelist={['about:blank']}
              scalesPageToFit
              scrollEnabled
              source={{ html: documentHtml }}
              style={styles.modalWebview}
              testID="jarvis-ui-fullscreen-webview"
            />
          ) : null}
        </SafeAreaView>
      </Modal>
    </FadeSlideIn>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: spacing.xs,
    width: '100%',
  },
  card: {
    backgroundColor: 'transparent',
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
    paddingTop: spacing.xs,
    width: '100%',
  },
  toolbar: {
    alignItems: 'flex-end',
    marginBottom: 2,
  },
  fullscreenBtn: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  fullscreenBtnText: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
  webview: {
    backgroundColor: 'transparent',
    width: '100%',
  },
  pendingCard: {
    alignItems: 'center',
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    marginVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  pendingText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  modalSafe: {
    flex: 1,
  },
  modalHeader: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    height: 48,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.page,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 22,
  },
  modalCloseBtn: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    minHeight: 40,
    minWidth: 48,
  },
  modalCloseText: {
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 22,
  },
  modalWebview: {
    backgroundColor: 'transparent',
    flex: 1,
    padding: spacing.md,
  },
});
