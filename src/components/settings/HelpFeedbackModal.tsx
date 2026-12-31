import { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  AuthError,
  jarvisHubClient,
  useCloudSession,
  type FeedbackCategory,
  type FeedbackClientMeta,
} from '@/services/auth/authClient';
import { getAppInfo } from '@/services/appInfo';
import { useAndroidUpdateStore } from '@/stores/androidUpdateStore';

export const HELP_DOCS_LINKS = [
  { label: '使用帮助', url: 'https://trumpcard.cn/docs#help' },
  { label: '开放 API 文档', url: 'https://trumpcard.cn/docs#api' },
  { label: 'App 开发文档', url: 'https://trumpcard.cn/docs#dev' },
] as const;

const FEEDBACK_CATEGORIES: readonly { value: FeedbackCategory; label: string }[] = [
  { value: 'bug', label: 'Bug 反馈' },
  { value: 'suggestion', label: '功能建议' },
  { value: 'account', label: '账号与网络' },
  { value: 'other', label: '其他' },
];

const CONTENT_MIN_LEN = 5;
const CONTENT_MAX_LEN = 2000;

export interface HelpFeedbackModalProps {
  visible: boolean;
  onClose: () => void;
}

export function HelpFeedbackModal({ visible, onClose }: HelpFeedbackModalProps) {
  const theme = useColorTheme();
  const cloud = useCloudSession();
  const activeOtaId = useAndroidUpdateStore((s) => s.activeOtaId);

  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [content, setContent] = useState('');
  const [contact, setContact] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!visible) {
      setStatusMessage(null);
    }
  }, [visible]);

  const trimmedContent = content.trim();
  const canSubmit =
    !submitting &&
    trimmedContent.length >= CONTENT_MIN_LEN &&
    trimmedContent.length <= CONTENT_MAX_LEN;

  const handleOpenDoc = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setStatusMessage({
        kind: 'error',
        text: '无法唤起系统浏览器，请手动访问 trumpcard.cn/docs',
      });
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    if (trimmedContent.length < CONTENT_MIN_LEN || trimmedContent.length > CONTENT_MAX_LEN) {
      setStatusMessage({
        kind: 'error',
        text: `反馈内容长度需在 ${CONTENT_MIN_LEN}–${CONTENT_MAX_LEN} 个字符之间。`,
      });
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      const appInfo = getAppInfo();
      const clientMeta: FeedbackClientMeta = {
        platform: Platform.OS,
        os_version: String(Platform.Version ?? ''),
      };
      if (appInfo.version) {
        clientMeta.app_version = appInfo.version;
      }
      if (activeOtaId) {
        clientMeta.ota_version = activeOtaId;
      }

      const res = await jarvisHubClient.submitFeedback({
        category,
        content: trimmedContent,
        contact: contact.trim() || undefined,
        client_meta: clientMeta,
      });

      setContent('');
      setStatusMessage({
        kind: 'success',
        text: `反馈已提交（编号 ${res.id.slice(0, 12)}），感谢你的支持。`,
      });
    } catch (error) {
      const msg =
        error instanceof AuthError
          ? error.message
          : error instanceof Error && error.message
            ? error.message
            : '提交失败，请检查网络后重试。';
      setStatusMessage({ kind: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="关闭帮助与反馈弹窗"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bgElevated,
              borderColor: theme.colors.separator,
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.colors.text }]}>
              帮助与反馈
            </Text>
            <Pressable
              accessibilityLabel="关闭"
              accessibilityRole="button"
              onPress={onClose}
              style={[
                styles.closeBtn,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                },
              ]}
            >
              <Text style={[styles.closeBtnText, { color: theme.colors.text }]}>
                关闭
              </Text>
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.scroll}
          >
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary }]}>
              文档中心
            </Text>
            <View style={styles.docRow}>
              {HELP_DOCS_LINKS.map((item) => (
                <Pressable
                  key={item.url}
                  accessibilityRole="link"
                  onPress={() => void handleOpenDoc(item.url)}
                  style={[
                    styles.docPill,
                    {
                      backgroundColor: theme.colors.bgSecondary,
                      borderColor: theme.colors.separator,
                    },
                  ]}
                >
                  <Text style={[styles.docPillText, { color: theme.colors.text }]}>
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text
              style={[
                styles.sectionLabel,
                { color: theme.colors.textSecondary, marginTop: 18 },
              ]}
            >
              提交反馈 / 报告 Bug
            </Text>

            <View style={styles.categoryRow}>
              {FEEDBACK_CATEGORIES.map((item) => {
                const active = category === item.value;
                return (
                  <Pressable
                    key={item.value}
                    accessibilityRole="button"
                    onPress={() => setCategory(item.value)}
                    style={[
                      styles.categoryPill,
                      active
                        ? {
                            backgroundColor: theme.colors.primaryFill,
                            borderColor: theme.colors.primaryFill,
                          }
                        : {
                            backgroundColor: theme.colors.bgSecondary,
                            borderColor: theme.colors.separator,
                          },
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryPillText,
                        {
                          color: active
                            ? theme.colors.primaryFillText
                            : theme.colors.text,
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              maxLength={CONTENT_MAX_LEN}
              multiline
              onChangeText={setContent}
              placeholder="请描述遇到的问题、复现步骤或功能建议（5–2000 字）..."
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.textarea,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                  color: theme.colors.text,
                },
              ]}
              textAlignVertical="top"
              value={content}
            />
            <View style={styles.counterRow}>
              <Text style={[styles.metaHint, { color: theme.colors.textTertiary }]}>
                {cloud.loggedIn
                  ? '已登录，提交时将自动关联当前账号并附带脱敏版本信息'
                  : '未登录也可提交，自动附带脱敏版本与系统信息'}
              </Text>
              <Text style={[styles.counterText, { color: theme.colors.textTertiary }]}>
                {trimmedContent.length}/{CONTENT_MAX_LEN}
              </Text>
            </View>

            <TextInput
              maxLength={200}
              onChangeText={setContact}
              placeholder="联系方式（选填：邮箱 / 微信 / QQ，便于回访）"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.contactInput,
                {
                  backgroundColor: theme.colors.bgSecondary,
                  borderColor: theme.colors.separator,
                  color: theme.colors.text,
                },
              ]}
              value={contact}
            />

            {statusMessage ? (
              <View
                style={[
                  styles.statusBox,
                  {
                    backgroundColor: theme.colors.bgSecondary,
                    borderColor:
                      statusMessage.kind === 'error'
                        ? theme.colors.text
                        : theme.colors.separator,
                  },
                ]}
              >
                <Text style={[styles.statusText, { color: theme.colors.text }]}>
                  {statusMessage.text}
                </Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              style={[
                styles.submitBtn,
                {
                  backgroundColor: theme.colors.primaryFill,
                  opacity: canSubmit ? 1 : 0.45,
                },
              ]}
            >
              <Text
                style={[
                  styles.submitBtnText,
                  { color: theme.colors.primaryFillText },
                ]}
              >
                {submitting ? '提交中…' : '提交反馈'}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '88%',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  closeBtn: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  scroll: {
    flexGrow: 0,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  docRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  docPillText: {
    fontSize: 13,
    fontWeight: '500',
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  categoryPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  categoryPillText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  textarea: {
    minHeight: 108,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
    marginBottom: 10,
  },
  metaHint: {
    flex: 1,
    fontSize: 11.5,
  },
  counterText: {
    fontSize: 11.5,
  },
  contactInput: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    marginBottom: 12,
  },
  statusBox: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  submitBtn: {
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
