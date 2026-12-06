/**
 * V2-UNIFIED 模块 C（手机端）：全局配对确认弹窗。
 *
 * 挂在根布局上，所以无论用户当前在哪个页面，电脑端发起配对时都能弹出来。这是
 * 整条链路上**唯一**需要人参与的一步，也因此是唯一的安全环节。
 *
 * 为什么不能自动确认：推下来的 6 位码本身不证明任何事 —— 电脑端先把它发给手机，
 * 手机再原样发回去，这中间没有任何攻击者无法复制的秘密。真正起作用的，是操作者
 * 抬头看一眼电脑屏幕上是不是同一串数字。所以这个弹窗把码放得很大、把电脑名与
 * 地址并排显示，并在文字里明确要求人工比对；它不会替用户按「允许」。
 *
 * 拒绝也是一个真实答案：`answer('reject', ...)` 也会发到电脑端，让那边的界面
 * 立刻从「等待确认」翻成「被拒绝」，而不是干等 120 秒超时。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColorTheme } from '@/hooks/useColorTheme';
import { radii, spacing, typography } from '@/constants/theme';
import {
  getDiscoveryRuntime,
  type LinkStatus,
  type PendingChallenge,
} from '@/services/pairing/discoveryRuntime';

export function PairingConfirmModal() {
  const theme = useColorTheme();
  const [status, setStatus] = useState<LinkStatus>(() => getDiscoveryRuntime().getStatus());
  const [busy, setBusy] = useState<null | 'approve' | 'reject'>(null);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(0);
  const challengeRef = useRef<PendingChallenge | null>(null);

  useEffect(() => {
    const runtime = getDiscoveryRuntime();
    setStatus(runtime.getStatus());
    return runtime.subscribe((next) => setStatus({ ...next }));
  }, []);

  const challenge = status.challenge;
  challengeRef.current = challenge;

  // 倒计时以服务端给的 expires_in 为准：两端各算各的，迟早会差出几秒，而这段时间
  // 恰好是「手机上还显示有效、电脑端已经拒收」的窗口。
  useEffect(() => {
    if (challenge === null) {
      setRemaining(0);
      return;
    }
    setRemaining(challenge.expiresIn);
    const timer = setInterval(() => {
      setRemaining((value) => (value > 0 ? value - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  const answer = useCallback(async (decision: 'approve' | 'reject', code: string) => {
    setBusy(decision);
    setError(null);
    try {
      const result = await getDiscoveryRuntime().answer(decision, code);
      if (result.approved) {
        // The runtime already flipped to `connected`; refreshing the remote services is
        // the caller's job (see `useDesktopLink`), because this modal does not know which
        // screens need to reload.
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '配对失败，请重试。');
    } finally {
      setBusy(null);
    }
  }, []);

  const visible = challenge !== null;

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (busy === null) getDiscoveryRuntime().dismissChallenge();
      }}
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.colors.bgElevated, borderColor: theme.colors.cardBorder },
          ]}
          testID="pairing-confirm-modal"
        >
          <Text style={[styles.title, { color: theme.colors.text }]}>电脑请求与本机配对</Text>
          <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
            {challenge?.deviceName ? `「${challenge.deviceName}」` : '附近的电脑端'}
            正在请求连接。请核对下面这串数字与电脑屏幕上显示的是否完全一致。
          </Text>

          <View style={styles.codeWrap}>
            <Text accessibilityLabel={`核对码 ${challenge?.code ?? ''}`} maxFontSizeMultiplier={1.2} style={[styles.code, { color: theme.colors.text }]}>
              {challenge?.code ?? ''}
            </Text>
            <Text style={[styles.countdown, { color: theme.colors.textTertiary }]}>
              {remaining > 0 ? `${remaining} 秒后失效` : '已失效'}
            </Text>
          </View>

          <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
            数字不一致时请点「拒绝」——那说明有第三台设备在冒充电脑端。
            {challenge?.baseUrl ? `\n来源：${challenge.baseUrl}` : ''}
          </Text>

          {error !== null ? (
            <Text style={[styles.error, { color: theme.colors.danger }]}>{error}</Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() => {
                if (challenge !== null) void answer('reject', challenge.code);
              }}
              style={({ pressed }) => [
                styles.button,
                styles.reject,
                { borderColor: theme.colors.separator },
                pressed && styles.pressed,
              ]}
              testID="pairing-confirm-reject"
            >
              {busy === 'reject' ? (
                <ActivityIndicator color={theme.colors.textSecondary} />
              ) : (
                <Text style={{ color: theme.colors.text }}>拒绝</Text>
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() => {
                if (challenge !== null) void answer('approve', challenge.code);
              }}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: theme.colors.primaryFill },
                pressed && styles.pressed,
              ]}
              testID="pairing-confirm-approve"
            >
              {busy === 'approve' ? (
                <ActivityIndicator color={theme.colors.primaryFillText} />
              ) : (
                <Text style={{ color: theme.colors.primaryFillText, fontWeight: '600' }}>数字一致，允许</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  body: {
    ...typography.subheadline,
    marginTop: spacing.xs,
  },
  button: {
    alignItems: 'center',
    borderRadius: radii.small,
    flex: 1,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: spacing.md,
  },
  card: {
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 420,
    padding: spacing.lg,
    width: '100%',
  },
  code: {
    fontFamily: 'Courier',
    fontSize: 44,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: 6,
  },
  codeWrap: {
    alignItems: 'center',
    gap: spacing.xs,
    marginVertical: spacing.md,
  },
  countdown: {
    ...typography.footnote,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  hint: {
    ...typography.footnote,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.75,
  },
  reject: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
});
