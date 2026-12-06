import { useMemo, useState } from 'react';
import { Alert, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Card,
  GroupedSection,
  Row,
  Screen,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { THIRD_PARTY_LICENSES } from '@/constants/thirdPartyLicenses';
import { PROJECT_INFO } from '@/constants/projectInfo';
import {
  displayValue,
  getAppInfo,
  type AppInfo,
} from '@/services/appInfo';
import {
  applyOtaUpdate,
  checkAndDownloadOtaUpdate,
  getOtaUpdateInfo,
} from '@/services/updates/otaUpdateService';

/**
 * 关于 JarvisAI。
 *
 * 版本、Build、平台全部在渲染时从当前安装包元数据读取；没有读取到时显示
 * “未提供”。页面不包含任何硬编码的应用版本号。
 */
export function AboutScreen({ info }: { info?: AppInfo }) {
  const theme = useColorTheme();
  const appInfo = useMemo(() => info ?? getAppInfo(), [info]);
  const otaInfo = useMemo(() => getOtaUpdateInfo(), []);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaStatusText, setOtaStatusText] = useState<string | null>(null);
  const year = new Date().getFullYear();

  const handleCheckOtaUpdate = async () => {
    if (otaChecking) {
      return;
    }
    setOtaChecking(true);
    setOtaStatusText('检查中...');
    try {
      const result = await checkAndDownloadOtaUpdate();
      if (result.status === 'ready') {
        setOtaStatusText('新版本已就绪');
        Alert.alert('发现新版本', result.message, [
          { text: '稍后', style: 'cancel' },
          {
            text: '立即重启',
            onPress: () => {
              void applyOtaUpdate();
            },
          },
        ]);
        return;
      }

      if (result.status === 'release-available') {
        setOtaStatusText(
          result.latestVersion ? `发现 v${result.latestVersion}` : '发现新版本',
        );
        Alert.alert('发现新版本', result.message, [
          { text: '稍后', style: 'cancel' },
          {
            text: '前往下载',
            onPress: () => {
              if (result.releaseUrl) {
                void Linking.openURL(result.releaseUrl);
              }
            },
          },
        ]);
        return;
      }

      if (result.status === 'expo-go') {
        setOtaStatusText('开发预览模式');
        Alert.alert('开发预览模式', result.message);
        return;
      }

      if (result.status === 'unsupported') {
        setOtaStatusText('未启用热更新');
        Alert.alert('提示', result.message);
        return;
      }

      if (result.status === 'up-to-date') {
        setOtaStatusText('已是最新');
        Alert.alert('检查完成', result.message);
        return;
      }

      setOtaStatusText('检查失败');
      Alert.alert('检查更新失败', result.message);
    } finally {
      setOtaChecking(false);
    }
  };

  const otaVersionPrefix = otaInfo.appVersion ? `v${otaInfo.appVersion} · ` : '';
  const otaRowValue = `${otaVersionPrefix}${otaStatusText ?? otaInfo.statusLabel}`;

  const heroTint =
    theme.colorScheme === 'dark' ? theme.colors.bgElevated : theme.colors.bgSecondary;
  const heroTintSecondary =
    theme.colorScheme === 'dark' ? theme.colors.bgSecondary : theme.colors.controlBg;

  return (
    <Screen scroll>
      <Card style={[styles.hero, { backgroundColor: heroTint }]}>
        <View
          style={[
            styles.heroGlow,
            { backgroundColor: heroTintSecondary },
          ]}
        />
        <Image
          accessibilityIgnoresInvertColors
          accessibilityLabel="JarvisAI 应用图标"
          source={require('../../../assets/icon.png')}
          style={styles.icon}
        />
        <Text style={[styles.name, { color: theme.colors.text }]}>JarvisAI</Text>
        <Text style={[styles.tagline, { color: theme.colors.accent }]}>
          会记住你的个人智能助手
        </Text>
        <Text style={[styles.intro, { color: theme.colors.textSecondary }]}>
          JarvisAI 是一个安静、记得住事、知道自己花了多少钱的个人 AI
          助手。它把日常对话变成可靠长期记忆，同时把真正需要你判断的问题留给你。
        </Text>
      </Card>

      <GroupedSection title="应用信息">
        <Row title="应用版本" value={PROJECT_INFO.version} />
        <Row
          onPress={() => void handleCheckOtaUpdate()}
          title="检查应用更新"
          value={otaRowValue}
        />
        <Row title="Build 编号" value={displayValue(appInfo.buildNumber)} />
        <Row
          subtitle={`系统版本 ${displayValue(appInfo.platformVersion)}`}
          title="运行平台"
          value={displayValue(appInfo.platformLabel)}
        />
        <Row title="运行方式" value={appInfo.runtimeLabel} />
        <Row title="构建类型" value={PROJECT_INFO.buildType} />
        <Row title="作者" value={PROJECT_INFO.author} />
        <Row
          onPress={() => void Linking.openURL(PROJECT_INFO.repositoryUrl)}
          subtitle={PROJECT_INFO.repositoryUrl}
          title="开源地址"
          value="GitHub"
        />
        <Row title="许可证" value={PROJECT_INFO.license} />
      </GroupedSection>

      <GroupedSection
        footer={`个人与开源使用免费。商业授权、定制与技术支持请邮件联系 ${PROJECT_INFO.commercialContact}。`}
        title="商业版"
      >
        <Row
          onPress={() =>
            void Linking.openURL(`mailto:${PROJECT_INFO.commercialContact}`)
          }
          title="商业版咨询"
          value={PROJECT_INFO.commercialContact}
        />
      </GroupedSection>

      <GroupedSection
        footer="JME 是权威记忆底座；JMR 只分析、反思并提出建议，不直接改写记忆。"
        title="产品能力"
      >
        <Row title="长期记忆" value="JME 记忆引擎" />
        <Row title="记忆整理" value="JMR 反思与治理建议" />
        <Row title="数据存储" value="本机 SQLite" />
        <Row title="密钥存储" value="iOS Keychain（SecureStore）" />
        <Row title="成本约束" value="开发预算门禁（可自定义）" />
      </GroupedSection>

      <GroupedSection
        footer="许可证内容来自本机实际安装的依赖包，而不是根据包名推断。"
        title="开源许可"
      >
        <Row
          onPress={() => router.push('/licenses')}
          title="第三方开源许可"
          value={`${THIRD_PARTY_LICENSES.length} 个直接依赖`}
        />
      </GroupedSection>

      <GroupedSection
        footer="本页技术信息用于排查版本与运行环境，不参与应用功能。"
        title="技术信息"
      >
        <Row
          title="Expo SDK"
          value={
            appInfo.expoSdk === null
              ? '未提供'
              : `${appInfo.expoSdk}${
                  appInfo.expoSdkFromDependency ? '（项目依赖）' : ''
                }`
          }
        />
        <Row
          title="package.json 版本"
          value={displayValue(appInfo.packageVersion)}
        />
        {appInfo.nativeBuildNumber !== null ? (
          <Row title="原生 Build" value={appInfo.nativeBuildNumber} />
        ) : null}
        {appInfo.expoGoVersion !== null ? (
          <Row title="Expo Go 版本" value={appInfo.expoGoVersion} />
        ) : null}
      </GroupedSection>

      <Text style={[styles.copyright, { color: theme.colors.textTertiary }]}>
        © {year} {PROJECT_INFO.author} · {PROJECT_INFO.license}
      </Text>
      <Text style={[styles.copyright, { color: theme.colors.textTertiary }]}>
        本应用为个人自用工具，不提供账号、云同步或多人协作服务。
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    overflow: 'hidden',
    paddingBottom: spacing.xl,
    paddingTop: spacing.xxl,
  },
  heroGlow: {
    borderRadius: 130,
    height: 220,
    opacity: 0.7,
    position: 'absolute',
    right: -70,
    top: -110,
    width: 220,
  },
  icon: {
    borderRadius: 22,
    height: 88,
    width: 88,
  },
  name: {
    ...typography.title1,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  tagline: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  intro: {
    ...typography.body,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    textAlign: 'center',
  },
  copyright: {
    ...typography.footnote,
    textAlign: 'center',
  },
});
