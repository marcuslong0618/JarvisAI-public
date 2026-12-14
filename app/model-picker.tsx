import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { GroupedSection, Row } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { ModelPickerScreen } from '@/features/chat/ModelPickerScreen';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  jarvisHubClient,
  toCloudModelId,
  useCloudSession,
} from '@/services/auth/authClient';
import { useChatStore } from '@/stores/chatStore';

export default function ModelPickerPage() {
  const theme = useColorTheme();
  const cloud = useCloudSession();
  const currentConversation = useChatStore((state) =>
    state.conversations.find(
      (conversation) => conversation.id === state.currentConversationId,
    ),
  );
  const setPreferredModel = useChatStore((state) => state.setPreferredModel);

  const selectCloudModel = async (apiModelId: string) => {
    await jarvisHubClient.setSelectedModelId(apiModelId);
    await setPreferredModel(toCloudModelId(apiModelId));
    router.back();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.bg }]}>
      {cloud.loggedIn && cloud.models.length > 0 ? (
        <View style={styles.cloudSection}>
          <GroupedSection
            footer="选择 JarvisHub 云端模型将按积分计费；也可以在下方切回本地自带 Key 模型。"
            title="JarvisHub 云端模型"
          >
            {cloud.models.map((item) => {
              const cloudId = toCloudModelId(item.id);
              const isCurrent =
                currentConversation?.modelId === cloudId ||
                (!currentConversation?.modelId && cloud.selectedModelId === item.id);
              return (
                <Row
                  key={cloudId}
                  onPress={() => {
                    void selectCloudModel(item.id);
                  }}
                  title={`${isCurrent ? '✓ ' : ''}${item.display_name || item.id}`}
                  value={`${item.credits_per_1k_input}/${item.credits_per_1k_output} 积分/1K`}
                />
              );
            })}
          </GroupedSection>
          <Text style={[styles.dividerHint, { color: theme.colors.textTertiary }]}>
            以下为本地自带 Key (BYOK) 模型
          </Text>
        </View>
      ) : null}
      <View style={styles.flex}>
        <ModelPickerScreen />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  cloudSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  dividerHint: {
    ...typography.caption,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.xs,
  },
});
