import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CodexStatus,
  SandboxMode,
  WorkspaceDiffFile,
  WorkspaceDiffResponse,
  WorkspaceSetting,
} from "../api/types";
import { useApp } from "../context";
import { Banner, MonochromeSelect, type SelectOption } from "./ui";
import MarkdownContent from "./viz/MarkdownContent";

const THREADS_STORAGE_KEY = "jarvis.desktop.codex.threads.v1";

interface CodexToolItem {
  id: string;
  name: string;
  status: "running" | "done";
  command?: string;
  output?: string;
  exitCode?: number | null;
  durationMs?: number | null;
}

interface CodexTurnEntry {
  id: string;
  prompt: string;
  thinking?: string;
  answer: string;
  tools: CodexToolItem[];
  changedFiles: WorkspaceDiffFile[];
  diffText?: string;
  status: "running" | "awaiting_approval" | "done" | "error" | "interrupted";
  errorText?: string;
  createdAt: string;
}

interface CodexThreadRecord {
  id: string;
  workspacePath: string;
  title: string;
  codexThreadId: string | null;
  status: "idle" | "running" | "awaiting_approval";
  turns: CodexTurnEntry[];
  updatedAt: string;
}

interface CodexPendingApproval {
  runId: string;
  approvalId: string;
  method: string;
  summary: string;
  params: Record<string, unknown>;
}

const SANDBOX_OPTIONS: { value: SandboxMode; label: string; hint: string }[] = [
  { value: "read-only", label: "只读", hint: "仅允许读取文件" },
  { value: "workspace-write", label: "工作区可写", hint: "允许编辑当前工作区" },
  { value: "danger-full-access", label: "完全访问", hint: "无沙箱限制，谨慎使用" },
];

function loadSavedThreads(): CodexThreadRecord[] {
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CodexThreadRecord[]) : [];
  } catch {
    return [];
  }
}

function saveThreads(threads: CodexThreadRecord[]) {
  try {
    window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads.slice(0, 60)));
  } catch {
    /* ignore storage quota */
  }
}

function parseUnifiedDiff(diffText: string): { oldLn: string; newLn: string; kind: "hunk" | "add" | "del" | "ctx"; text: string }[] {
  if (!diffText) return [];
  const lines = diffText.replace(/\r\n/g, "\n").split("\n");
  const rows: { oldLn: string; newLn: string; kind: "hunk" | "add" | "del" | "ctx"; text: string }[] = [];
  let oldNum = 0;
  let newNum = 0;
  for (const line of lines) {
    if (line.startsWith("@@")) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (m) {
        oldNum = Number(m[1]);
        newNum = Number(m[2]);
      }
      rows.push({ oldLn: "", newLn: "", kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) {
      rows.push({ oldLn: "", newLn: "", kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+")) {
      rows.push({ oldLn: "", newLn: String(newNum++), kind: "add", text: line });
    } else if (line.startsWith("-")) {
      rows.push({ oldLn: String(oldNum++), newLn: "", kind: "del", text: line });
    } else {
      rows.push({ oldLn: String(oldNum++), newLn: String(newNum++), kind: "ctx", text: line });
    }
  }
  return rows;
}

export default function CodexWorkbench({
  theme,
  workspaces,
  selectedWorkspace,
  onSelectWorkspace,
  sandboxMode,
  onChangeSandboxMode,
  modelId,
  modelOptions,
  onChangeModelId,
  effort,
  effortOptions,
  onChangeEffort,
  codexStatus,
  onExitAgentMode,
}: {
  theme: "dark" | "light";
  workspaces: WorkspaceSetting[];
  selectedWorkspace: string;
  onSelectWorkspace: (wsPath: string) => void;
  sandboxMode: SandboxMode;
  onChangeSandboxMode: (mode: SandboxMode) => void;
  modelId: string;
  modelOptions: SelectOption[];
  onChangeModelId: (val: string) => void;
  effort: string;
  effortOptions: SelectOption[];
  onChangeEffort: (val: string) => void;
  codexStatus: CodexStatus | null;
  onExitAgentMode: () => void;
}) {
  const { client, notify } = useApp();
  const [threads, setThreads] = useState<CodexThreadRecord[]>(() => loadSavedThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const saved = loadSavedThreads();
    return saved[0]?.id ?? null;
  });
  const [collapsedWs, setCollapsedWs] = useState<Record<string, boolean>>({});
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<CodexPendingApproval | null>(null);

  const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);
  const [diffByWs, setDiffByWs] = useState<Record<string, WorkspaceDiffResponse>>({});
  const [selectedDiffFile, setSelectedDiffFile] = useState<string>("");

  const abortRef = useRef<(() => void) | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  const refreshDiff = useCallback(
    async (wsPath: string, filePath = "", autoOpenOnChanges = false) => {
      if (!wsPath) return;
      try {
        const res = await client.codexWorkspaceDiff(wsPath, filePath);
        setDiffByWs((prev) => ({ ...prev, [wsPath]: res }));
        if (filePath) setSelectedDiffFile(filePath);
        else if (res.selected_file) setSelectedDiffFile(res.selected_file);
        if (autoOpenOnChanges && res.files.length > 0) {
          setDiffDrawerOpen(true);
        }
      } catch {
        /* ignore non-git or unavailable workspaces */
      }
    },
    [client],
  );

  useEffect(() => {
    if (selectedWorkspace) {
      void refreshDiff(selectedWorkspace, "", false);
    }
  }, [selectedWorkspace, refreshDiff]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeThread?.turns.length, activeThread?.turns[activeThread.turns.length - 1]?.answer, pendingApproval]);

  const currentWsObj = useMemo(
    () => workspaces.find((w) => w.path === selectedWorkspace) ?? workspaces[0] ?? null,
    [workspaces, selectedWorkspace],
  );

  const currentDiff = diffByWs[selectedWorkspace];
  const diffRows = useMemo(
    () => parseUnifiedDiff(currentDiff?.diff || ""),
    [currentDiff?.diff],
  );

  const createNewThread = useCallback(
    (wsPath: string) => {
      if (running) return;
      onSelectWorkspace(wsPath);
      const id = `cdx_thr_${Date.now()}`;
      const newThread: CodexThreadRecord = {
        id,
        workspacePath: wsPath,
        title: "新建 Agent 任务",
        codexThreadId: null,
        status: "idle",
        turns: [],
        updatedAt: new Date().toISOString(),
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(id);
    },
    [onSelectWorkspace, running],
  );

  const openFileInDrawer = useCallback(
    (wsPath: string, filePath: string) => {
      setDiffDrawerOpen(true);
      setSelectedDiffFile(filePath);
      void refreshDiff(wsPath, filePath, false);
    },
    [refreshDiff],
  );

  const sendTurn = useCallback(
    (overrideText?: string) => {
      const text = (overrideText ?? draft).trim();
      if (!text || running) return;
      if (!selectedWorkspace) {
        notify("error", "请先在「设置 / 工作台」添加并选择一个白名单工作区");
        return;
      }

      if (!overrideText) setDraft("");

      let targetThreadId = activeThreadId;
      let existingCodexThreadId = activeThread?.codexThreadId ?? null;
      if (!targetThreadId || activeThread?.workspacePath !== selectedWorkspace) {
        targetThreadId = `cdx_thr_${Date.now()}`;
        existingCodexThreadId = null;
        const created: CodexThreadRecord = {
          id: targetThreadId,
          workspacePath: selectedWorkspace,
          title: text.slice(0, 34) || "Codex 任务",
          codexThreadId: null,
          status: "running",
          turns: [],
          updatedAt: new Date().toISOString(),
        };
        setThreads((prev) => [created, ...prev]);
        setActiveThreadId(targetThreadId);
      }

      const turnId = `turn_${Date.now()}`;
      const initialTurn: CodexTurnEntry = {
        id: turnId,
        prompt: text,
        answer: "",
        tools: [],
        changedFiles: [],
        status: "running",
        createdAt: new Date().toISOString(),
      };

      const threadKey = targetThreadId;
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadKey
            ? {
                ...t,
                title: t.turns.length === 0 ? text.slice(0, 34) : t.title,
                status: "running",
                turns: [...t.turns, initialTurn],
                updatedAt: new Date().toISOString(),
              }
            : t,
        ),
      );

      setRunning(true);
      setPendingApproval(null);

      const updateTurn = (updater: (turn: CodexTurnEntry) => CodexTurnEntry, threadStatus?: CodexThreadRecord["status"]) => {
        setThreads((prev) =>
          prev.map((t) => {
            if (t.id !== threadKey) return t;
            return {
              ...t,
              ...(threadStatus ? { status: threadStatus } : {}),
              turns: t.turns.map((turn) => (turn.id === turnId ? updater(turn) : turn)),
              updatedAt: new Date().toISOString(),
            };
          }),
        );
      };

      abortRef.current = client.streamCodexTurn(
        {
          workspace_path: selectedWorkspace,
          message: text,
          sandbox_mode: sandboxMode,
          approval_policy: "on-request",
          model_id: modelId || undefined,
          thread_id: existingCodexThreadId || undefined,
        },
        {
          onEvent: ({ type, data }) => {
            if (type === "session") {
              if (data.run_id) setActiveRunId(String(data.run_id));
            } else if (type === "tool_call") {
              const phase = String(data.phase || "");
              const item = (data.item as Record<string, unknown>) || {};
              const itemId = String(item.id || `tool_${Date.now()}`);
              const itemType = String(item.type || item.name || "tool");
              const command = typeof item.command === "string"
                ? item.command
                : typeof item.tool === "string"
                  ? item.tool
                  : itemType;
              const output =
                typeof item.aggregatedOutput === "string"
                  ? item.aggregatedOutput
                  : typeof item.output === "string"
                    ? item.output
                    : undefined;
              const exitCode = typeof item.exitCode === "number" ? item.exitCode : null;
              const durationMs = typeof item.durationMs === "number" ? item.durationMs : null;

              updateTurn((turn) => {
                const idx = turn.tools.findIndex((x) => x.id === itemId);
                const nextTool: CodexToolItem = {
                  id: itemId,
                  name: itemType,
                  status: phase === "item/completed" ? "done" : "running",
                  command,
                  output: output ?? turn.tools[idx]?.output,
                  exitCode: exitCode ?? turn.tools[idx]?.exitCode,
                  durationMs: durationMs ?? turn.tools[idx]?.durationMs,
                };
                if (idx >= 0) {
                  const copy = [...turn.tools];
                  copy[idx] = nextTool;
                  return { ...turn, tools: copy };
                }
                return { ...turn, tools: [...turn.tools, nextTool] };
              });
            } else if (type === "diff") {
              const diffText = String(data.diff || "");
              updateTurn((turn) => ({ ...turn, diffText }));
              void refreshDiff(selectedWorkspace, "", true);
            } else if (type === "approval_required") {
              setPendingApproval({
                runId: String(data.run_id || ""),
                approvalId: String(data.approval_id || ""),
                method: String(data.method || "approval"),
                summary: String(data.summary || "Codex 请求人工审批"),
                params: (data.params as Record<string, unknown>) || {},
              });
              updateTurn((turn) => ({ ...turn, status: "awaiting_approval" }), "awaiting_approval");
            } else if (type === "status") {
              updateTurn((turn) => ({ ...turn, status: "running" }), "running");
            } else if (type === "thinking") {
              const chunk = String(data.text || "");
              updateTurn((turn) => ({ ...turn, thinking: (turn.thinking || "") + chunk }));
            } else if (type === "delta") {
              const chunk = String(data.text || "");
              updateTurn((turn) => ({ ...turn, answer: turn.answer + chunk }));
            } else if (type === "done") {
              const nextCdxThread = data.thread_id ? String(data.thread_id) : existingCodexThreadId;
              const interrupted = Boolean(data.interrupted);
              setRunning(false);
              setActiveRunId(null);
              setPendingApproval(null);
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadKey
                    ? {
                        ...t,
                        codexThreadId: nextCdxThread,
                        status: "idle",
                        turns: t.turns.map((turn) =>
                          turn.id === turnId
                            ? { ...turn, status: interrupted ? "interrupted" : "done" }
                            : turn,
                        ),
                      }
                    : t,
                ),
              );
              void refreshDiff(selectedWorkspace, "", false);
            } else if (type === "error") {
              const msg = String(data.message || "Codex 引擎执行失败");
              notify("error", msg);
              setRunning(false);
              setActiveRunId(null);
              setPendingApproval(null);
              updateTurn((turn) => ({ ...turn, status: "error", errorText: msg }), "idle");
            }
          },
          onDone: () => {
            setRunning(false);
            setThreads((prev) =>
              prev.map((t) => (t.id === threadKey ? { ...t, status: "idle" } : t)),
            );
          },
          onError: (err) => {
            notify("error", err.message);
            setRunning(false);
            setActiveRunId(null);
            setPendingApproval(null);
            updateTurn((turn) => ({ ...turn, status: "error", errorText: err.message }), "idle");
          },
        },
      );
    },
    [
      activeThread?.codexThreadId,
      activeThread?.workspacePath,
      activeThreadId,
      client,
      draft,
      modelId,
      notify,
      refreshDiff,
      running,
      sandboxMode,
      selectedWorkspace,
    ],
  );

  const handleInterrupt = useCallback(async () => {
    if (activeRunId) {
      try {
        await client.interruptCodexTurn(activeRunId);
      } catch {
        /* ignore */
      }
    }
    abortRef.current?.();
    setRunning(false);
    setActiveRunId(null);
    setPendingApproval(null);
  }, [activeRunId, client]);

  const handleApprove = useCallback(
    async (decision: "approve" | "decline") => {
      if (!pendingApproval) return;
      try {
        await client.approveCodexTurn(pendingApproval.runId, pendingApproval.approvalId, decision);
        setPendingApproval(null);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify, pendingApproval],
  );

  return (
    <div className={`cdx-workbench ${diffDrawerOpen ? "has-diff" : ""}`}>
      {/* 左栏：按工作区分组的任务线程树 */}
      <aside className="cdx-tree-pane" aria-label="工作区任务树">
        <div className="cdx-pane-head">
          <span className="cdx-pane-title">Codex 工作台</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: "2px 6px", fontSize: 12 }}
            onClick={onExitAgentMode}
            title="退出 Agent 模式回到普通对话"
          >
            退出
          </button>
        </div>

        <div className="cdx-tree-scroll">
          {workspaces.length === 0 ? (
            <div className="cdx-empty-note">暂无白名单工作区，请前往「设置 / 工作台」添加。</div>
          ) : (
            workspaces.map((ws) => {
              const wsDiff = diffByWs[ws.path];
              const wsThreads = threads.filter((t) => t.workspacePath === ws.path);
              const isCollapsed = Boolean(collapsedWs[ws.path]);
              const isSelectedWs = ws.path === selectedWorkspace;
              return (
                <div key={ws.id} className="cdx-ws-group">
                  <div
                    className={`cdx-ws-header ${isSelectedWs ? "is-selected" : ""}`}
                    onClick={() => onSelectWorkspace(ws.path)}
                  >
                    <button
                      type="button"
                      className="btn-icon-xs"
                      aria-label="折叠工作区"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsedWs((prev) => ({ ...prev, [ws.path]: !prev[ws.path] }));
                      }}
                    >
                      {isCollapsed ? "▸" : "▾"}
                    </button>
                    <span className="cdx-ws-name" title={ws.path}>
                      {ws.name}
                    </span>
                    {wsDiff?.branch && <span className="cdx-branch-badge">{wsDiff.branch}</span>}
                    <button
                      type="button"
                      className="btn-icon-xs"
                      title="在此工作区新建任务"
                      onClick={(e) => {
                        e.stopPropagation();
                        createNewThread(ws.path);
                      }}
                    >
                      +
                    </button>
                  </div>

                  {!isCollapsed && (
                    <div className="cdx-thread-list">
                      {wsThreads.length === 0 ? (
                        <div className="cdx-thread-empty">点击 + 新建任务</div>
                      ) : (
                        wsThreads.map((thr) => (
                          <button
                            key={thr.id}
                            type="button"
                            className={`cdx-thread-item ${thr.id === activeThreadId ? "is-active" : ""}`}
                            onClick={() => {
                              onSelectWorkspace(ws.path);
                              setActiveThreadId(thr.id);
                            }}
                          >
                            <span
                              className={`cdx-thread-dot ${
                                thr.status === "running"
                                  ? "is-running"
                                  : thr.status === "awaiting_approval"
                                    ? "is-approval"
                                    : ""
                              }`}
                            />
                            <span className="cdx-thread-title">{thr.title}</span>
                            {thr.status === "awaiting_approval" && (
                              <span className="cdx-approval-pill">待审批</span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* 中栏：高密度结构化 Agent 执行流 */}
      <section className="cdx-main-pane">
        <header className="cdx-topbar">
          <div className="row" style={{ gap: 8, minWidth: 0 }}>
            <strong className="cdx-top-ws">{currentWsObj?.name || "未选择工作区"}</strong>
            {currentDiff?.branch && <span className="cdx-branch-badge">{currentDiff.branch}</span>}
          </div>

          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <div className="cdx-sandbox-group" role="group" aria-label="沙箱模式">
              {SANDBOX_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.hint}
                  className={`sandbox-pill ${sandboxMode === opt.value ? "is-active" : ""}`}
                  onClick={() => onChangeSandboxMode(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${diffDrawerOpen ? "btn-primary" : ""}`}
              onClick={() => {
                const next = !diffDrawerOpen;
                setDiffDrawerOpen(next);
                if (next && selectedWorkspace) void refreshDiff(selectedWorkspace, "", false);
              }}
            >
              变更 ({currentDiff?.files.length ?? 0})
            </button>
          </div>
        </header>

        <div ref={scrollRef} className="cdx-stream-scroll">
          {codexStatus && !codexStatus.available && (
            <div style={{ marginBottom: 14 }}>
              <Banner kind="warn">
                未检测到 OpenAI Codex 开源核心二进制（<code>sandboxed: false</code>），请先运行{" "}
                <code>{codexStatus.install_hint || "node desktop/scripts/fetch-codex-bin.mjs"}</code>。
              </Banner>
            </div>
          )}

          {!activeThread || activeThread.turns.length === 0 ? (
            <div className="cdx-empty-stage">
              <div className="chat-empty-mark">C</div>
              <h3>Jarvis Agent 工作台</h3>
              <p>Powered by OpenAI Codex Open-Source Core · 输入任务指令开始执行</p>
              <div className="cdx-quick-prompts">
                {[
                  "只读分析当前工作区目录结构与核心模块职责，不要修改任何文件。",
                  "检查最近改动并列出潜在安全边界或回归风险。",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chat-suggestion-pill"
                    onClick={() => sendTurn(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="cdx-timeline">
              {activeThread.turns.map((turn) => {
                const traceOpen = Boolean(expandedTraces[turn.id]);
                const hasTrace = Boolean(turn.thinking || turn.tools.length > 0);
                const latestTool = turn.tools[turn.tools.length - 1];
                const latestThinkLine = turn.thinking
                  ? turn.thinking.trim().split("\n").filter(Boolean).pop()?.slice(0, 72)
                  : "";
                const latestLabel = latestTool
                  ? `${latestTool.command || latestTool.name}${
                      typeof latestTool.durationMs === "number" ? ` · ${latestTool.durationMs}ms` : ""
                    }`
                  : latestThinkLine
                    ? `思考：${latestThinkLine}`
                    : "准备执行…";
                const isLiveTrace = turn.status === "running" || latestTool?.status === "running";

                return (
                  <div key={turn.id} className="cdx-turn-block">
                    <div className="chat-msg-user-wrap">
                      <div className="chat-msg-user">{turn.prompt}</div>
                    </div>

                    {hasTrace && (
                      <div className="cdx-trace-wrap">
                        <button
                          type="button"
                          className="cdx-trace-summary"
                          onClick={() =>
                            setExpandedTraces((prev) => ({ ...prev, [turn.id]: !prev[turn.id] }))
                          }
                        >
                          <span className={`cdx-thread-dot ${isLiveTrace ? "is-running" : ""}`} />
                          <span className="cdx-trace-latest" title={latestLabel}>
                            {latestLabel}
                          </span>
                          <span className="cdx-trace-count">
                            {turn.tools.length > 0 ? `${turn.tools.length} 步` : "思考"} ·{" "}
                            {traceOpen ? "收起" : "展开"}
                          </span>
                        </button>

                        {traceOpen && (
                          <div className="cdx-trace-body">
                            {turn.thinking && (
                              <div className="cdx-thinking-box">
                                <div className="cdx-thinking-label">思考过程</div>
                                <pre className="cdx-thinking-pre">{turn.thinking}</pre>
                              </div>
                            )}
                            {turn.tools.length > 0 && (
                              <div className="cdx-tools-stack">
                                {turn.tools.map((tool) => {
                                  const open = Boolean(expandedTools[tool.id]);
                                  return (
                                    <div key={tool.id} className="cdx-tool-card">
                                      <button
                                        type="button"
                                        className="cdx-tool-head"
                                        onClick={() =>
                                          setExpandedTools((prev) => ({
                                            ...prev,
                                            [tool.id]: !prev[tool.id],
                                          }))
                                        }
                                      >
                                        <span
                                          className={`cdx-thread-dot ${
                                            tool.status === "running" ? "is-running" : ""
                                          }`}
                                        />
                                        <code className="cdx-tool-cmd">{tool.command || tool.name}</code>
                                        <span className="cdx-tool-meta">
                                          {typeof tool.exitCode === "number" && `exit ${tool.exitCode}`}
                                          {typeof tool.durationMs === "number" && ` · ${tool.durationMs}ms`}
                                          {tool.output ? (open ? " · 收起" : " · 输出") : ""}
                                        </span>
                                      </button>
                                      {open && tool.output && <pre className="cdx-tool-out">{tool.output}</pre>}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {currentDiff && currentDiff.files.length > 0 && turn.status === "done" && (
                      <div className="cdx-file-strip">
                        {currentDiff.files.slice(0, 6).map((f) => (
                          <button
                            key={f.path}
                            type="button"
                            className="cdx-file-chip"
                            onClick={() => openFileInDrawer(selectedWorkspace, f.path)}
                          >
                            <span className={`cdx-file-st is-${f.status}`}>{f.status}</span>
                            <span className="cdx-file-path">{f.path}</span>
                            {(f.added > 0 || f.removed > 0) && (
                              <span className="cdx-file-stat">
                                <span className="is-add">+{f.added}</span>{" "}
                                <span className="is-del">-{f.removed}</span>
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {turn.errorText && <Banner kind="error">{turn.errorText}</Banner>}

                    {turn.answer ? (
                      <div className="chat-msg-ai">
                        <MarkdownContent content={turn.answer} theme={theme} />
                      </div>
                    ) : (
                      turn.status === "running" && <div className="chat-thinking">Codex 正在执行…</div>
                    )}
                  </div>
                );
              })}

              {pendingApproval && (
                <div className="cdx-approval-card">
                  <div className="cdx-approval-head">
                    <strong>需要人工批准</strong>
                    <span className="cdx-branch-badge">{pendingApproval.method}</span>
                  </div>
                  <div className="jai-approval-desc">{pendingApproval.summary}</div>
                  <pre className="jai-approval-args">
                    {JSON.stringify(pendingApproval.params, null, 2)}
                  </pre>
                  <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleApprove("decline")}
                    >
                      拒绝
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleApprove("approve")}
                    >
                      批准执行
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="cdx-composer-wrap">
          <div className="cdx-composer-meta">
            <MonochromeSelect
              compact
              value={modelId}
              options={modelOptions}
              onChange={onChangeModelId}
              ariaLabel="选择模型"
            />
            <MonochromeSelect
              compact
              value={effort}
              options={effortOptions}
              onChange={onChangeEffort}
              ariaLabel="思考深度"
            />
          </div>
          <div className="chat-composer">
            <textarea
              className="chat-input"
              rows={1}
              placeholder="向 Codex 派发编码、检索或分析任务…（Enter 发送，Shift+Enter 换行）"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendTurn();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="chat-send-btn"
                onClick={() => void handleInterrupt()}
                title="停止执行 (Interrupt)"
              >
                ■
              </button>
            ) : (
              <button
                type="button"
                className="chat-send-btn"
                disabled={!draft.trim()}
                onClick={() => sendTurn()}
                title="发送"
              >
                ↑
              </button>
            )}
          </div>
        </footer>
      </section>

      {/* 右栏：可折叠 Diff 审阅抽屉 */}
      {diffDrawerOpen && (
        <aside className="cdx-diff-pane" aria-label="工作区 Diff 审阅">
          <div className="cdx-pane-head">
            <span className="cdx-pane-title">工作区变更 ({currentDiff?.files.length ?? 0})</span>
            <div className="row" style={{ gap: 4 }}>
              <button
                type="button"
                className="btn-icon-xs"
                title="刷新变更"
                onClick={() => void refreshDiff(selectedWorkspace, selectedDiffFile, false)}
              >
                ↻
              </button>
              <button
                type="button"
                className="btn-icon-xs"
                title="收起 Diff 抽屉"
                onClick={() => setDiffDrawerOpen(false)}
              >
                ✕
              </button>
            </div>
          </div>

          <div className="cdx-diff-files">
            {!currentDiff?.is_git_repo ? (
              <div className="cdx-empty-note">当前工作区不是 Git 仓库</div>
            ) : currentDiff.files.length === 0 ? (
              <div className="cdx-empty-note">工作区干净，暂无未提交变更</div>
            ) : (
              currentDiff.files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={`cdx-diff-file-row ${f.path === (selectedDiffFile || currentDiff.selected_file) ? "is-active" : ""}`}
                  onClick={() => void refreshDiff(selectedWorkspace, f.path, false)}
                >
                  <span className={`cdx-file-st is-${f.status}`}>{f.status}</span>
                  <span className="cdx-diff-file-name" title={f.path}>
                    {f.path}
                  </span>
                  <span className="cdx-file-stat">
                    {f.added > 0 && <span className="is-add">+{f.added}</span>}{" "}
                    {f.removed > 0 && <span className="is-del">-{f.removed}</span>}
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="cdx-diff-viewer">
            {diffRows.length === 0 ? (
              <div className="cdx-empty-note">选择左侧改动文件查看逐行 Diff</div>
            ) : (
              <table className="cdx-diff-table">
                <tbody>
                  {diffRows.map((row, idx) => (
                    <tr key={idx} className={`cdx-diff-row is-${row.kind}`}>
                      <td className="cdx-diff-ln">{row.oldLn}</td>
                      <td className="cdx-diff-ln">{row.newLn}</td>
                      <td className="cdx-diff-code">{row.text || " "}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
