import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Button, GroupedSection, Row, Screen } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useSandboxStore } from '@/stores/sandboxStore';

function formatRuntimeValue(
  runtime: { available: boolean; version: string | null } | undefined,
): string {
  if (!runtime || !runtime.available) {
    return '未就绪（需插件）';
  }
  return runtime.version ? `v${runtime.version}` : '已就绪';
}

function formatArchLabel(abi: string, isEmulatorAbi: boolean): string {
  if (abi === 'x86_64' || isEmulatorAbi) {
    return `${abi}（模拟器）`;
  }
  if (abi === 'arm64-v8a') {
    return `${abi}（真机）`;
  }
  return abi;
}

export function LinuxSandboxScreen() {
  const theme = useColorTheme();
  const status = useSandboxStore((s) => s.status);
  const currentRelPath = useSandboxStore((s) => s.currentRelPath);
  const files = useSandboxStore((s) => s.files);
  const selectedFilePath = useSandboxStore((s) => s.selectedFilePath);
  const selectedFileContent = useSandboxStore((s) => s.selectedFileContent);
  const loading = useSandboxStore((s) => s.loading);
  const error = useSandboxStore((s) => s.error);
  const refreshStatus = useSandboxStore((s) => s.refreshStatus);
  const loadFiles = useSandboxStore((s) => s.loadFiles);
  const openFile = useSandboxStore((s) => s.openFile);
  const saveFile = useSandboxStore((s) => s.saveFile);
  const startForegroundTask = useSandboxStore((s) => s.startForegroundTask);
  const stopForegroundTask = useSandboxStore((s) => s.stopForegroundTask);
  const clearSelectedFile = useSandboxStore((s) => s.clearSelectedFile);

  const [installGuideVisible, setInstallGuideVisible] = useState(false);
  const [newFileModalVisible, setNewFileModalVisible] = useState(false);
  const [newFileName, setNewFileName] = useState('hello.py');
  const [newFileContent, setNewFileContent] = useState('print("Hello from JarvisAI /workspace")\n');

  useEffect(() => {
    void refreshStatus().then(() => loadFiles(''));
  }, [loadFiles, refreshStatus]);

  const handleRefresh = () => {
    void refreshStatus().then(() => loadFiles(currentRelPath));
  };

  const handleGoParent = () => {
    if (!currentRelPath) return;
    const parts = currentRelPath.split('/').filter(Boolean);
    parts.pop();
    void loadFiles(parts.join('/'));
  };

  const handleCreateSampleFile = async () => {
    const trimmed = newFileName.trim();
    if (!trimmed) {
      Alert.alert('文件名不能为空', '请输入相对文件名，例如 hello.py');
      return;
    }
    const targetPath = currentRelPath ? `${currentRelPath}/${trimmed}` : trimmed;
    try {
      await saveFile(targetPath, newFileContent);
      setNewFileModalVisible(false);
    } catch (err) {
      Alert.alert('写入失败', err instanceof Error ? err.message : '未知错误');
    }
  };

  const runtimes = status?.envConfig?.runtimes;
  const isAndroidSupported = status ? status.supported && status.platform === 'android' : false;
  const nonAndroidPlatformLabel =
    status?.platform === 'ios'
      ? 'iOS（仅 Android 支持本地沙盒）'
      : `${status?.platform ?? '未知'}（仅 Android 支持本地沙盒）`;

  return (
    <Screen onBack={() => router.back()} scroll title="Linux 沙盒">
      <GroupedSection title="设备与架构">
        <Row
          icon={{ name: 'cpu', tone: 'blue' }}
          title={status && !isAndroidSupported ? '当前平台' : '设备主 ABI'}
          value={
            status
              ? isAndroidSupported
                ? formatArchLabel(status.primaryAbi, status.isEmulatorAbi)
                : nonAndroidPlatformLabel
              : '检测中…'
          }
        />
        <Row
          icon={{ name: 'terminal', tone: 'purple' }}
          title="沙盒引擎状态"
          value={
            status
              ? isAndroidSupported
                ? status.pluginInstalled
                  ? `已就绪${status.pluginVersion ? ` · v${status.pluginVersion}` : ''}`
                  : '仅工作区就绪（插件未安装）'
                : '仅 Android 支持'
              : '检测中…'
          }
        />
        <Row
          icon={{ name: 'bolt.fill', tone: 'green' }}
          onPress={
            isAndroidSupported
              ? () => {
                  if (status?.foregroundServiceRunning) {
                    void stopForegroundTask();
                  } else {
                    void startForegroundTask('JarvisAI 随身编程沙盒运行中');
                  }
                }
              : undefined
          }
          title="后台常驻执行服务"
          value={
            status
              ? isAndroidSupported
                ? status.foregroundServiceRunning
                  ? '运行中（点击停止）'
                  : '未启动（点击测试）'
                : '仅 Android 支持'
              : '检测中…'
          }
        />
      </GroupedSection>

      {status && !isAndroidSupported ? (
        <View
          style={[
            styles.guideCard,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-non-android-card"
        >
          <Text style={[styles.guideTitle, { color: theme.colors.text }]}>
            当前平台不支持本地沙盒
          </Text>
          <Text style={[styles.guideDesc, { color: theme.colors.textSecondary }]}>
            本地 Mini-Linux 沙盒目前仅支持 Android（arm64-v8a / x86_64）；iOS 端可正常使用云端对话或连接桌面端执行任务。
          </Text>
        </View>
      ) : null}

      {status && isAndroidSupported && !status.pluginInstalled ? (
        <View
          style={[
            styles.guideCard,
            {
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.cardBorder,
            },
          ]}
          testID="sandbox-plugin-install-card"
        >
          <Text style={[styles.guideTitle, { color: theme.colors.text }]}>
            Mini-Linux 插件尚未安装
          </Text>
          <Text style={[styles.guideDesc, { color: theme.colors.textSecondary }]}>
            主程序保持纯 Apache-2.0 协议。若需在手机本地运行 Python / Node / Git 与 Shell 命令，请安装独立可选插件 APK（包名：
            {status.pluginPackage}，匹配架构：{status.primaryAbi}）。
          </Text>
          <View style={styles.guideActions}>
            <Button
              onPress={() => setInstallGuideVisible(true)}
              testID="sandbox-install-guide-button"
              title="一键安装引导"
            />
            <Button
              onPress={handleRefresh}
              title="重新检测"
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      <GroupedSection title="持久化环境配置（env.json）">
        <Row
          icon={{ name: 'chevron.left.forwardslash.chevron.right', tone: 'blue' }}
          title="python3"
          value={formatRuntimeValue(runtimes?.python3)}
        />
        <Row
          icon={{ name: 'cube', tone: 'green' }}
          title="node"
          value={formatRuntimeValue(runtimes?.node)}
        />
        <Row
          icon={{ name: 'arrow.triangle.branch', tone: 'orange' }}
          title="git"
          value={formatRuntimeValue(runtimes?.git)}
        />
      </GroupedSection>

      <View style={styles.workspaceHeader}>
        <View style={styles.workspaceTitleWrap}>
          <Text style={[styles.workspaceTitle, { color: theme.colors.text }]}>
            /workspace{currentRelPath ? `/${currentRelPath}` : ''}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.workspacePath, { color: theme.colors.textSecondary }]}
          >
            {status?.workspacePath ?? '私有持久化目录'}
          </Text>
        </View>
        <View style={styles.workspaceBtns}>
          {currentRelPath ? (
            <Pressable
              onPress={handleGoParent}
              style={[
                styles.smallBtn,
                {
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.card,
                },
              ]}
            >
              <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>上级</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setNewFileModalVisible(true)}
            style={[
              styles.smallBtn,
              {
                borderColor: theme.colors.cardBorder,
                backgroundColor: theme.colors.primaryFill,
              },
            ]}
            testID="sandbox-new-file-button"
          >
            <Text style={[styles.smallBtnText, { color: theme.colors.primaryFillText }]}>
              新建文件
            </Text>
          </Pressable>
          <Pressable
            onPress={handleRefresh}
            style={[
              styles.smallBtn,
              {
                borderColor: theme.colors.cardBorder,
                backgroundColor: theme.colors.card,
              },
            ]}
          >
            <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>刷新</Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={theme.colors.text} />
        </View>
      ) : null}

      {error ? (
        <Text style={[styles.errorText, { color: theme.colors.danger }]}>{error}</Text>
      ) : null}

      <GroupedSection>
        {files.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
              /workspace 当前为空。点击右上角「新建文件」或在对话中开启「随身编程沙盒」让 Agent 写入代码。
            </Text>
          </View>
        ) : (
          files.map((entry) => (
            <Row
              key={entry.path}
              icon={{
                name: entry.isDirectory ? 'folder' : 'doc.text',
                tone: 'blue',
              }}
              onPress={() => {
                if (entry.isDirectory) {
                  void loadFiles(entry.path);
                } else {
                  void openFile(entry.path);
                }
              }}
              title={entry.name}
              value={entry.isDirectory ? '目录' : `${entry.size} B`}
            />
          ))
        )}
      </GroupedSection>

      <Modal
        animationType="slide"
        onRequestClose={clearSelectedFile}
        transparent
        visible={selectedFilePath !== null}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text numberOfLines={1} style={[styles.modalTitle, { color: theme.colors.text }]}>
                {selectedFilePath}
              </Text>
              <Pressable onPress={clearSelectedFile}>
                <Text style={[styles.modalClose, { color: theme.colors.textSecondary }]}>
                  关闭
                </Text>
              </Pressable>
            </View>
            <ScrollView style={[styles.codeScroll, { backgroundColor: theme.colors.codeBg }]}>
              <Text style={[styles.codeText, { color: theme.colors.text }]}>
                {selectedFileContent ?? ''}
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => setNewFileModalVisible(false)}
        transparent
        visible={newFileModalVisible}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              写入 /workspace 文件
            </Text>
            <TextInput
              onChangeText={setNewFileName}
              placeholder="例如 hello.py"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.codeBg,
                },
              ]}
              value={newFileName}
            />
            <TextInput
              multiline
              onChangeText={setNewFileContent}
              placeholder="文件内容"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                styles.multilineInput,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.cardBorder,
                  backgroundColor: theme.colors.codeBg,
                },
              ]}
              value={newFileContent}
            />
            <View style={styles.guideActions}>
              <Button onPress={() => void handleCreateSampleFile()} title="写入工作区" />
              <Button
                onPress={() => setNewFileModalVisible(false)}
                title="取消"
                variant="secondary"
              />
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => setInstallGuideVisible(false)}
        transparent
        visible={installGuideVisible}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: theme.colors.overlay }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.colors.bg,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              Mini-Linux 插件安装指引
            </Text>
            <Text style={[styles.guideDesc, { color: theme.colors.textSecondary }]}>
              1. 确认设备架构：{status?.primaryAbi ?? 'arm64-v8a'}
              {'\n'}2. 获取对应架构的插件包：`{status?.pluginPackage ?? 'cn.trumpcard.jarvis.minilinux'}`
              {'\n'}3. 安装完成后返回本页点击「重新检测」，即可解锁本地 Shell / Python / Node / Git 执行能力。
            </Text>
            <Button
              onPress={() => {
                setInstallGuideVisible(false);
                handleRefresh();
              }}
              title="我已了解，重新检测"
            />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  guideCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  guideTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  guideDesc: {
    ...typography.footnote,
    lineHeight: 20,
  },
  guideActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  workspaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  workspaceTitleWrap: {
    flex: 1,
  },
  workspaceTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  workspacePath: {
    ...typography.caption,
  },
  workspaceBtns: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  smallBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  smallBtnText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  loadingWrap: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  errorText: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
  emptyBox: {
    padding: spacing.lg,
  },
  emptyText: {
    ...typography.footnote,
    lineHeight: 19,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalSheet: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    padding: spacing.lg,
    gap: spacing.md,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  modalTitle: {
    ...typography.body,
    fontWeight: '600',
    flex: 1,
  },
  modalClose: {
    ...typography.subheadline,
  },
  codeScroll: {
    borderRadius: radii.small,
    padding: spacing.md,
    maxHeight: 320,
  },
  codeText: {
    fontFamily: 'Courier',
    fontSize: 13,
    lineHeight: 18,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.subheadline,
  },
  multilineInput: {
    minHeight: 120,
    textAlignVertical: 'top',
  },
});
