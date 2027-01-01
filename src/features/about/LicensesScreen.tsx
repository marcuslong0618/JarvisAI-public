import { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Screen } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  MISSING_LICENSE_PACKAGES,
  THIRD_PARTY_LICENSES,
  type ThirdPartyLicense,
} from '@/constants/thirdPartyLicenses';

/**
 * 第三方开源许可清单。
 *
 * 数据由构建脚本从本机 node_modules 中读取：组件名、真实版本、包自身声明的
 * 许可证和随包附带的许可证全文。没有许可证文件的包会如实标注。
 */
const BUILTIN_RUNTIME_LICENSES: readonly ThirdPartyLicense[] = [
  {
    name: 'PRoot (内置 Mini-Linux 沙盒)',
    version: 'Termux arm64-v8a',
    license: 'GPL-2.0',
    homepage: 'https://github.com/termux/proot',
    licenseText:
      'JarvisAI Android 单 APK 内置了未通过 JNI/System.loadLibrary() 链接的独立可执行组件 PRoot（GNU General Public License v2.0），仅解压至 nativeLibraryDir 后通过 ProcessBuilder 以独立子进程拉起并经由命令行参数及 stdin/stdout 通信。JarvisAI 主程序代码保持 Apache-2.0 协议。\n\n' +
      '上游源码与相关组件：\n' +
      '- PRoot (GPL-2.0): https://github.com/termux/proot （上游 https://github.com/proot-me/proot）\n' +
      '- libtalloc (LGPL-3.0-or-later): https://talloc.samba.org/\n' +
      '- libandroid-shmem (Apache-2.0): https://github.com/termux/libandroid-shmem\n' +
      '- Alpine Linux 3.21 minirootfs: https://alpinelinux.org/',
  },
  {
    name: 'Python 3.12 (iOS 原生沙盒)',
    version: '3.12-b15 (BeeWare)',
    license: 'PSF-2.0',
    homepage: 'https://github.com/beeware/Python-Apple-support',
    licenseText:
      'JarvisAI iOS 原生沙盒嵌入 BeeWare Python-Apple-support 提供的官方 Python 3.12 XCFramework 与精简标准库（Python Software Foundation License Version 2）。所有脚本均在独立串行后台队列执行并拦截 SystemExit 异常。\n\n' +
      '上游仓库：https://github.com/beeware/Python-Apple-support',
  },
  {
    name: 'libgit2 (iOS 原生沙盒)',
    version: '1.9.7',
    license: 'GPL-2.0-with-linking-exception',
    homepage: 'https://github.com/libgit2/libgit2',
    licenseText:
      'JarvisAI iOS 原生沙盒静态链接 Clibgit2.xcframework（shervinazadi/Clibgit2 构建自 libgit2 1.9.7，采用 GPLv2 with linking exception 协议），提供沙盒目录内隔离的 git init/status/add/commit/log/diff/branch 能力。\n\n' +
      '上游仓库：https://github.com/libgit2/libgit2',
  },
  {
    name: 'ios_system (iOS 原生沙盒)',
    version: '3.0.6',
    license: 'BSD-3-Clause',
    homepage: 'https://github.com/holzschu/ios_system',
    licenseText:
      'JarvisAI iOS 原生沙盒接入 holzschu/ios_system v3.0.6（BSD 3-Clause License），提供扩展 Unix 命令行能力。\n\n' +
      '上游仓库：https://github.com/holzschu/ios_system',
  },
];

export function LicensesScreen() {
  const theme = useColorTheme();
  const [selected, setSelected] = useState<ThirdPartyLicense | null>(null);
  const packages = useMemo(
    () =>
      [...BUILTIN_RUNTIME_LICENSES, ...THIRD_PARTY_LICENSES].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    [],
  );

  return (
    <Screen scroll subtitle="本机实际安装的直接依赖及其许可证。">
      {packages.map((item) => (
        <Card
          accessibilityLabel={`查看 ${item.name} 的许可证`}
          key={`${item.name}@${item.version}`}
          onPress={() => setSelected(item)}
          style={styles.card}
        >
          <View style={styles.row}>
            <View style={styles.titleBlock}>
              <Text
                numberOfLines={1}
                style={[styles.name, { color: theme.colors.text }]}
              >
                {item.name}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.version, { color: theme.colors.textSecondary }]}
              >
                {item.version.length > 0 ? item.version : '版本未提供'}
              </Text>
            </View>
            <View
              style={[styles.badge, { backgroundColor: theme.colors.controlBg }]}
            >
              <Text style={[styles.badgeText, { color: theme.colors.accent }]}>
                {item.license}
              </Text>
            </View>
          </View>
        </Card>
      ))}

      {MISSING_LICENSE_PACKAGES.length > 0 ? (
        <Card>
          <Text style={[styles.note, { color: theme.colors.warning }]}>
            以下依赖未在 node_modules 中解析到，未列入清单：
            {MISSING_LICENSE_PACKAGES.join('、')}
          </Text>
        </Card>
      ) : null}

      <Text style={[styles.footer, { color: theme.colors.textTertiary }]}>
        共 {packages.length} 个直接依赖。许可证文本来自各依赖包随附文件；
        未随包提供文本的组件会显示说明，不编造条款。
      </Text>

      <Modal
        animationType="slide"
        onRequestClose={() => setSelected(null)}
        presentationStyle="pageSheet"
        visible={selected !== null}
      >
        <SafeAreaView
          style={[styles.modalRoot, { backgroundColor: theme.colors.bgGrouped }]}
        >
          <View style={styles.modalHeader}>
            <Button
              onPress={() => setSelected(null)}
              style={styles.close}
              title="关闭"
              variant="secondary"
            />
            <Text
              numberOfLines={1}
              style={[styles.modalTitle, { color: theme.colors.text }]}
            >
              {selected?.name ?? ''}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          {selected !== null ? (
            <ScrollView
              contentContainerStyle={styles.modalContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.meta, { color: theme.colors.textSecondary }]}>
                版本 {selected.version.length > 0 ? selected.version : '未提供'} ·
                许可证 {selected.license}
              </Text>
              {selected.homepage.length > 0 ? (
                <Text
                  selectable
                  style={[styles.meta, { color: theme.colors.accent }]}
                >
                  {selected.homepage}
                </Text>
              ) : null}
              <View
                style={[styles.codeBox, { backgroundColor: theme.colors.codeBg }]}
              >
                <Text
                  selectable
                  style={[styles.licenseText, { color: theme.colors.text }]}
                >
                  {selected.licenseText.length > 0
                    ? selected.licenseText
                    : `该依赖包（${selected.name}@${selected.version}）未随包提供许可证全文。其 package.json 声明的许可证为 ${selected.license}。请以依赖发布方仓库中的许可证为准。`}
                </Text>
              </View>
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  name: {
    ...typography.body,
    fontWeight: '600',
  },
  version: {
    ...typography.footnote,
  },
  badge: {
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  badgeText: {
    ...typography.caption,
    fontWeight: '700',
  },
  note: {
    ...typography.footnote,
  },
  footer: {
    ...typography.footnote,
    marginHorizontal: spacing.lg,
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  modalTitle: {
    ...typography.title2,
    flex: 1,
    fontWeight: '600',
    textAlign: 'center',
  },
  close: {
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
  headerSpacer: {
    width: 64,
  },
  modalContent: {
    gap: spacing.md,
    padding: spacing.page,
    paddingBottom: spacing.xxxl,
  },
  meta: {
    ...typography.footnote,
  },
  codeBox: {
    borderRadius: radii.small,
    padding: spacing.md,
  },
  licenseText: {
    ...typography.footnote,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: undefined,
    }),
  },
});
