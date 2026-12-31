/**
 * 设置页的「接受服务端连接」—— 整个 Phase 3 的唯一入口。
 *
 * 一个开关替代了原来三个并列入口（JME 地址、电脑工作台地址、扫码配对）。
 * 原因不是「更简洁」，而是那三个入口把配置的**后果**藏起来了：手抄一个地址和
 * 令牌，看起来只是填两个框，实际上是把整台电脑的记忆库与 Agent 执行权交给了
 * 这台手机。开关只有两态，用户必须自己做一个决定。
 *
 * 这里显示的一切都来自真实状态：
 * - 没配对 → 只显示开关与「打开后会做什么」；
 * - 开关打开 → 显示扫描/等推送的实时阶段，以及找到几台电脑端；
 * - 已配对 → 显示电脑名与地址，并给「断开连接」。
 *
 * 配对弹窗不在这里，挂在根布局上（`PairingConfirmModal`）：电脑端发起配对时，
 * 用户很可能正在别的页面。
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Button, GroupedSection, Row } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { LinkPhase } from '@/services/pairing/discoveryRuntime';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';

const PHASE_LABELS: Record<LinkPhase, string> = {
  off: '未开启',
  scanning: '正在搜索局域网…',
  announcing: '已找到电脑端，正在报到…',
  waiting: '等待电脑端发起配对…',
  pairing: '电脑端请求配对，请核对屏幕上的数字',
  connecting: '正在建立连接…',
  connected: '已连接',
  error: '未找到电脑端',
};

export function DesktopLinkSection() {
  const theme = useColorTheme();
  const enabled = useDesktopLinkStore((state) => state.enabled);
  const paired = useDesktopLinkStore((state) => state.paired);
  const phase = useDesktopLinkStore((state) => state.phase);
  const link = useDesktopLinkStore((state) => state.link);
  const deviceName = useDesktopLinkStore((state) => state.deviceName);
  const baseUrl = useDesktopLinkStore((state) => state.baseUrl);
  const hydrate = useDesktopLinkStore((state) => state.hydrate);
  const setEnabled = useDesktopLinkStore((state) => state.setEnabled);
  const unlink = useDesktopLinkStore((state) => state.unlink);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const toggle = useCallback(
    async (next: boolean) => {
      setBusy(true);
      try {
        await setEnabled(next);
      } finally {
        setBusy(false);
      }
    },
    [setEnabled],
  );

  const confirmUnlink = useCallback(() => {
    Alert.alert(
      '断开与这台电脑的连接？',
      '断开后，本机将不再读写电脑端的记忆、项目与成本数据。已同步到本机的记忆不会被删除。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '断开',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void unlink().finally(() => setBusy(false));
          },
        },
      ],
    );
  }, [unlink]);

  const statusText = link.challenge !== null ? PHASE_LABELS.pairing : PHASE_LABELS[link.phase];
  const candidates = link.candidates.length;

  return (
    <GroupedSection
      footer={
        paired
          ? '已配对的手机只能读写记忆、项目与成本；改设置、注册工作区、导入数据库仍需在电脑端完成。'
          : '打开后手机会在同一 Wi-Fi 内搜索电脑端。找到之后，电脑端会推来一串 6 位数字，请与电脑屏幕上的数字核对一致再允许。'
      }
      title="设备互联"
    >
      <View style={styles.toggleRow}>
        <View style={styles.toggleText}>
          <Text style={[styles.toggleTitle, { color: theme.colors.text }]}>
            允许电脑端连接本机
          </Text>
          <Text style={[styles.toggleHint, { color: theme.colors.textSecondary }]}>
            {enabled ? statusText : '关闭时不广播、不接收任何请求'}
          </Text>
        </View>
        {busy ? (
          <ActivityIndicator color={theme.colors.text} />
        ) : (
          <Switch
            accessibilityLabel="允许电脑端连接本机"
            disabled={busy}
            ios_backgroundColor={theme.colors.bgSecondary}
            onValueChange={(next) => void toggle(next)}
            testID="desktop-link-switch"
            thumbColor={theme.colors.bg}
            trackColor={{ false: theme.colors.bgSecondary, true: theme.colors.text }}
            value={enabled}
          />
        )}
      </View>

      {enabled && link.phase === 'error' && link.message !== null ? (
        <Row title="未找到电脑端" value="" subtitle={link.message} />
      ) : null}

      {enabled && candidates > 1 ? (
        <Row
          subtitle="手机默认连接第一台；如需换一台，请关掉其它电脑端后重试。"
          title="同时发现多台电脑端"
          value={`${candidates} 台`}
        />
      ) : null}

      {paired ? (
        <>
          <Row
            subtitle={baseUrl ?? undefined}
            title="已连接的电脑"
            value={deviceName ?? '电脑端'}
          />
          <Row
            title="连接状态"
            value={
              phase === 'online'
                ? enabled
                  ? '已连接'
                  : '已配对（开关关闭）'
                : phase === 'connecting'
                  ? '连接中…'
                  : '离线'
            }
          />
          <View style={styles.actionRow}>
            <Button
              disabled={busy}
              onPress={confirmUnlink}
              testID="desktop-link-unlink"
              title="断开连接"
              variant="secondary"
            />
          </View>
        </>
      ) : null}
    </GroupedSection>
  );
}

const styles = StyleSheet.create({
  actionRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  toggleHint: {
    ...typography.footnote,
  },
  toggleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  toggleText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  toggleTitle: {
    ...typography.body,
  },
});
