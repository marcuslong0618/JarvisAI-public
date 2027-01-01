import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  buildCallbackUrlFromParams,
  handleMobileOAuthCallbackUrl,
} from '@/services/auth/mobileOAuth';

/**
 * 3.2 Phase 3B：Expo Router 移动端 OAuth Deep Link 回调占位页。
 *
 * 当系统浏览器 302 跳回 `jarvisai://auth/oauth-callback?...` 时直接命中本路由，
 * 避免出现 Unmatched Route 闪屏；换票/绑定处理完成后安全返回账户页。
 */
export default function OAuthCallbackScreen() {
  const theme = useColorTheme();
  const params = useLocalSearchParams<{
    oauth_ticket?: string | string[];
    oauth_linked?: string | string[];
    oauth_error?: string | string[];
  }>();
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) {
      return;
    }
    handledRef.current = true;
    const callbackUrl = buildCallbackUrlFromParams(params);
    let active = true;

    void handleMobileOAuthCallbackUrl(callbackUrl).finally(() => {
      if (!active) {
        return;
      }
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/account');
      }
    });

    return () => {
      active = false;
    };
  }, [params]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.bg }]}>
      <ActivityIndicator color={theme.colors.text} size="small" />
      <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
        正在完成第三方授权…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  label: {
    ...typography.footnote,
    fontWeight: '500',
  },
});
