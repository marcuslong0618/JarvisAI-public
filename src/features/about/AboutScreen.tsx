import { useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import {
  Card,
  GroupedSection,
  Row,
  Screen,
} from '@/components/ui';
import {
  PRIVACY_POLICY_META,
  PRIVACY_POLICY_SECTIONS,
} from '@/constants/privacyPolicy';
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
  const [privacyOpen, setPrivacyOpen] = useState(false);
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
        footer="JME 是权威记忆底座；JAI 负责意图分流、L0–L3 审批与工具编排；所有跨设备文件与流媒体均受白名单与短令牌保护。"
        title="产品能力（v3.1.0）"
      >
        <Row title="智能中枢" value="JAI 路由 + L0–L3 审批" />
        <Row title="长期记忆" value="JME 双模引擎 + 双向同步" />
        <Row title="记忆整理" value="JMR 反思与治理建议" />
        <Row title="文件与流媒体" value="HTTP 206 + Infuse/VLC 拉起" />
        <Row title="电脑协同" value="Mac/Win 桌面端 + 受控管家" />
        <Row title="数据与密钥" value="本机 SQLite + SecureStore" />
      </GroupedSection>

      <GroupedSection
        footer="本地优先、开发者零收集；采用 BYOK 自带密钥模式。"
        title="隐私与合规"
      >
        <Row
          onPress={() => setPrivacyOpen(true)}
          subtitle={`生效日期：${PRIVACY_POLICY_META.effectiveDate}`}
          title="JarvisAI 隐私政策"
          value="查看"
        />
        <Row
          onPress={() => void Linking.openURL(`mailto:${PROJECT_INFO.privacyContact}`)}
          title="隐私与安全反馈"
          value={PROJECT_INFO.privacyContact}
        />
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
        本地优先开源个人 AI 助手，无需云端账号即可完整使用。
      </Text>

      <Modal
        animationType="slide"
        onRequestClose={() => setPrivacyOpen(false)}
        presentationStyle="fullScreen"
        visible={privacyOpen}
      >
        <View style={[styles.privacyRoot, { backgroundColor: theme.colors.bg }]}>
          <View
            style={[
              styles.privacyHeader,
              { borderBottomColor: theme.colors.separator },
            ]}
          >
            <Text style={[styles.privacyTitle, { color: theme.colors.text }]}>
              {PRIVACY_POLICY_META.title}
            </Text>
            <Pressable
              accessibilityLabel="关闭隐私政策"
              accessibilityRole="button"
              onPress={() => setPrivacyOpen(false)}
              style={[
                styles.privacyCloseBtn,
                { backgroundColor: theme.colors.text },
              ]}
            >
              <Text style={[styles.privacyCloseText, { color: theme.colors.bg }]}>
                关闭
              </Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.privacyBody}>
            <Text style={[styles.privacyMeta, { color: theme.colors.textSecondary }]}>
              生效日期：{PRIVACY_POLICY_META.effectiveDate}
              {'\n'}
              适用范围：{PRIVACY_POLICY_META.scope}
            </Text>
            <Text style={[styles.privacySummary, { color: theme.colors.text }]}>
              {PRIVACY_POLICY_META.summary}
            </Text>
            {PRIVACY_POLICY_SECTIONS.map((sec) => (
              <View key={sec.title} style={styles.privacySection}>
                <Text style={[styles.privacySectionTitle, { color: theme.colors.text }]}>
                  {sec.title}
                </Text>
                {sec.items.map((line, idx) => (
                  <Text
                    key={`${sec.title}-${idx}`}
                    style={[styles.privacyParagraph, { color: theme.colors.textSecondary }]}
                  >
                    • {line}
                  </Text>
                ))}
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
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
  privacyRoot: {
    flex: 1,
    paddingTop: Platform.OS === 'ios' ? 52 : 24,
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  privacyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  privacyCloseBtn: {
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  privacyCloseText: {
    fontSize: 13,
    fontWeight: '600',
  },
  privacyBody: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  privacyMeta: {
    fontSize: 12,
    lineHeight: 18,
  },
  privacySummary: {
    fontSize: 14,
    lineHeight: 22,
  },
  privacySection: {
    gap: 6,
    marginTop: 4,
  },
  privacySectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  privacyParagraph: {
    fontSize: 13,
    lineHeight: 20,
  },
});
