import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChatAttachmentInput,
  ChatMessage,
  ChatSessionDetail,
  ChatSessionSummary,
  ChatStep,
  CloudModel,
  CloudStatus,
  CodexStatus,
  ModelEntry,
  SandboxMode,
  WorkspaceSetting,
} from "../api/types";
import { useApp } from "../context";
import CodexWorkbench from "../components/CodexWorkbench";
import { Banner, MonochromeSelect, type SelectOption } from "../components/ui";
import MarkdownContent from "../components/viz/MarkdownContent";
import type { SettingsTab } from "./SettingsPage";

// 软开关：暂时下线 PC 端语音转文字 (STT) 与语音朗读 (TTS) 入口，保留底层实现
const ENABLE_VOICE_FEATURES = false;

interface PendingChatApproval {
  run_id: string;
  approval_id: string;
  tool: string;
  permission: string;
  summary: string;
  args: Record<string, unknown>;
  isCodex?: boolean;
}

const SANDBOX_OPTIONS: { value: SandboxMode; label: string; hint: string }[] = [
  { value: "read-only", label: "只读", hint: "禁止写入文件" },
  { value: "workspace-write", label: "工作区可写", hint: "默认安全模式" },
  { value: "danger-full-access", label: "完全访问", hint: "谨慎使用" },
];

const SUGGESTIONS = [
  "总结我最近的 JME 记忆和待办事项",
  "查看近 30 天 CC Switch 用量与预算状态",
  "用表格对比一下常见后端异步架构方案",
];

const EFFORT_OPTIONS: SelectOption[] = [
  { value: "minimal", label: "极简思考" },
  { value: "low", label: "轻量思考" },
  { value: "medium", label: "均衡思考" },
  { value: "high", label: "深度思考" },
  { value: "xhigh", label: "极限思考" },
];

const WEB_MODE_OPTIONS: SelectOption[] = [
  { value: "auto", label: "联网 · 自动" },
  { value: "force", label: "联网 · 强制" },
  { value: "off", label: "联网 · 关闭" },
];

export default function ChatPage({
  theme = "dark",
  cloudStatus = null,
  onOpenCloudAuth,
  onOpenSettingsTab,
  onCloudChanged,
}: {
  theme?: "dark" | "light";
  cloudStatus?: CloudStatus | null;
  onOpenCloudAuth?: () => void;
  onOpenSettingsTab?: (tab: SettingsTab) => void;
  onCloudChanged?: () => void;
}) {
  const { client, notify } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ChatSessionDetail | null>(null);

  const [models, setModels] = useState<ModelEntry[]>([]);
  const [cloudModels, setCloudModels] = useState<CloudModel[]>([]);
  const [modelId, setModelId] = useState("");
  const [effort, setEffort] = useState("medium");
  const [webMode, setWebMode] = useState("auto");
  const [sandboxMode, setSandboxMode] = useState<SandboxMode>("workspace-write");
  const [agentMode, setAgentMode] = useState(false);
  const [codexStatus, setCodexStatus] = useState<CodexStatus | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSetting[]>([]);
  const [selectedWorkspace, setSelectedWorkspace] = useState("");
  const [codexDiff, setCodexDiff] = useState("");
  const [codexThreadId, setCodexThreadId] = useState<string | null>(null);
  const [insufficientCreditsMsg, setInsufficientCreditsMsg] = useState<string | null>(null);

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachmentInput[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [streamRunId, setStreamRunId] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");
  const [streamSteps, setStreamSteps] = useState<ChatStep[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingChatApproval | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [listening, setListening] = useState(false);

  const abortRef = useRef<(() => void) | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const loadSessions = useCallback(
    async (query = searchQ) => {
      try {
        const res = await client.chatSessions(query, 60);
        setSessions(res.sessions);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify, searchQ],
  );

  useEffect(() => {
    void loadSessions(searchQ);
  }, [loadSessions, searchQ]);

  const refreshCloudModels = useCallback(() => {
    client
      .cloudModels()
      .then((res) => {
        setCloudModels(res.models || []);
      })
      .catch(() => {});
  }, [client]);

  useEffect(() => {
    client
      .providers()
      .then((res) => {
        const allModels: ModelEntry[] = [];
        for (const p of res.providers) {
          if (!p.enabled) continue;
          for (const m of p.models) {
            if (m.enabled) allModels.push(m);
          }
        }
        setModels(allModels);
      })
      .catch(() => {});

    refreshCloudModels();

    client
      .settings()
      .then((cfg) => {
        if (cfg.jai_default_model_id) setModelId(cfg.jai_default_model_id);
        if (cfg.jai_reasoning_effort) setEffort(cfg.jai_reasoning_effort);
        if (cfg.jai_web_search_mode) setWebMode(cfg.jai_web_search_mode);
        const wsList = cfg.allowed_workspaces || [];
        setWorkspaces(wsList);
        if (wsList.length > 0) setSelectedWorkspace((prev) => prev || wsList[0].path);
      })
      .catch(() => {});

    client
      .codexStatus()
      .then((st) => setCodexStatus(st))
      .catch(() => {});
  }, [client, refreshCloudModels]);

  useEffect(() => {
    refreshCloudModels();
  }, [cloudStatus?.logged_in, cloudStatus?.cloud_base_url, refreshCloudModels]);

  useEffect(() => {
    const onCloudUpdated = () => refreshCloudModels();
    window.addEventListener("jarvis:cloud-updated", onCloudUpdated);
    return () => window.removeEventListener("jarvis:cloud-updated", onCloudUpdated);
  }, [refreshCloudModels]);

  useEffect(() => {
    if (!cloudStatus?.logged_in || cloudModels.length === 0) return;
    const hasLocalSelected = Boolean(modelId && models.some((m) => m.id === modelId));
    const hasCloudSelected = Boolean(
      modelId.startsWith("cloud:") && cloudModels.some((cm) => `cloud:${cm.id}` === modelId),
    );
    if (!hasLocalSelected && !hasCloudSelected) {
      setModelId(`cloud:${cloudModels[0].id}`);
    }
  }, [cloudModels, cloudStatus?.logged_in, modelId, models]);

  useEffect(() => {
    const onFocusChat = () => {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    };
    window.addEventListener("jarvis:focus-chat", onFocusChat);
    return () => window.removeEventListener("jarvis:focus-chat", onFocusChat);
  }, []);

  const loadSessionDetail = useCallback(
    async (sid: string) => {
      try {
        const res = await client.chatSession(sid);
        setActiveSession(res.session);
        if (res.session.model_id) setModelId(res.session.model_id);
        if (res.session.reasoning_effort) setEffort(res.session.reasoning_effort);
        if (res.session.web_search_mode) setWebMode(res.session.web_search_mode);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify],
  );

  useEffect(() => {
    if (!activeId) {
      setActiveSession(null);
      return;
    }
    void loadSessionDetail(activeId);
  }, [activeId, loadSessionDetail]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeSession?.messages.length, streamText, streamSteps.length, pendingApproval]);

  const modelOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: "", label: "自动选择模型" }];
    if (cloudModels.length > 0) {
      for (const cm of cloudModels) {
        opts.push({
          value: `cloud:${cm.id}`,
          label: `Jarvis 云端额度 · ${cm.display_name}`,
          hint: `${cm.credits_per_1k_input} 积分/千字`,
        });
      }
    }
    for (const m of models) {
      opts.push({
        value: m.id,
        label: `本地自带 Key · ${m.display_name || m.model_id}`,
        hint: m.provider_id,
      });
    }
    return opts;
  }, [cloudModels, models]);

  const startNewChat = useCallback(() => {
    abortRef.current?.();
    setStreaming(false);
    setStreamRunId(null);
    setStreamText("");
    setStreamSteps([]);
    setPendingApproval(null);
    setActiveId(null);
    setActiveSession(null);
    setAttachments([]);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  }, []);

  const speakText = useCallback((msgId: string, text: string) => {
    if (!ENABLE_VOICE_FEATURES) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      notify("error", "当前浏览器内核不支持语音朗读");
      return;
    }
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = text.replace(/```[\s\S]*?```/g, " 代码或可视化卡片 ").trim();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = "zh-CN";
    utter.onend = () => setSpeakingMsgId(null);
    utter.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utter);
  }, [notify, speakingMsgId]);

  const saveToJme = useCallback(
    async (msg: ChatMessage) => {
      try {
        await client.jmeCreate({
          memory_type: "EPISODIC",
          content: msg.content,
          summary: msg.content.slice(0, 80),
          importance: 6.5,
        });
        notify("ok", "已脱敏存入 JME 记忆库");
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify],
  );

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).slice(0, 6);
      const next: ChatAttachmentInput[] = [];
      for (const file of list) {
        if (file.size > 4 * 1024 * 1024) {
          notify("error", `${file.name} 超过 4MB 上限`);
          continue;
        }
        if (file.type.startsWith("image/")) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.readAsDataURL(file);
          });
          if (dataUrl) next.push({ kind: "image", name: file.name, content: dataUrl });
        } else {
          const isPdf = file.name.toLowerCase().endsWith(".pdf");
          if (isPdf) {
            const dataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ""));
              reader.readAsDataURL(file);
            });
            next.push({ kind: "document", name: file.name, content: dataUrl, is_base64: true });
          } else {
            const text = await file.text();
            next.push({ kind: "document", name: file.name, content: text.slice(0, 20000) });
          }
        }
      }
      if (next.length) setAttachments((prev) => [...prev, ...next].slice(0, 6));
    },
    [notify],
  );

  const toggleMic = useCallback(() => {
    if (!ENABLE_VOICE_FEATURES) return;
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      notify("info", "当前内核不支持原生语音识别，可直接输入或粘贴文字");
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    try {
      const rec = new (SpeechRec as new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      })();
      rec.lang = "zh-CN";
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || "";
        if (transcript) setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }, [listening, notify]);

  const sendMessage = useCallback(
    (overrideText?: string) => {
      const text = (overrideText ?? draft).trim();
      if ((!text && attachments.length === 0) || streaming) return;

      const userTempMsg: ChatMessage = {
        id: `temp_${Date.now()}`,
        role: "user",
        content: text || `[${attachments.length} 个附件]`,
        attachments: attachments.map((a) => ({ kind: a.kind, name: a.name })),
        created_at: new Date().toISOString(),
      };

      setActiveSession((prev) =>
        prev
          ? { ...prev, messages: [...prev.messages, userTempMsg] }
          : {
              session_id: activeId ?? "pending",
              title: text.slice(0, 32) || "新对话",
              pinned: false,
              model_id: modelId,
              reasoning_effort: effort,
              web_search_mode: webMode,
              messages: [userTempMsg],
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
      );

      if (!overrideText) setDraft("");
      const sentAtts = [...attachments];
      setAttachments([]);
      setStreaming(true);
      setStreamText("");
      setStreamSteps([]);
      setCodexDiff("");
      setPendingApproval(null);
      setInsufficientCreditsMsg(null);

      let collectedText = "";
      let resolvedSid = activeId;

      if (agentMode) {
        if (!selectedWorkspace) {
          notify("error", "请先在「设置 / 工作台」添加并选择一个白名单工作区");
          setStreaming(false);
          return;
        }
        abortRef.current = client.streamCodexTurn(
          {
            workspace_path: selectedWorkspace,
            message: text,
            sandbox_mode: sandboxMode,
            approval_policy: "on-request",
            model_id: modelId || undefined,
            thread_id: codexThreadId || undefined,
          },
          {
            onEvent: ({ type, data }) => {
              if (type === "session") {
                if (data.run_id) setStreamRunId(String(data.run_id));
              } else if (type === "tool_call") {
                const phase = String(data.phase || "tool");
                const item = (data.item as Record<string, unknown>) || {};
                const title = String(item.type || item.name || phase);
                const sid = String(item.id || `${phase}_${Date.now()}`);
                setStreamSteps((prev) => [
                  ...prev.slice(-19),
                  { id: sid, title: `Codex · ${title}`, status: phase === "item/completed" ? "done" : "running" },
                ]);
              } else if (type === "diff") {
                setCodexDiff(String(data.diff || ""));
              } else if (type === "approval_required") {
                setPendingApproval({
                  run_id: String(data.run_id || ""),
                  approval_id: String(data.approval_id || ""),
                  tool: String(data.method || "codex_approval"),
                  permission: "L2",
                  summary: String(data.summary || "Codex 请求人工审批"),
                  args: (data.params as Record<string, unknown>) || {},
                  isCodex: true,
                });
              } else if (type === "delta") {
                collectedText += String(data.text || "");
                setStreamText(collectedText);
              } else if (type === "done") {
                if (data.thread_id) setCodexThreadId(String(data.thread_id));
                setStreaming(false);
                setStreamRunId(null);
                setPendingApproval(null);
                const assistantMsg: ChatMessage = {
                  id: `cdx_${Date.now()}`,
                  role: "assistant",
                  content: collectedText || (data.interrupted ? "已中止本轮执行。" : "已完成。"),
                  created_at: new Date().toISOString(),
                };
                setActiveSession((prev) =>
                  prev ? { ...prev, messages: [...prev.messages, assistantMsg] } : prev,
                );
                setStreamText("");
              } else if (type === "error") {
                notify("error", String(data.message || "Codex 引擎执行失败"));
                setStreaming(false);
                setStreamRunId(null);
                setPendingApproval(null);
              }
            },
            onDone: () => setStreaming(false),
            onError: (err) => {
              notify("error", err.message);
              setStreaming(false);
              setStreamRunId(null);
              setPendingApproval(null);
            },
          },
        );
        return;
      }

      abortRef.current = client.streamChatSend(
        {
          session_id: activeId ?? undefined,
          message: text,
          model_id: modelId || undefined,
          reasoning_effort: effort,
          web_search_mode: webMode,
          attachments: sentAtts,
          sandbox_mode: sandboxMode,
        },
        {
          onEvent: ({ type, data }) => {
            if (type === "session") {
              const sid = String(data.session_id || "");
              const rid = String(data.run_id || "");
              if (sid) {
                resolvedSid = sid;
                setActiveId(sid);
              }
              if (rid) setStreamRunId(rid);
            } else if (type === "route" || type === "step") {
              const step = data.step as ChatStep | undefined;
              if (step) {
                setStreamSteps((prev) => {
                  const idx = prev.findIndex((s) => s.id === step.id);
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = step;
                    return copy;
                  }
                  return [...prev, step];
                });
              }
            } else if (type === "approval_required") {
              setPendingApproval({
                run_id: String(data.run_id || ""),
                approval_id: String(data.approval_id || ""),
                tool: String(data.tool || ""),
                permission: String(data.permission || "L2"),
                summary: String(data.summary || "需要人工审批"),
                args: (data.args as Record<string, unknown>) || {},
                isCodex: false,
              });
            } else if (type === "delta") {
              const chunk = String(data.text || "");
              collectedText += chunk;
              setStreamText(collectedText);
            } else if (type === "done") {
              const sid = String(data.session_id || resolvedSid || "");
              setStreaming(false);
              setStreamRunId(null);
              setPendingApproval(null);
              if (sid) {
                void loadSessionDetail(sid);
                void loadSessions(searchQ);
              }
              if (modelId.startsWith("cloud:") || data.cloud_balance_credits !== undefined) {
                onCloudChanged?.();
                window.dispatchEvent(new Event("jarvis:cloud-updated"));
              }
              if (ENABLE_VOICE_FEATURES && autoSpeak && collectedText) {
                speakText("latest", collectedText);
              }
            } else if (type === "error") {
              const code = String(data.code || "");
              const msg = String(data.message || "对话执行失败");
              if (code === "insufficient_credits") {
                setInsufficientCreditsMsg(msg);
              } else {
                notify("error", msg);
              }
              setStreaming(false);
              setStreamRunId(null);
              setPendingApproval(null);
            }
          },
          onDone: () => {
            setStreaming(false);
          },
          onError: (err) => {
            notify("error", err.message);
            setStreaming(false);
            setStreamRunId(null);
            setPendingApproval(null);
          },
        },
      );
    },
    [
      activeId,
      agentMode,
      attachments,
      autoSpeak,
      client,
      codexThreadId,
      draft,
      effort,
      loadSessionDetail,
      loadSessions,
      modelId,
      notify,
      onCloudChanged,
      searchQ,
      sandboxMode,
      selectedWorkspace,
      speakText,
      streaming,
      webMode,
    ],
  );

  const handleApproval = useCallback(
    async (decision: "approve" | "reject") => {
      if (!pendingApproval) return;
      try {
        if (pendingApproval.isCodex) {
          await client.approveCodexTurn(
            pendingApproval.run_id,
            pendingApproval.approval_id,
            decision === "approve" ? "approve" : "decline",
          );
        } else {
          await client.approveChatRun(pendingApproval.run_id, pendingApproval.approval_id, decision);
        }
        setPendingApproval(null);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify, pendingApproval],
  );

  const handleStop = useCallback(async () => {
    if (streamRunId) {
      if (agentMode || streamRunId.startsWith("cdx_")) {
        try {
          await client.interruptCodexTurn(streamRunId);
        } catch {
          /* ignore */
        }
      } else {
        try {
          await client.abortPluginRun(streamRunId);
        } catch {
          try {
            await client.cancelChatRun(streamRunId);
          } catch {
            /* ignore */
          }
        }
      }
    }
    abortRef.current?.();
    setStreaming(false);
    setStreamRunId(null);
    setPendingApproval(null);
  }, [agentMode, client, streamRunId]);

  const handleRenameSession = useCallback(
    async (item: ChatSessionSummary) => {
      const next = window.prompt("重命名对话", item.title);
      if (!next || !next.trim()) return;
      try {
        await client.updateChatSession(item.session_id, { title: next.trim() });
        void loadSessions(searchQ);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, loadSessions, notify, searchQ],
  );

  const handleTogglePin = useCallback(
    async (item: ChatSessionSummary) => {
      try {
        await client.updateChatSession(item.session_id, { pinned: !item.pinned });
        void loadSessions(searchQ);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, loadSessions, notify, searchQ],
  );

  const handleDeleteSession = useCallback(
    async (sid: string) => {
      try {
        await client.deleteChatSession(sid);
        if (activeId === sid) startNewChat();
        void loadSessions(searchQ);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [activeId, client, loadSessions, notify, searchQ, startNewChat],
  );

  const messages = activeSession?.messages ?? [];

  if (agentMode) {
    return (
      <CodexWorkbench
        theme={theme}
        workspaces={workspaces}
        selectedWorkspace={selectedWorkspace}
        onSelectWorkspace={setSelectedWorkspace}
        sandboxMode={sandboxMode}
        onChangeSandboxMode={setSandboxMode}
        modelId={modelId}
        modelOptions={modelOptions}
        onChangeModelId={setModelId}
        effort={effort}
        effortOptions={EFFORT_OPTIONS}
        onChangeEffort={setEffort}
        codexStatus={codexStatus}
        onExitAgentMode={() => setAgentMode(false)}
      />
    );
  }

  return (
    <div
      className={`chat-layout ${sidebarOpen ? "" : "is-collapsed"} ${isDragging ? "is-dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length) {
          void handleFiles(e.dataTransfer.files);
        }
      }}
    >
      {sidebarOpen && (
        <aside className="chat-sessions-pane">
          <div className="chat-sessions-head">
            <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={startNewChat}>
              + 新建对话
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSidebarOpen(false)}
              title="折叠会话列表"
            >
              ‹
            </button>
          </div>
          <input
            type="search"
            className="chat-search-input"
            placeholder="搜索历史对话…"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <div className="chat-sessions-list">
            {sessions.map((s) => (
              <div
                key={s.session_id}
                className={`chat-session-item ${s.session_id === activeId ? "is-active" : ""}`}
                onClick={() => setActiveId(s.session_id)}
              >
                <div className="chat-session-title">
                  {s.pinned && <span className="chat-pin-dot" title="已置顶">●</span>}
                  <span>{s.title}</span>
                </div>
                <div className="chat-session-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn-icon-xs"
                    title={s.pinned ? "取消置顶" : "置顶"}
                    onClick={() => void handleTogglePin(s)}
                  >
                    {s.pinned ? "★" : "☆"}
                  </button>
                  <button
                    type="button"
                    className="btn-icon-xs"
                    title="重命名"
                    onClick={() => void handleRenameSession(s)}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="btn-icon-xs"
                    title="删除"
                    onClick={() => void handleDeleteSession(s.session_id)}
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
            {sessions.length === 0 && <div className="chat-sessions-empty">暂无历史对话</div>}
          </div>
        </aside>
      )}

      <section className="chat-stage">
        <header className="chat-top-bar">
          {!sidebarOpen && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSidebarOpen(true)}
              title="展开会话列表"
            >
              ☰ 对话列表
            </button>
          )}
          <div className="chat-capsules">
            <MonochromeSelect
              compact
              value={modelId}
              options={modelOptions}
              onChange={(v) => {
                setModelId(v);
                if (activeId) void client.updateChatSession(activeId, { model_id: v });
              }}
              ariaLabel="选择对话模型"
            />
            <MonochromeSelect
              compact
              value={effort}
              options={EFFORT_OPTIONS}
              onChange={(v) => {
                setEffort(v);
                if (activeId) void client.updateChatSession(activeId, { reasoning_effort: v });
              }}
              ariaLabel="思考档位"
            />
            <MonochromeSelect
              compact
              value={webMode}
              options={WEB_MODE_OPTIONS}
              onChange={(v) => {
                setWebMode(v);
                if (activeId) void client.updateChatSession(activeId, { web_search_mode: v });
              }}
              ariaLabel="联网策略"
            />
            <button
              type="button"
              className={`sandbox-pill ${agentMode ? "is-active" : ""}`}
              title="Jarvis Agent 引擎（Powered by OpenAI Codex Open-Source Core）"
              onClick={() => setAgentMode((v) => !v)}
            >
              {agentMode ? "Agent 模式 · Codex" : "Agent 模式"}
            </button>
          </div>
          <div style={{ width: 64 }} />
        </header>

        <div ref={scrollRef} className="chat-scroll">
          {messages.length === 0 && !streaming ? (
            <div className="chat-empty-state">
              <div className="chat-empty-mark">J</div>
              <h2>Jarvis 智能中枢</h2>
              <p>支持本地记忆检索、CC Switch 成本分析、实时联网与双引擎可视化卡片</p>
              {models.length === 0 && !cloudStatus?.logged_in && (
                <div className="row" style={{ gap: 10, justifyContent: "center", marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenCloudAuth?.()}
                  >
                    登录领免费额度直接开聊
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenSettingsTab?.("models")}
                  >
                    去配置本地 Key
                  </button>
                </div>
              )}
              <div className="chat-suggestions">
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="chat-suggestion-pill"
                    onClick={() => sendMessage(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="chat-thread">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="chat-msg-user-wrap">
                    <div className="chat-msg-user">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="chat-att-chips">
                          {msg.attachments.map((att, idx) => (
                            <span key={idx} className="chat-att-chip">
                              {att.kind === "image" ? "图" : "文"} · {att.name}
                            </span>
                          ))}
                        </div>
                      )}
                      <div>{msg.content}</div>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="chat-msg-ai">
                    {msg.steps && msg.steps.length > 0 && (
                      <div className="jai-trace-card">
                        <button
                          type="button"
                          className="jai-trace-toggle"
                          onClick={() =>
                            setExpandedSteps((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                        >
                          <span>JAI 执行轨迹 · {msg.steps.length} 步</span>
                          <span>{expandedSteps[msg.id] ? "收起" : "展开"}</span>
                        </button>
                        {expandedSteps[msg.id] && (
                          <div className="jai-trace-list">
                            {msg.steps.map((st) => (
                              <div key={st.id} className="jai-trace-item">
                                <div className="jai-trace-row">
                                  <span className="jai-trace-dot" />
                                  <span>{st.title}</span>
                                  {typeof st.duration_ms === "number" && (
                                    <span className="jai-trace-meta">{st.duration_ms}ms</span>
                                  )}
                                </div>
                                {(st.args_preview || st.result_preview) && (
                                  <details className="jai-trace-details">
                                    <summary>查看入参 / 输出</summary>
                                    {st.args_preview && <pre className="jai-trace-pre">{st.args_preview}</pre>}
                                    {st.result_preview && <pre className="jai-trace-pre">{st.result_preview}</pre>}
                                  </details>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <MarkdownContent content={msg.content} theme={theme} />
                    <div className="chat-msg-actions">
                      {ENABLE_VOICE_FEATURES && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => speakText(msg.id, msg.content)}
                        >
                          {speakingMsgId === msg.id ? "停止朗读" : "朗读"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void saveToJme(msg)}
                      >
                        存入 JME 记忆
                      </button>
                    </div>
                  </div>
                ),
              )}

              {streaming && (
                <div className="chat-msg-ai">
                  {streamSteps.length > 0 && (
                    <div className="jai-trace-card">
                      <div className="jai-trace-toggle">
                        <span>Agent 正在执行 · {streamSteps.length} 步</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: "2px 8px" }}
                          onClick={() => void handleStop()}
                        >
                          中止
                        </button>
                      </div>
                      <div className="jai-trace-list">
                        {streamSteps.map((st) => (
                          <div key={st.id} className="jai-trace-row">
                            <span className="jai-trace-dot is-live" />
                            <span>{st.title}</span>
                            {typeof st.duration_ms === "number" && (
                              <span className="jai-trace-meta">{st.duration_ms}ms</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {codexDiff && (
                    <div className="jai-trace-card">
                      <div className="jai-trace-toggle">
                        <span>Codex Diff 预览</span>
                      </div>
                      <pre className="jai-trace-pre" style={{ margin: "0 12px 10px" }}>
                        {codexDiff}
                      </pre>
                    </div>
                  )}

                  {pendingApproval && (
                    <div className="jai-approval-card">
                      <div className="jai-approval-title">
                        需要人工批准（{pendingApproval.permission} · {pendingApproval.tool}）
                      </div>
                      <div className="jai-approval-desc">{pendingApproval.summary}</div>
                      <pre className="jai-approval-args">
                        {JSON.stringify(pendingApproval.args, null, 2)}
                      </pre>
                      <div className="row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleApproval("reject")}
                        >
                          拒绝
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleApproval("approve")}
                        >
                          批准执行
                        </button>
                      </div>
                    </div>
                  )}

                  {streamText ? (
                    <MarkdownContent content={streamText} theme={theme} />
                  ) : (
                    !pendingApproval && <div className="chat-thinking">正在思考…</div>
                  )}
                </div>
              )}

              {insufficientCreditsMsg && (
                <Banner
                  kind="warn"
                  action={
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenSettingsTab?.("cloud")}
                      >
                        去兑换充值
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenSettingsTab?.("models")}
                      >
                        切换本地自带 Key
                      </button>
                    </div>
                  }
                >
                  {insufficientCreditsMsg}
                </Banner>
              )}
            </div>
          )}
        </div>

        <footer className="chat-composer-wrap">
          {agentMode && codexStatus && !codexStatus.available && (
            <div style={{ marginBottom: 8 }}>
              <Banner kind="warn">
                未检测到 OpenAI Codex 开源核心二进制（<code>sandboxed: false</code>），请先运行{" "}
                <code>{codexStatus.install_hint || "node desktop/scripts/fetch-codex-bin.mjs"}</code>。
              </Banner>
            </div>
          )}
          <div className="sandbox-pill-bar" role="group" aria-label="沙箱模式">
            <span className="sandbox-pill-label">沙箱</span>
            {SANDBOX_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                title={opt.hint}
                className={`sandbox-pill ${sandboxMode === opt.value ? "is-active" : ""}`}
                onClick={() => setSandboxMode(opt.value)}
              >
                {opt.label}
              </button>
            ))}
            {agentMode && workspaces.length > 0 && (
              <div style={{ marginLeft: "auto" }}>
                <MonochromeSelect
                  compact
                  value={selectedWorkspace}
                  options={workspaces.map((w) => ({ value: w.path, label: w.name, hint: w.path }))}
                  onChange={(v) => setSelectedWorkspace(v)}
                  ariaLabel="选择白名单工作区"
                />
              </div>
            )}
          </div>
          {attachments.length > 0 && (
            <div className="chat-pending-atts">
              {attachments.map((att, idx) => (
                <span key={idx} className="chat-att-chip">
                  {att.kind === "image" ? "图" : "文"} · {att.name}
                  <button
                    type="button"
                    className="btn-icon-xs"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="chat-composer">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              accept="image/*,.txt,.md,.json,.csv,.py,.ts,.tsx,.js,.pdf"
              onChange={(e) => {
                if (e.target.files?.length) void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="chat-circle-btn"
              title="添加图片或文档（也支持直接拖入）"
              onClick={() => fileInputRef.current?.click()}
            >
              +
            </button>
            <textarea
              ref={inputRef}
              className="chat-input"
              rows={1}
              placeholder="询问 Jarvis...（Enter 发送，Shift+Enter 换行）"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
            />
            {ENABLE_VOICE_FEATURES && (
              <>
                <button
                  type="button"
                  className={`chat-circle-btn ${listening ? "is-active" : ""}`}
                  title="语音输入 (STT)"
                  onClick={toggleMic}
                >
                  🎙
                </button>
                <button
                  type="button"
                  className={`chat-circle-btn ${autoSpeak ? "is-active" : ""}`}
                  title={autoSpeak ? "已开启自动语音播报" : "开启自动语音播报"}
                  onClick={() => setAutoSpeak((v) => !v)}
                >
                  🔊
                </button>
              </>
            )}
            {streaming ? (
              <button
                type="button"
                className="chat-send-btn"
                onClick={() => void handleStop()}
                title="停止生成"
              >
                ■
              </button>
            ) : (
              <button
                type="button"
                className="chat-send-btn"
                disabled={!draft.trim() && attachments.length === 0}
                onClick={() => sendMessage()}
                title="发送"
              >
                ↑
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
