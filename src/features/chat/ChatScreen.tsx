import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppDrawer, type DrawerNavTarget } from '@/components/AppDrawer';
import { ImagePreviewModal } from '@/components/AttachmentBar';
import { VoiceModeModal } from '@/components/VoiceModeModal';
import { CaptureNoticeBar } from '@/components/chat/CaptureNoticeBar';
import { ChatComposer, type ChatComposerHandle } from '@/components/chat/ChatComposer';
import { SandboxCodingBar } from '@/components/chat/SandboxCodingBar';
import { WorkspaceSwitcherModal } from '@/features/sandbox/WorkspaceSwitcherModal';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { ChatList } from '@/components/chat/ChatList';
import { MessageActionModal } from '@/components/chat/MessageActionModal';
import { ProjectPickerSheet } from '@/components/chat/ProjectPickerSheet';
import { RemoteProjectSheet } from '@/components/chat/RemoteProjectSheet';
import { RemoteRunBanner } from '@/components/chat/RemoteRunBanner';
import { RemoteTranscript } from '@/components/chat/RemoteTranscript';
import { WelcomeState } from '@/components/chat/WelcomeState';
import { useProjectDirectory } from '@/hooks/useProjectDirectory';
import { Banner, FadeSlideIn, LoadingState, ScalePressable } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { formatCnyAmount } from '@/services/cost/costCenterMath';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useAuthStore } from '@/stores/authStore';
import { useChatStore } from '@/stores/chatStore';
import { useCostStore } from '@/stores/costStore';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';
import { useJmeStore } from '@/stores/jmeStore';
import { useJmrStore } from '@/stores/jmrStore';
import { useRemoteSessionStore } from '@/stores/remoteSessionStore';
import { useVoiceStore } from '@/stores/voiceStore';
import { ENABLE_VOICE_FEATURES } from '@/services/voice/voiceFeatureFlag';
import { useSandboxStore } from '@/stores/sandboxStore';
import {
  stopAgentForegroundService,
  subscribeAgentStopped,
} from '@/services/sandbox/sandboxBridge';
import {
  pickDocument,
  pickFromCamera,
  pickFromLibrary,
} from '@/services/multimodal/attachmentPicker';
import {
  createPastedTextAttachment,
  shouldCollapseLongPaste,
} from '@/services/multimodal/pastedTextAttachment';
import {
  buildSafeMemorySummaryFromMultimodal,
  type ChatAttachment,
} from '@/services/multimodal/types';
import { getUnifiedMemoryService } from '@/services/memory/memoryRuntime';
import { cleanupAudioFile, VoiceRecorder } from '@/services/voice/voiceRecorder';
import { resolveSttTarget, transcribeAudio } from '@/services/voice/sttClient';
import type { ChatMessage, ReasoningEffort } from '@/types/chat';
import { copyToClipboard } from '@/utils/clipboard';
import type { Id } from '@/types/jarvis-contracts';
import { fuzzySearch } from '@/utils/fuzzySearch';
import { useProviderStore } from '@/stores/providerStore';
import { buildSelectableModels } from '@/services/ai/modelSelection';
import {
  fromCloudModelId,
  isCloudModelId,
  jarvisHubClient,
} from '@/services/auth/authClient';
import {
  extractModelReasoningTiers,
  mapTiersToChatEfforts,
} from '@/features/providers/ModelTuneSheet';

const EMPTY_MESSAGES: readonly ChatMessage[] = [];

const REASONING_OPTIONS: readonly { label: string; value: ReasoningEffort }[] = [
  { label: '默认', value: 'default' },
  { label: '低', value: 'low' },
  { label: '中', value: 'medium' },
  { label: '高', value: 'high' },
];

type ChatScreenProps = {
  /** 从 /chat/:id 进入时没有底部 Tab，需要自行处理 Home Indicator 安全区。 */
  standalone?: boolean;
};

export function ChatScreen({ standalone = false }: ChatScreenProps) {
  const theme = useColorTheme();
  const insets = useSafeAreaInsets();
  const conversations = useChatStore((state) => state.conversations);
  const messagesByConversation = useChatStore(
    (state) => state.messagesByConversation,
  );
  const currentConversationId = useChatStore(
    (state) => state.currentConversationId,
  );
  const isGenerating = useChatStore((state) => state.isGenerating);
  const isHydrated = useChatStore((state) => state.isHydrated);
  const persistenceError = useChatStore((state) => state.persistenceError);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const stopGeneration = useChatStore((state) => state.stopGeneration);
  const regenerateMessage = useChatStore((state) => state.regenerateMessage);
  const deleteMessage = useChatStore((state) => state.deleteMessage);
  const createConversation = useChatStore((state) => state.createConversation);
  const deleteConversation = useChatStore((state) => state.deleteConversation);
  const selection = useChatStore((state) => state.selection);
  const setPreferredModel = useChatStore((state) => state.setPreferredModel);
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore((state) => state.modelsByProvider);
  const cloudLoggedIn = useProviderStore((state) => state.cloudLoggedIn);
  const cloudModels = useProviderStore((state) => state.cloudModels);
  const availableModels = useMemo(() => {
    return buildSelectableModels({
      providers,
      modelsByProvider,
      cloudLoggedIn,
      cloudModels,
    }).map(({ provider, model }) => {
      const caps: string[] = [];
      if (model.supportsImages) {
        caps.push('识图');
      }
      if (
        model.thinkingMode === 'enabled' ||
        (model.thinkingMode !== 'disabled' &&
          model.reasoningOptions !== null &&
          model.reasoningOptions.length > 0)
      ) {
        caps.push('思考');
      }
      return {
        model,
        providerName: provider.name,
        capLabel: caps.length > 0 ? ` · ${caps.join('/')}` : '',
      };
    });
  }, [providers, modelsByProvider, cloudLoggedIn, cloudModels]);

  const activeModelConfig = selection?.modelId
    ? availableModels.find((item) => item.model.id === selection.modelId)?.model ??
      cloudModels.find((m) => m.id === selection.modelId) ??
      Object.values(modelsByProvider)
        .flat()
        .find((m) => m.id === selection.modelId) ??
      null
    : null;

  const getAllowedEffortsForModel = (
    model: (typeof modelsByProvider)[string][number] | null,
  ): ReasoningEffort[] => {
    if (
      model !== null &&
      (model.thinkingMode === 'disabled' ||
        (model.reasoningOptions !== null &&
          model.reasoningOptions.length > 0))
    ) {
      return mapTiersToChatEfforts(extractModelReasoningTiers(model));
    }
    return REASONING_OPTIONS.map((opt) => opt.value);
  };

  const allowedReasoningEfforts = getAllowedEffortsForModel(activeModelConfig);
  const visibleReasoningOptions = REASONING_OPTIONS.filter((opt) =>
    allowedReasoningEfforts.includes(opt.value),
  );
  const reasoningEffort = useChatStore((state) => state.reasoningEffort);
  const setReasoningEffort = useChatStore((state) => state.setReasoningEffort);
  const pinnedConversationIds = useChatStore(
    (state) => state.pinnedConversationIds,
  );
  const togglePinConversation = useChatStore(
    (state) => state.togglePinConversation,
  );
  const authUser = useAuthStore((state) => state.user);
  const codingModeEnabled = useSandboxStore((state) => state.codingModeEnabled);
  const setCodingModeEnabled = useSandboxStore((state) => state.setCodingModeEnabled);
  const sandboxWorkspaces = useSandboxStore((state) => state.workspaces);
  const activeWorkspaceId = useSandboxStore((state) => state.activeWorkspaceId);
  const activeWorkspaceName = useSandboxStore((state) => state.activeWorkspaceName);
  const sandboxHealth = useSandboxStore((state) => state.health);
  const sandboxLoading = useSandboxStore((state) => state.loading);
  const loadSandboxWorkspaces = useSandboxStore((state) => state.loadWorkspaces);
  const createSandboxWorkspace = useSandboxStore((state) => state.createNewWorkspace);
  const switchSandboxWorkspace = useSandboxStore((state) => state.switchActiveWorkspace);
  const renameSandboxWorkspace = useSandboxStore((state) => state.renameExistingWorkspace);
  const deleteSandboxWorkspace = useSandboxStore((state) => state.deleteExistingWorkspace);
  const abortSandboxCommand = useSandboxStore((state) => state.abortActiveCommand);
  const [workspaceSwitcherOpen, setWorkspaceSwitcherOpen] = useState(false);

  useEffect(() => {
    if (codingModeEnabled) {
      void loadSandboxWorkspaces();
    }
  }, [codingModeEnabled, loadSandboxWorkspaces]);
  const toolTraces = useChatStore((state) => state.toolTraces);
  const jaiTraces = useChatStore((state) => state.jaiTraces);
  const resolveJaiApproval = useChatStore((state) => state.resolveJaiApproval);

  useEffect(() => {
    return subscribeAgentStopped(() => {
      stopGeneration();
    });
  }, [stopGeneration]);
  const lastChatError = useChatStore((state) => state.lastChatError);
  const clearChatError = useChatStore((state) => state.clearChatError);
  const memoryNotes = useChatStore((state) => state.memoryNotes);
  const memoryUsage = useChatStore((state) => state.memoryUsage);
  const setConversationMemoryMode = useChatStore(
    (state) => state.setConversationMemoryMode,
  );
  const setConversationProject = useChatStore(
    (state) => state.setConversationProject,
  );
  const clearConversationProject = useChatStore(
    (state) => state.clearConversationProject,
  );
  const clearCaptureNotice = useChatStore((state) => state.clearCaptureNotice);
  const captureNotice = useChatStore((state) => state.captureNotice);
  const projectDirectory = useProjectDirectory();
  // V2-UNIFIED 模块 D：远程模式。它的存在不需要另一个页面 —— 同一个聊天框，在远程
  // 模式下每句话都送到电脑端的 Agent 执行。
  const remoteProject = useRemoteSessionStore((state) => state.project);
  const remotePhase = useRemoteSessionStore((state) => state.phase);
  const remoteTurns = useRemoteSessionStore((state) => state.turns);
  const remoteRun = useRemoteSessionStore((state) => state.run);
  const remoteLiveLines = useRemoteSessionStore((state) => state.liveLines);
  const remoteProgress = useRemoteSessionStore((state) => state.progress);
  const remoteError = useRemoteSessionStore((state) => state.error);
  const remoteSessionId = useRemoteSessionStore((state) => state.sessionId);
  const enterRemoteProject = useRemoteSessionStore((state) => state.enterProject);
  const sendRemote = useRemoteSessionStore((state) => state.send);
  const runRemoteTurn = useRemoteSessionStore((state) => state.runTurn);
  const cancelRemote = useRemoteSessionStore((state) => state.cancel);
  const approveRemote = useRemoteSessionStore((state) => state.approve);
  const exitRemote = useRemoteSessionStore((state) => state.exit);
  const clearRemoteError = useRemoteSessionStore((state) => state.clearError);
  const desktopDeviceName = useDesktopLinkStore((state) => state.deviceName);
  const hydrateDesktopLink = useDesktopLinkStore((state) => state.hydrate);
  const remoteMode = remoteProject !== null;
  /** 输入框的停止按钮只在该轮真的在跑时出现；发送中也算忙（不能连发）。 */
  const remoteBusy = remotePhase === 'running' || remotePhase === 'sending';
  // 概览卡只读真实 store：JMR 待审条数与成本快照。未读取到时显示「—」。
  const jmrPending = useJmrStore((state) => state.pendingTotal);
  const costSnapshot = useCostStore((state) => state.snapshot);
  const showMemorySources = useJmeStore(
    (state) => state.settings.showMemorySources,
  );
  const jmeHydrate = useJmeStore((state) => state.hydrate);
  const refreshSelection = useChatStore((state) => state.refreshSelection);

  const composerRef = useRef<ChatComposerHandle>(null);
  const quickRecorderRef = useRef<VoiceRecorder | null>(null);
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [isRecordingQuickVoice, setIsRecordingQuickVoice] = useState(false);
  const [isTranscribingQuickVoice, setIsTranscribingQuickVoice] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [conversationPickerOpen, setConversationPickerOpen] = useState(false);
  const [conversationQuery, setConversationQuery] = useState('');
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [remotePickerOpen, setRemotePickerOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const popoverScale = useRef(new Animated.Value(0.94)).current;
  const popoverOpacity = useRef(new Animated.Value(0)).current;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [actionModalMessage, setActionModalMessage] =
    useState<ChatMessage | null>(null);
  const collapsingPasteRef = useRef(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const drawerProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      Animated.timing(drawerProgress, {
        toValue: drawerOpen ? 1 : 0,
        duration: 0,
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.spring(drawerProgress, {
      toValue: drawerOpen ? 1 : 0,
      tension: 68,
      friction: 12,
      useNativeDriver: true,
    }).start();
  }, [drawerOpen, drawerProgress, reduceMotion]);

  const mainContentShiftStyle = useMemo(
    () =>
      reduceMotion
        ? {}
        : {
            transform: [
              {
                translateX: drawerProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 28],
                }),
              },
              {
                scale: drawerProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0.96],
                }),
              },
            ],
          },
    [drawerProgress, reduceMotion],
  );

  const speakingMessageId = useVoiceStore((state) => state.speakingMessageId);
  const speakMessage = useVoiceStore((state) => state.speakMessage);
  const voiceSettings = useVoiceStore((state) => state.settings);
  const hydrateVoice = useVoiceStore((state) => state.hydrate);

  useEffect(() => {
    void hydrateVoice();
  }, [hydrateVoice]);

  const userInitial =
    authUser?.name && authUser.name.trim().length > 0
      ? authUser.name.trim().slice(0, 1).toUpperCase()
      : 'J';

  const edgeSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          !standalone &&
          !drawerOpen &&
          gesture.dx > 14 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx > 40 || gesture.vx > 0.35) {
            setDrawerOpen(true);
          }
        },
      }),
    [drawerOpen, standalone],
  );

  const handleDrawerNavigate = useCallback((target: DrawerNavTarget) => {
    switch (target) {
      case 'remote':
        setRemotePickerOpen(true);
        return;
      case 'files':
        router.push('/files');
        return;
      case 'sandbox':
        router.push('/sandbox');
        return;
      case 'memory':
        router.navigate('/(tabs)/memory');
        return;
      case 'jkg':
        router.push('/jkg');
        return;
      case 'budget':
        router.navigate('/(tabs)/budget');
        return;
      case 'settings':
        router.navigate('/(tabs)/settings');
        return;
    }
  }, []);

  const currentConversation = conversations.find(
    (conversation) => conversation.id === currentConversationId,
  );
  // 当前绑定项目：优先展示服务端 display_name，缺失时回落到项目标识。
  const boundProjectName =
    currentConversation?.projectName ?? currentConversation?.projectId ?? null;
  // 概览卡预算：只使用成本中心真实 dev 预算，未配置时不渲染进度。
  const devBudget = costSnapshot?.budget.dev ?? null;
  const budgetRatio =
    devBudget?.configured === true ? (devBudget.usageRatio ?? 0) : null;
  const budgetLabel =
    devBudget?.configured === true &&
    devBudget.usedMicroCny !== null &&
    devBudget.totalMicroCny !== null
      ? `${formatCnyAmount(devBudget.usedMicroCny)} / ${formatCnyAmount(
          devBudget.totalMicroCny,
        )}`
      : null;
  const messages =
    currentConversationId === null
      ? EMPTY_MESSAGES
      : (messagesByConversation[currentConversationId] ?? EMPTY_MESSAGES);

  const matchedConversations = useMemo(() => {
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    return fuzzySearch(sorted, conversationQuery, (conversation) => [
      conversation.title,
      messagesByConversation[conversation.id]?.at(-1)?.content ?? '',
    ]).map((result) => result.item);
  }, [conversationQuery, conversations, messagesByConversation]);

  const closeModelMenu = () => {
    setModelPopoverOpen(false);
    setModelMenuOpen(false);
  };

  const toggleModelPopover = () => {
    const nextOpen = !modelPopoverOpen;
    setModelPopoverOpen(nextOpen);
    if (nextOpen) {
      if (reduceMotion) {
        popoverScale.setValue(1);
        popoverOpacity.setValue(1);
      } else {
        popoverScale.setValue(0.94);
        popoverOpacity.setValue(0);
        Animated.parallel([
          Animated.timing(popoverOpacity, {
            toValue: 1,
            duration: 150,
            useNativeDriver: true,
          }),
          Animated.timing(popoverScale, {
            toValue: 1,
            duration: 150,
            useNativeDriver: true,
          }),
        ]).start();
      }
    }
  };

  const handleSelectPopoverModel = (
    target: (typeof availableModels)[number]['model'],
  ) => {
    setModelPopoverOpen(false);
    const nextAllowed = getAllowedEffortsForModel(target);
    if (nextAllowed.length > 0 && !nextAllowed.includes(reasoningEffort)) {
      setReasoningEffort(nextAllowed[0]!);
    } else if (nextAllowed.length === 0 && reasoningEffort !== 'default') {
      setReasoningEffort('default');
    }
    if (isCloudModelId(target.id)) {
      void jarvisHubClient.setSelectedModelId(fromCloudModelId(target.id));
    }
    void setPreferredModel(target.id);
  };

  const openModelPicker = () => {
    closeModelMenu();
    router.push('/providers');
  };

  const handleDeleteConversation = useCallback(
    (conversationId: Id) => {
      if (conversationId === currentConversationId) {
        setDraft('');
        setPendingAttachments([]);
      }
      setActionModalMessage((prev) =>
        prev?.conversationId === conversationId ? null : prev,
      );
      deleteConversation(conversationId);
    },
    [currentConversationId, deleteConversation],
  );

  const selectConversation = (conversationId: Id) => {
    useChatStore.getState().selectConversation(conversationId);
    setConversationPickerOpen(false);
    setConversationQuery('');
    setDraft('');
  };

  useEffect(() => {
    setDraft('');
  }, [currentConversationId]);

  useEffect(() => {
    if (isHydrated) {
      void refreshSelection();
    }
  }, [currentConversationId, isHydrated, cloudLoggedIn, cloudModels.length, refreshSelection]);

  // 记忆来源展示开关读自 JME 设置；设置页已 hydrate 过时这里是幂等的。
  useEffect(() => {
    void jmeHydrate();
  }, [jmeHydrate]);

  const handleOpenAttachmentMenu = useCallback(() => {
    const appendResult = (res: { ok: boolean; cancelled?: boolean; attachments: ChatAttachment[]; error?: string }) => {
      if (!res.ok) {
        Alert.alert('无法添加附件', res.error ?? '请稍后重试。');
        return;
      }
      if (!res.cancelled && res.attachments.length > 0) {
        setPendingAttachments((prev) => [...prev, ...res.attachments]);
      }
    };

    Alert.alert('添加附件', '选择图片或文档（单条最多 4 张图，每张 ≤ 2MB）', [
      {
        text: '拍照',
        onPress: () => {
          void pickFromCamera(pendingAttachments).then(appendResult);
        },
      },
      {
        text: '从相册选图',
        onPress: () => {
          void pickFromLibrary(pendingAttachments).then(appendResult);
        },
      },
      {
        text: '选择文档',
        onPress: () => {
          void pickDocument().then(appendResult);
        },
      },
      { text: '取消', style: 'cancel' },
    ]);
  }, [pendingAttachments]);

  const handleQuickVoiceToggle = useCallback(async () => {
    if (!quickRecorderRef.current) {
      quickRecorderRef.current = new VoiceRecorder();
    }
    const recorder = quickRecorderRef.current;

    if (!recorder.isRecording) {
      const started = await recorder.start();
      if (!started.ok) {
        Alert.alert('无法录音', started.error ?? '请检查麦克风权限。');
        return;
      }
      setIsRecordingQuickVoice(true);
      return;
    }

    setIsRecordingQuickVoice(false);
    setIsTranscribingQuickVoice(true);
    const rec = await recorder.stop();
    if (!rec) {
      setIsTranscribingQuickVoice(false);
      return;
    }
    try {
      const target = await resolveSttTarget(
        voiceSettings.sttProviderId,
        voiceSettings.sttModel,
      );
      if (!target) {
        Alert.alert('未配置语音转文字', '请先在「设置 → 语音交互」中配置可用的 STT 服务商。');
        return;
      }
      const text = await transcribeAudio({
        audioUri: rec.uri,
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        model: target.model,
      });
      setDraft((prev) => (prev.trim().length > 0 ? `${prev.trim()} ${text}` : text));
      composerRef.current?.focus();
    } catch (error) {
      Alert.alert('语音识别失败', error instanceof Error ? error.message : '请稍后重试。');
    } finally {
      setIsTranscribingQuickVoice(false);
      await cleanupAudioFile(rec.uri);
    }
  }, [voiceSettings.sttModel, voiceSettings.sttProviderId]);

  const handleSaveMessageToMemory = useCallback(
    async (message: ChatMessage) => {
      const idx = messages.findIndex((m) => m.id === message.id);
      const prevUser =
        idx > 0
          ? [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user')
          : undefined;
      const safeContent = buildSafeMemorySummaryFromMultimodal(
        message.content,
        prevUser?.attachments ?? [],
      );
      if (safeContent.trim().length === 0) {
        Alert.alert('无法保存', '该回复没有可保存的文本内容。');
        return;
      }
      try {
        const service = await getUnifiedMemoryService();
        if (!service) {
          Alert.alert('记忆服务未就绪', '请稍后重试。');
          return;
        }
        await service.createMemory({
          content: safeContent,
          memoryType: 'SEMANTIC',
          importance: 5,
        });
        Alert.alert('已存入记忆', '已将脱敏摘要与附件引用保存至记忆库（不含原图数据）。');
      } catch (error) {
        Alert.alert('存入记忆失败', error instanceof Error ? error.message : '请稍后重试。');
      }
    },
    [messages],
  );

  const handleSend = useCallback(async () => {
    if (!isHydrated || isGenerating || isSending) {
      return;
    }
    if (!remoteMode && draft.trim().length === 0 && pendingAttachments.length === 0) {
      return;
    }
    // Remote mode: the message goes to the computer's agent, not to a model. The
    // composer stays the same on purpose — what changes is who executes it, and the
    // banner above says so. Clearing the draft happens inside the remote store's
    // optimistic turn, so a failed append puts the text back.
    if (remoteMode) {
      setIsSending(true);
      const text = draft;
      setDraft('');
      try {
        const ok = await sendRemote(text);
        if (!ok) setDraft(text);
      } finally {
        setIsSending(false);
      }
      return;
    }
    setIsSending(true);
    try {
      const attachmentsToSend = pendingAttachments;
      const result = await sendMessage(draft, attachmentsToSend);
      if (result.ok) {
        setDraft('');
        setPendingAttachments([]);
        composerRef.current?.focus();
        return;
      }
      const needsProvider =
        result.reason === 'no_provider' ||
        result.reason === 'no_model' ||
        result.reason === 'no_api_key';
      Alert.alert(
        needsProvider ? '还没有可用的模型' : '无法发送',
        result.message ?? '请稍后重试。',
        needsProvider
          ? [
              { text: '取消', style: 'cancel' },
              {
                text: '去配置',
                onPress: () => router.push('/providers'),
              },
            ]
          : [{ text: '知道了' }],
      );
    } finally {
      setIsSending(false);
    }
  }, [draft, isGenerating, isHydrated, isSending, pendingAttachments, remoteMode, sendMessage, sendRemote]);

  /**
   * 退出远程模式。
   *
   * 有任务在跑时先问一句：那个进程占着电脑端工作区的写锁，并烧真实配额，
   * 而用户此刻看到的是一个「退出」按钮 —— 不确认就取消，等于替人做了决定。
   */
  const handleExitRemote = useCallback(() => {
    const running = remoteRun !== null && remotePhase === 'running';
    const confirm = () => {
      void exitRemote();
    };
    if (!running) {
      confirm();
      return;
    }
    Alert.alert(
      '退出远程模式？',
      '电脑上还有任务正在执行。退出会取消这一轮，会话本身仍保存在电脑上。',
      [
        { text: '继续执行', style: 'cancel' },
        { text: '退出并取消', style: 'destructive', onPress: confirm },
      ],
    );
  }, [exitRemote, remotePhase, remoteRun]);

  const handleSuggestion = (suggestion: string) => {
    setDraft(suggestion);
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const handleCopy = (message: ChatMessage) => {
    void copyToClipboard(message.content).then((copied) => {
      Alert.alert(
        copied ? '已复制' : '复制失败',
        copied
          ? '消息内容已复制到剪贴板。'
          : '当前无法访问剪贴板，请稍后重试。',
      );
    });
  };

  const handleDeleteMessage = (message: ChatMessage) => {
    Alert.alert('删除这条消息？', '删除后无法恢复。', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => deleteMessage(message.id),
      },
    ]);
  };

  const handleRegenerate = (message: ChatMessage) => {
    const messageIndex = messages.findIndex((item) => item.id === message.id);
    const hasFollowingMessages =
      messageIndex >= 0 && messageIndex < messages.length - 1;
    Alert.alert(
      '重新生成这条回复？',
      `将使用当前会话中该回复之前的上下文重新生成。重新生成会发起一次新的真实请求并占用全局预算。${
        hasFollowingMessages ? '其后的消息会被删除。' : ''
      }`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '重新生成',
          onPress: () => {
            regenerateMessage(message.id);
          },
        },
      ],
    );
  };

  const handleMessageLongPress = (message: ChatMessage) => {
    setActionModalMessage(message);
  };

  const handleComposerChangeText = useCallback(
    (nextText: string) => {
      if (
        !remoteMode &&
        !collapsingPasteRef.current &&
        shouldCollapseLongPaste(draft, nextText)
      ) {
        collapsingPasteRef.current = true;
        setDraft('');
        void createPastedTextAttachment(nextText)
          .then((attachment) => {
            setPendingAttachments((prev) => [...prev, attachment]);
          })
          .finally(() => {
            collapsingPasteRef.current = false;
          });
        return;
      }
      setDraft(nextText);
    },
    [draft, remoteMode],
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safe, { backgroundColor: theme.colors.bg }]}
    >
      <Animated.View style={[styles.flex, mainContentShiftStyle]}>
        <ChatHeader
          isGenerating={isGenerating}
          modelName={selection?.modelName ?? null}
          onBack={standalone ? handleBack : undefined}
          onExitRemote={remoteMode ? handleExitRemote : undefined}
          onNewConversation={() => {
            if (!isHydrated) {
              return;
            }
            createConversation();
            setDraft('');
          }}
          onOpenDrawer={standalone ? undefined : () => setDrawerOpen(true)}
          onOpenModelMenu={() => {
            if (!isHydrated) {
              return;
            }
            if (remoteMode) {
              setRemotePickerOpen(true);
              return;
            }
            setModelMenuOpen(true);
          }}
          reasoningEffort={reasoningEffort}
          remoteMode={remoteMode}
          remoteProjectName={remoteProject?.name ?? null}
        />

        <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
        style={styles.flex}
      >
        {persistenceError !== null ? (
          <View style={styles.errorBanner}>
            <Banner
              message={persistenceError}
              title="本地数据库"
              variant="warning"
            />
          </View>
        ) : null}

        {lastChatError !== null && lastChatError.phase !== 'aborted' ? (
          <View style={styles.errorBanner}>
            <Banner
              actionLabel={
                lastChatError.phase === 'budget' ? undefined : '去配置'
              }
              message={`${lastChatError.message}${
                lastChatError.settledCostMicroCny > 0
                  ? `（本次失败已按估算结算约 ¥${(
                      lastChatError.settledCostMicroCny / 1_000_000
                    ).toFixed(4)}）`
                  : ''
              }`}
              onAction={
                lastChatError.phase === 'budget'
                  ? undefined
                  : () => {
                      clearChatError();
                      router.push('/providers');
                    }
              }
              title={lastChatError.label}
              variant={
                lastChatError.phase === 'budget' ? 'warning' : 'danger'
              }
            />
          </View>
        ) : null}

        {remoteMode ? (
          <View style={styles.remoteBannerWrap}>
            <RemoteRunBanner
              deviceName={desktopDeviceName}
              onApprove={(approvalId, decision) => {
                void approveRemote(approvalId, decision);
              }}
              onCancel={() => {
                void cancelRemote();
              }}
              onExit={handleExitRemote}
              onRunTurn={() => {
                void runRemoteTurn();
              }}
              phase={remotePhase}
              progress={remoteProgress}
              projectName={remoteProject?.name ?? '远程项目'}
              run={remoteRun}
            />
            {remoteError !== null ? (
              <Banner
                message={remoteError}
                onAction={clearRemoteError}
                actionLabel="关闭"
                title="远程会话"
                variant="danger"
              />
            ) : null}
          </View>
        ) : null}

        {remoteMode ? (
          <RemoteTranscript
            emptyHint={
              remoteSessionId === null
                ? `在「${remoteProject?.name ?? '远程项目'}」里说一句话，电脑上的 Agent 会接着做。`
                : '这一轮还没有输出。'
            }
            liveLines={remoteLiveLines}
            loading={remotePhase === 'loading'}
            turns={remoteTurns}
          />
        ) : !isHydrated ? (
          <LoadingState label="正在加载本地会话…" />
        ) : messages.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.welcomeContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <WelcomeState
              budgetLabel={budgetLabel}
              budgetRatio={budgetRatio}
              jmrPending={jmrPending}
              onSuggestion={handleSuggestion}
              projectName={boundProjectName}
            />
          </ScrollView>
        ) : (
          <ChatList
            jaiTraces={jaiTraces}
            memoryNotes={memoryNotes}
            memoryUsage={showMemorySources === false ? undefined : memoryUsage}
            messages={messages}
            onApproveJai={(requestId) => resolveJaiApproval(requestId, 'approve')}
            onLongPressMessage={handleMessageLongPress}
            onOpenMemory={() => router.push('/jme')}
            onPreviewImage={setPreviewImageUri}
            onRejectJai={(requestId) => resolveJaiApproval(requestId, 'reject')}
            onRetryMessage={(message) => regenerateMessage(message.id)}
            onSaveMemory={(message) => {
              void handleSaveMessageToMemory(message);
            }}
            onStopToolExecution={() => {
              stopGeneration();
              void abortSandboxCommand();
              void stopAgentForegroundService();
            }}
            onToggleSpeak={(message) => {
              void speakMessage(message.id, message.content);
            }}
            sandboxWorkspaceName={activeWorkspaceName}
            speakingMessageId={speakingMessageId}
            toolTraces={toolTraces}
          />
        )}

        {isHydrated ? (
          <CaptureNoticeBar
            notice={
              // Remote turns are never captured into local memory: the desktop owns
              // that conversation, and a capture notice here would promise a write
              // that does not happen.
              remoteMode
                ? null
                : captureNotice !== null &&
              captureNotice.conversationId === currentConversationId
                ? captureNotice
                : null
            }
            onDismiss={clearCaptureNotice}
            onPress={() => router.push('/jme')}
          />
        ) : null}

        {isHydrated && !remoteMode ? (
          <SandboxCodingBar
            enabled={codingModeEnabled}
            healthState={sandboxHealth?.runtimeState}
            isRunning={isGenerating || isSending}
            onAbort={() => {
              stopGeneration();
              void abortSandboxCommand();
              void stopAgentForegroundService();
            }}
            onApprove={(requestId) => {
              resolveJaiApproval(requestId, 'approve');
            }}
            onOpenManager={() => router.push('/sandbox')}
            onOpenWorkspaceSwitcher={() => {
              void loadSandboxWorkspaces();
              setWorkspaceSwitcherOpen(true);
            }}
            onReject={(requestId) => {
              resolveJaiApproval(requestId, 'reject');
            }}
            onToggle={setCodingModeEnabled}
            pendingApproval={
              Object.values(jaiTraces).find((t) => t.pendingApproval !== null)
                ?.pendingApproval ?? null
            }
            workspaceName={activeWorkspaceName}
          />
        ) : null}

        {isHydrated ? (
          <ChatComposer
            attachments={remoteMode ? [] : pendingAttachments}
            bottomInset={insets.bottom}
            isGenerating={remoteMode ? remoteBusy : isGenerating || isSending}
            isRecordingVoice={isRecordingQuickVoice}
            isTranscribingVoice={isTranscribingQuickVoice}
            onChangeText={handleComposerChangeText}
            onOpenAttachmentMenu={remoteMode ? undefined : handleOpenAttachmentMenu}
            onOpenVoiceMode={
              ENABLE_VOICE_FEATURES && !remoteMode
                ? () => setVoiceModeOpen(true)
                : undefined
            }
            onPreviewAttachment={setPreviewImageUri}
            onRemoveAttachment={(id) =>
              setPendingAttachments((prev) => prev.filter((item) => item.id !== id))
            }
            onSend={() => {
              void handleSend();
            }}
            onStop={remoteMode ? () => { void cancelRemote(); } : stopGeneration}
            onVoiceToggle={remoteMode ? undefined : () => { void handleQuickVoiceToggle(); }}
            ref={composerRef}
            value={draft}
          />
        ) : null}
      </KeyboardAvoidingView>
      </Animated.View>

      <ImagePreviewModal
        onClose={() => setPreviewImageUri(null)}
        uri={previewImageUri}
      />

      <MessageActionModal
        message={actionModalMessage}
        onClose={() => setActionModalMessage(null)}
        onCopy={(msg) => {
          void handleCopy(msg);
        }}
        onDelete={handleDeleteMessage}
        onRegenerate={handleRegenerate}
        visible={actionModalMessage !== null}
      />

      <WorkspaceSwitcherModal
        activeWorkspaceId={activeWorkspaceId}
        loading={sandboxLoading}
        onClose={() => setWorkspaceSwitcherOpen(false)}
        onCreateWorkspace={async (name) => {
          await createSandboxWorkspace(name);
        }}
        onDeleteWorkspace={async (id) => {
          await deleteSandboxWorkspace(id);
        }}
        onRenameWorkspace={async (id, newName) => {
          await renameSandboxWorkspace(id, newName);
        }}
        onSelectWorkspace={async (id) => {
          await switchSandboxWorkspace(id);
          setWorkspaceSwitcherOpen(false);
        }}
        visible={workspaceSwitcherOpen}
        workspaces={sandboxWorkspaces}
      />

      <VoiceModeModal
        onClose={() => setVoiceModeOpen(false)}
        visible={voiceModeOpen}
      />

      <ProjectPickerSheet
        currentProjectId={currentConversation?.projectId ?? null}
        currentProjectName={currentConversation?.projectName ?? null}
        error={projectDirectory.error}
        loading={projectDirectory.loading}
        offline={projectDirectory.offline}
        onCancel={() => setProjectPickerOpen(false)}
        onClear={() => {
          if (currentConversation !== undefined) {
            clearConversationProject(currentConversation.id);
          }
          setProjectPickerOpen(false);
        }}
        onReload={() => {
          void projectDirectory.reload();
        }}
        onSelect={(project) => {
          if (currentConversation !== undefined) {
            setConversationProject(currentConversation.id, project);
          }
          setProjectPickerOpen(false);
        }}
        projects={
          projectDirectory.state.status === 'ready'
            ? projectDirectory.state.projects
            : []
        }
        visible={projectPickerOpen}
      />

      <RemoteProjectSheet
        currentProjectId={remoteProject?.project_id ?? null}
        onClose={() => setRemotePickerOpen(false)}
        onOpenMemoryScope={() => {
          setRemotePickerOpen(false);
          setProjectPickerOpen(true);
          void projectDirectory.reload();
        }}
        onSelect={(project) => {
          setRemotePickerOpen(false);
          // 同一个项目里每句话都要发到电脑上，所以这里直接把模式切过去。
          // 进入前先保证配对信息在内存里：热重启后第一帧可能还没 hydrate。
          void (async () => {
            await hydrateDesktopLink();
            await enterRemoteProject(project);
          })();
        }}
        visible={remotePickerOpen}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => setConversationPickerOpen(false)}
        presentationStyle="pageSheet"
        visible={conversationPickerOpen}
      >
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.bgElevated,
              paddingBottom: Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: theme.colors.text }]}>切换会话</Text>
            <Pressable
              accessibilityLabel="关闭会话切换"
              accessibilityRole="button"
              onPress={() => setConversationPickerOpen(false)}
              style={styles.sheetClose}
            >
              <Text style={[styles.sheetCloseText, { color: theme.colors.text }]}>完成</Text>
            </Pressable>
          </View>
          <TextInput
            accessibilityLabel="搜索历史会话"
            onChangeText={setConversationQuery}
            placeholder="搜索会话或消息内容"
            placeholderTextColor={theme.colors.textTertiary}
            style={[styles.searchInput, { color: theme.colors.text, backgroundColor: theme.colors.controlBg }]}
            value={conversationQuery}
          />
          {/*
            JME-MEMORY-CONTEXT-01：会话级记忆开关从顶部移入会话菜单，
            保持顶部只有标题与项目胶囊。
          */}
          {currentConversation !== undefined ? (
            <Pressable
              accessibilityLabel={
                currentConversation.memoryMode === 'off'
                  ? '本会话未使用长期记忆，点击开启'
                  : '本会话使用长期记忆，点击关闭'
              }
              accessibilityRole="switch"
              accessibilityState={{ checked: currentConversation.memoryMode !== 'off' }}
              onPress={() =>
                setConversationMemoryMode(
                  currentConversation.id,
                  currentConversation.memoryMode === 'off' ? 'normal' : 'off',
                )
              }
              style={[
                styles.memoryToggleRow,
                { borderBottomColor: theme.colors.separator },
              ]}
              testID="conversation-memory-toggle"
            >
              <Text
                style={[styles.pickerRowDetail, { color: theme.colors.textSecondary }]}
              >
                记忆上下文
              </Text>
              <Text
                style={[styles.pickerRowTitle, { color: theme.colors.text }]}
              >
                {currentConversation.memoryMode === 'off' ? '已关闭' : '已开启'}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              createConversation();
              setConversationPickerOpen(false);
              setDraft('');
            }}
            style={[styles.primaryAction, { backgroundColor: theme.colors.primaryFill }]}
          >
            <Text style={[styles.primaryActionText, { color: theme.colors.primaryFillText }]}>＋ 新建会话</Text>
          </Pressable>
          <FlatList
            data={matchedConversations}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>没有匹配的会话</Text>
            }
            renderItem={({ item }) => {
              const last = messagesByConversation[item.id]?.at(-1);
              const selected = item.id === currentConversationId;
              return (
                <View
                  style={[
                    styles.pickerRow,
                    { borderBottomColor: theme.colors.separator },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => selectConversation(item.id)}
                    style={styles.pickerRowPress}
                  >
                    <View style={styles.pickerRowMain}>
                      <Text numberOfLines={1} style={[styles.pickerRowTitle, { color: theme.colors.text }]}>
                        {selected ? '✓ ' : ''}{item.title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.pickerRowDetail, { color: theme.colors.textSecondary }]}>
                        {last?.content.replace(/\s+/g, ' ').trim() || '空会话'}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[styles.pickerRowDetail, { color: theme.colors.textSecondary }]}
                    >
                      {item.modelId !== null ? '指定模型' : '默认模型'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`删除会话 ${item.title}`}
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={() => {
                      Alert.alert(
                        '删除会话？',
                        `“${item.title}”及其所有消息将被删除，且无法恢复。`,
                        [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '删除',
                            style: 'destructive',
                            onPress: () => handleDeleteConversation(item.id),
                          },
                        ],
                      );
                    }}
                    style={({ pressed }) => [
                      styles.pickerDeleteBtn,
                      pressed && { opacity: 0.6 },
                    ]}
                    testID={`picker-conv-delete-${item.id}`}
                  >
                    <Text
                      style={[
                        styles.pickerDeleteText,
                        { color: theme.colors.textTertiary },
                      ]}
                    >
                      删除
                    </Text>
                  </Pressable>
                </View>
              );
            }}
            style={styles.sheetList}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => { setConversationPickerOpen(false); router.push('/settings'); }}
            style={[styles.secondaryAction, { borderTopColor: theme.colors.separator }]}
          >
            <Text style={[styles.secondaryActionText, { color: theme.colors.textSecondary }]}>设置</Text>
          </Pressable>
        </View>
      </Modal>
      {!standalone ? (
        <View
          {...edgeSwipeResponder.panHandlers}
          pointerEvents="box-only"
          style={styles.edgeSwipeZone}
        />
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (modelPopoverOpen) {
            setModelPopoverOpen(false);
          } else {
            closeModelMenu();
          }
        }}
        transparent
        visible={modelMenuOpen}
      >
        <Pressable
          onPress={() => {
            if (modelPopoverOpen) {
              setModelPopoverOpen(false);
            } else {
              closeModelMenu();
            }
          }}
          style={[styles.modelMenuBackdrop, { backgroundColor: theme.colors.overlay }]}
        >
          {modelPopoverOpen ? (
            <Animated.View
              style={[
                styles.modelPopoverWrap,
                {
                  opacity: popoverOpacity,
                  transform: [{ scale: popoverScale }],
                },
              ]}
            >
              <Pressable
                onPress={(e) => e.stopPropagation()}
                style={[
                  styles.modelPopoverCard,
                  theme.cardShadow,
                  {
                    backgroundColor: theme.colors.bgElevated,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
                testID="model-switch-popover"
              >
                <ScrollView
                  showsVerticalScrollIndicator
                  style={styles.modelPopoverScroll}
                >
                  {availableModels.length === 0 ? (
                    <View style={styles.modelPopoverEmpty}>
                      <Text
                        style={[
                          styles.modelPopoverEmptyText,
                          { color: theme.colors.textSecondary },
                        ]}
                      >
                        暂无已启用的模型，请先去配置服务商。
                      </Text>
                    </View>
                  ) : (
                    availableModels.map(
                      ({ model, providerName, capLabel }, index) => {
                        const isSelected = selection?.modelId === model.id;
                        return (
                          <Pressable
                            accessibilityLabel={`${model.displayName}，${providerName}`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            key={model.id}
                            onPress={() => handleSelectPopoverModel(model)}
                            style={({ pressed }) => [
                              styles.modelPopoverItem,
                              isSelected && {
                                backgroundColor: theme.colors.controlBg,
                              },
                              pressed && { opacity: 0.72 },
                              index < availableModels.length - 1 && {
                                borderBottomColor: theme.colors.separator,
                                borderBottomWidth: StyleSheet.hairlineWidth,
                              },
                            ]}
                            testID={`popover-model-item-${model.id}`}
                          >
                            <View style={styles.modelPopoverCheckCol}>
                              {isSelected ? (
                                <Text
                                  style={[
                                    styles.modelPopoverCheck,
                                    { color: theme.colors.accent },
                                  ]}
                                >
                                  ✓
                                </Text>
                              ) : null}
                            </View>
                            <View style={styles.modelPopoverTextCol}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.modelPopoverTitle,
                                  { color: theme.colors.text },
                                ]}
                              >
                                {model.displayName}
                              </Text>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.modelPopoverSub,
                                  { color: theme.colors.textSecondary },
                                ]}
                              >
                                {`${providerName}${capLabel}`}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      },
                    )
                  )}
                </ScrollView>

                <Pressable
                  accessibilityRole="button"
                  onPress={openModelPicker}
                  style={({ pressed }) => [
                    styles.modelPopoverFooter,
                    { borderTopColor: theme.colors.separator },
                    pressed && { opacity: 0.65 },
                  ]}
                  testID="popover-manage-providers"
                >
                  <Text
                    style={[
                      styles.modelPopoverFooterText,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    管理服务商与模型 ›
                  </Text>
                </Pressable>
              </Pressable>
            </Animated.View>
          ) : null}

          <FadeSlideIn
            duration={reduceMotion ? 0 : 180}
            offset={reduceMotion ? 0 : 16}
            style={[
              styles.modelMenuSheetWrap,
              { paddingBottom: Math.max(insets.bottom + spacing.sm, spacing.xl) },
            ]}
          >
            <Pressable
              onPress={() => {}}
              style={[
                styles.modelMenuSheet,
                {
                  backgroundColor: theme.colors.bgElevated,
                  borderColor: theme.colors.cardBorder,
                },
              ]}
              testID="model-menu-sheet"
            >
              <View style={styles.modelMenuTopRow}>
                <View
                  style={[
                    styles.modelMenuGrabber,
                    { backgroundColor: theme.colors.separator },
                  ]}
                />
                <Pressable
                  accessibilityLabel="关闭模型设置"
                  accessibilityRole="button"
                  onPress={closeModelMenu}
                  style={styles.modelMenuCloseButton}
                >
                  <Text style={[styles.modelMenuCloseText, { color: theme.colors.textSecondary }]}>
                    ✕
                  </Text>
                </Pressable>
              </View>
              <Text style={[styles.modelMenuSectionLabel, { color: theme.colors.textSecondary }]}>
                当前模型
              </Text>
              <ScalePressable
                accessibilityLabel="去选择或切换模型"
                accessibilityRole="button"
                accessibilityState={{ expanded: modelPopoverOpen }}
                onPress={toggleModelPopover}
                style={[
                  styles.modelMenuSelectRow,
                  {
                    backgroundColor: theme.colors.controlBg,
                    borderColor: modelPopoverOpen
                      ? theme.colors.accent
                      : theme.colors.cardBorder,
                  },
                ]}
                testID="model-menu-open-picker"
              >
                <Text numberOfLines={1} style={[styles.modelMenuValue, { color: theme.colors.text }]}>
                  {selection?.modelName ?? '未选择模型（点击配置）'}
                </Text>
                <Text style={[styles.modelMenuAction, { color: theme.colors.textSecondary }]}>
                  {modelPopoverOpen ? '收起 ⌄' : '切换 ›'}
                </Text>
              </ScalePressable>

              {visibleReasoningOptions.length > 0 ? (
                <>
              <Text
                style={[
                  styles.modelMenuSectionLabel,
                  { color: theme.colors.textSecondary, marginTop: spacing.md },
                ]}
              >
                思考档位
              </Text>
              <View style={styles.effortRow}>
                {visibleReasoningOptions.map((option) => {
                  const active = reasoningEffort === option.value;
                  return (
                    <ScalePressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      key={option.value}
                      onPress={() => setReasoningEffort(option.value)}
                      style={[
                        styles.effortPill,
                        {
                          backgroundColor: active
                            ? theme.colors.primaryFill
                            : theme.colors.controlBg,
                          borderColor: active
                            ? theme.colors.primaryFill
                            : theme.colors.cardBorder,
                        },
                      ]}
                      testID={`reasoning-option-${option.value}`}
                    >
                      <Text
                        style={[
                          styles.effortPillText,
                          {
                            color: active
                              ? theme.colors.primaryFillText
                              : theme.colors.text,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </ScalePressable>
                  );
                })}
              </View>
                </>
              ) : null}
            </Pressable>
          </FadeSlideIn>
        </Pressable>
      </Modal>

      <AppDrawer
        conversations={conversations}
        currentConversationId={currentConversationId}
        onClose={() => setDrawerOpen(false)}
        onDeleteConversation={handleDeleteConversation}
        onNavigate={handleDrawerNavigate}
        onNewConversation={() => {
          createConversation();
          setDraft('');
        }}
        onSelectConversation={selectConversation}
        onTogglePin={togglePinConversation}
        pinnedIds={pinnedConversationIds}
        progress={drawerProgress}
        userInitial={userInitial}
        visible={drawerOpen}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  edgeSwipeZone: {
    bottom: 80,
    left: 0,
    position: 'absolute',
    top: 112,
    width: 14,
    zIndex: 20,
  },
  flex: {
    flex: 1,
  },
  memoryToggleRow: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  welcomeContent: {
    flexGrow: 1,
  },
  remoteBannerWrap: {
    gap: spacing.xs,
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.page,
    paddingTop: 0,
  },
  errorBanner: {
    paddingHorizontal: spacing.page,
    paddingTop: spacing.sm,
  },
  sheet: {
    flex: 1,
    paddingTop: spacing.lg,
  },
  sheetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.page,
  },
  sheetTitle: {
    ...typography.title2,
    fontWeight: '700',
  },
  sheetClose: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing.xs,
    position: 'absolute',
    right: spacing.page,
  },
  sheetCloseText: {
    ...typography.body,
    fontWeight: '600',
  },
  searchInput: {
    ...typography.body,
    borderRadius: 12,
    marginHorizontal: spacing.page,
    marginTop: spacing.md,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  primaryAction: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    marginHorizontal: spacing.page,
    marginTop: spacing.md,
    minHeight: 46,
  },
  primaryActionText: {
    ...typography.body,
    fontWeight: '600',
  },
  secondaryAction: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  secondaryActionText: {
    ...typography.subheadline,
    fontWeight: '500',
  },
  sheetList: {
    flex: 1,
    marginTop: spacing.sm,
  },
  pickerRow: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 64,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  pickerRowPress: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    minWidth: 0,
  },
  pickerDeleteBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: spacing.sm,
  },
  pickerDeleteText: {
    ...typography.footnote,
    fontWeight: '500',
  },
  pickerRowMain: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  pickerRowTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  pickerRowDetail: {
    ...typography.footnote,
  },
  emptyText: {
    ...typography.body,
    padding: spacing.xl,
    textAlign: 'center',
  },
  modelMenuBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modelPopoverWrap: {
    alignItems: 'center',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  modelPopoverCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    width: '82%',
  },
  modelPopoverScroll: {
    maxHeight: 340,
  },
  modelPopoverItem: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modelPopoverCheckCol: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
    width: 24,
  },
  modelPopoverCheck: {
    fontSize: 16,
    fontWeight: '700',
  },
  modelPopoverTextCol: {
    flex: 1,
    minWidth: 0,
  },
  modelPopoverTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  modelPopoverSub: {
    ...typography.caption,
    marginTop: 2,
  },
  modelPopoverEmpty: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  modelPopoverEmptyText: {
    ...typography.footnote,
    textAlign: 'center',
  },
  modelPopoverFooter: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  modelPopoverFooterText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  modelMenuSheetWrap: {
    paddingHorizontal: spacing.md,
  },
  modelMenuSheet: {
    borderRadius: radii.large,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    paddingTop: spacing.sm,
  },
  modelMenuTopRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
    minHeight: 32,
  },
  modelMenuGrabber: {
    borderRadius: 2,
    height: 4,
    width: 36,
  },
  modelMenuCloseButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    position: 'absolute',
    right: -spacing.sm,
    width: 44,
  },
  modelMenuCloseText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  modelMenuSectionLabel: {
    ...typography.caption,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  modelMenuSelectRow: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: spacing.md,
  },
  modelMenuValue: {
    ...typography.subheadline,
    flex: 1,
    fontWeight: '600',
  },
  modelMenuAction: {
    ...typography.footnote,
    marginLeft: spacing.sm,
  },
  effortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  effortPill: {
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  effortPillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
});
