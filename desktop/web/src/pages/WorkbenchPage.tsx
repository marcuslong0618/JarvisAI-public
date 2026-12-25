import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, isActiveStatus } from "../api/client";
import type {
  ProjectGitDiff,
  RemoteProject,
  RunEvent,
  RunSnapshot,
  SessionDetail,
  SessionSummary,
} from "../api/types";
import { useApp } from "../context";
import { shortTime, useAsync, usePolling } from "../hooks";
import FastSearchPanel from "../components/FastSearchPanel";
import { Banner, Empty, Modal, RunStatusBadge, Spinner } from "../components/ui";

const SOFTWARE_CAPSULES: { id: string; label: string }[] = [
  { id: "opencode", label: "OpenCode" },
  { id: "dsh", label: "DSH" },
  { id: "antigravity", label: "Antigravity" },
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
];

export default function WorkbenchPage() {
  const { client, notify } = useApp();
  const [wbTab, setWbTab] = useState<"projects" | "files">("projects");
  const projectsQuery = useAsync(() => client.remoteProjects(false, false), []);
  const [selectedAgent, setSelectedAgent] = useState<string>("opencode");
  const [searchQ, setSearchQ] = useState("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [gitDiff, setGitDiff] = useState<ProjectGitDiff | null>(null);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);

  const [manageHiddenOpen, setManageHiddenOpen] = useState(false);
  const [allProjectsForManage, setAllProjectsForManage] = useState<RemoteProject[]>([]);

  const logRef = useRef<HTMLDivElement | null>(null);
  const lastEventIdRef = useRef(0);

  const projects: RemoteProject[] = useMemo(() => {
    const raw = projectsQuery.data?.projects ?? [];
    const q = searchQ.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q),
    );
  }, [projectsQuery.data?.projects, searchQ]);

  const project = useMemo(
    () => (projectsQuery.data?.projects ?? []).find((p) => p.project_id === projectId) ?? null,
    [projectsQuery.data?.projects, projectId],
  );

  useEffect(() => {
    if (projectId || projects.length === 0) return;
    const runnable = projects.find((p) => p.runnable) ?? projects[0];
    setProjectId(runnable.project_id);
  }, [projectId, projects]);

  useEffect(() => {
    if (!project) return;
    if (project.available_agents.length > 0 && !project.available_agents.includes(selectedAgent)) {
      setSelectedAgent(project.default_agent ?? project.available_agents[0]);
    }
  }, [project, selectedAgent]);

  const sessionsQuery = useAsync<{ sessions: SessionSummary[]; count: number }>(
    () => client.sessions(projectId ?? undefined, 20),
    [projectId],
    { immediate: Boolean(projectId) },
  );

  const loadGitDiff = useCallback(
    async (pid: string) => {
      try {
        setGitDiff(await client.projectGitDiff(pid));
      } catch {
        setGitDiff(null);
      }
    },
    [client],
  );

  useEffect(() => {
    if (!projectId) {
      setGitDiff(null);
      return;
    }
    void loadGitDiff(projectId);
  }, [loadGitDiff, projectId]);

  const loadSession = useCallback(
    async (sid: string) => {
      try {
        setSession(await client.session(sid));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setSession(null);
          setSessionId(null);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    if (!sessionId) {
      setSession(null);
      setEvents([]);
      return;
    }
    void loadSession(sessionId);
  }, [loadSession, sessionId]);

  const activeRun: RunSnapshot | null = session?.last_run ?? null;
  const runIsActive = activeRun ? isActiveStatus(activeRun.status) : false;

  useEffect(() => {
    if (!activeRun || !isActiveStatus(activeRun.status)) return;
    lastEventIdRef.current = 0;
    const stop = client.streamRun(activeRun.run_id, {
      onEvent: (ev) => {
        if (typeof ev.id === "number") lastEventIdRef.current = ev.id;
        setEvents((prev) => [
          ...prev.slice(-300),
          {
            seq: ev.id ?? prev.length + 1,
            at: new Date().toISOString(),
            type: ev.type as RunEvent["type"],
            data: ev.data as RunEvent["data"],
          },
        ]);
        if (ev.type === "exit" && sessionId) {
          void loadSession(sessionId);
          if (projectId) void loadGitDiff(projectId);
        }
      },
      onDone: () => {
        if (sessionId) void loadSession(sessionId);
        if (projectId) void loadGitDiff(projectId);
      },
    });
    return stop;
  }, [activeRun?.run_id, activeRun?.status, client, loadGitDiff, loadSession, projectId, sessionId]);

  usePolling(
    () => {
      if (sessionId) void loadSession(sessionId);
    },
    3000,
    runIsActive,
  );

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [events.length, session?.turns.length]);

  const dispatchPrompt = useCallback(async () => {
    if (!project || !draft.trim() || running) return;
    const message = draft.trim();
    const agentToUse = project.available_agents.includes(selectedAgent)
      ? selectedAgent
      : project.default_agent ?? project.available_agents[0] ?? "opencode";
    setRunning(true);
    try {
      const sent = await client.sendProjectMessage(project.project_id, {
        message,
        session_id: sessionId ?? undefined,
        agent: agentToUse,
      });
      setDraft("");
      setSessionId(sent.session_id);
      setEvents([]);
      await client.runSession(sent.session_id, {});
      await loadSession(sent.session_id);
      sessionsQuery.reload();
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setRunning(false);
    }
  }, [client, draft, loadSession, notify, project, running, selectedAgent, sessionId, sessionsQuery]);

  const togglePin = useCallback(
    async (item: RemoteProject) => {
      try {
        await client.putProjectVisibility(item.project_id, { pinned: !item.pinned });
        projectsQuery.reload();
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, notify, projectsQuery],
  );

  const toggleHide = useCallback(
    async (item: RemoteProject, hidden: boolean) => {
      try {
        await client.putProjectVisibility(item.project_id, { hidden });
        if (hidden && projectId === item.project_id) {
          setProjectId(null);
          setSessionId(null);
        }
        projectsQuery.reload();
        if (manageHiddenOpen) {
          const full = await client.remoteProjects(false, true);
          setAllProjectsForManage(full.projects);
        }
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [client, manageHiddenOpen, notify, projectId, projectsQuery],
  );

  const openManageHidden = useCallback(async () => {
    try {
      const full = await client.remoteProjects(false, true);
      setAllProjectsForManage(full.projects);
      setManageHiddenOpen(true);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [client, notify]);

  const handleApproveRun = useCallback(
    async (decision: "approve" | "reject") => {
      if (!activeRun?.approval_id) return;
      try {
        await client.approve(activeRun.run_id, activeRun.approval_id, decision);
        if (sessionId) await loadSession(sessionId);
      } catch (err) {
        notify("error", (err as Error).message);
      }
    },
    [activeRun, client, loadSession, notify, sessionId],
  );

  const handleCancelRun = useCallback(async () => {
    if (!activeRun) return;
    try {
      await client.cancelRun(activeRun.run_id);
      if (sessionId) await loadSession(sessionId);
    } catch (err) {
      notify("error", (err as Error).message);
    }
  }, [activeRun, client, loadSession, notify, sessionId]);

  const availableSet = new Set(projectsQuery.data?.available_agents ?? []);

  return (
    <div className="wb-root">
      <div className="wb-toolbar">
        <div className="wb-capsules">
          <button
            type="button"
            className={`wb-capsule ${wbTab === "projects" ? "is-active" : ""}`}
            onClick={() => setWbTab("projects")}
          >
            远程项目
          </button>
          <button
            type="button"
            className={`wb-capsule ${wbTab === "files" ? "is-active" : ""}`}
            onClick={() => setWbTab("files")}
          >
            极速搜文件
          </button>
          {wbTab === "projects" &&
            SOFTWARE_CAPSULES.map((cap) => {
              const avail = availableSet.has(cap.id);
              const active = selectedAgent === cap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  className={`wb-capsule ${active ? "is-active" : ""} ${avail ? "" : "is-dim"}`}
                  onClick={() => setSelectedAgent(cap.id)}
                >
                  <span className={`wb-dot ${avail ? "is-online" : ""}`} />
                  {cap.label}
                </button>
              );
            })}
        </div>
        {wbTab === "projects" && (
          <div className="wb-toolbar-right">
            <input
              type="search"
              className="wb-search"
              placeholder="搜索项目…"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            <button type="button" className="btn btn-sm" onClick={() => void openManageHidden()}>
              管理隐藏项目
              {(projectsQuery.data?.hidden_count ?? 0) > 0 && ` (${projectsQuery.data?.hidden_count})`}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => projectsQuery.reload()}>
              刷新
            </button>
          </div>
        )}
      </div>

      {wbTab === "files" ? (
        <FastSearchPanel />
      ) : (
      <div className="wb-grid">
        <aside className="wb-left">
          <div className="wb-pane-head">
            <span>工作区项目 ({projects.length})</span>
          </div>
          {projectsQuery.loading && projects.length === 0 ? (
            <Spinner />
          ) : (
            <div className="wb-project-list">
              {projects.map((item) => (
                <div
                  key={item.project_id}
                  className={`wb-project-item ${item.project_id === projectId ? "is-active" : ""}`}
                  onClick={() => {
                    setProjectId(item.project_id);
                    setSessionId(item.last_session_id ?? null);
                  }}
                >
                  <div className="wb-project-top">
                    <span className="wb-project-name">
                      {item.pinned ? "★ " : ""}
                      {item.name}
                    </span>
                    <div className="wb-project-ops" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn-icon-xs"
                        title={item.pinned ? "取消置顶" : "置顶"}
                        onClick={() => void togglePin(item)}
                      >
                        {item.pinned ? "★" : "☆"}
                      </button>
                      <button
                        type="button"
                        className="btn-icon-xs"
                        title="隐藏此项目"
                        onClick={() => void toggleHide(item, true)}
                      >
                        ⊘
                      </button>
                    </div>
                  </div>
                  <div className="wb-project-path">{item.path}</div>
                </div>
              ))}
              {projects.length === 0 && <Empty>暂无可用项目</Empty>}
            </div>
          )}

          {project && (
            <>
              <div className="wb-pane-head" style={{ marginTop: 14 }}>
                <span>历史会话 ({sessionsQuery.data?.sessions.length ?? 0})</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSessionId(null)}
                >
                  + 新会话
                </button>
              </div>
              <div className="wb-session-list">
                {(sessionsQuery.data?.sessions ?? []).map((s) => (
                  <button
                    key={s.session_id}
                    type="button"
                    className={`wb-session-item ${s.session_id === sessionId ? "is-active" : ""}`}
                    onClick={() => setSessionId(s.session_id)}
                  >
                    <span className="wb-session-title">{s.title}</span>
                    <span className="wb-session-meta">
                      {s.agent} · {shortTime(s.updated_at)}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>

        <section className="wb-right">
          {!project ? (
            <Empty>请在左侧选择一个项目</Empty>
          ) : (
            <>
              <div className="wb-project-banner">
                <div>
                  <strong>{project.name}</strong>
                  <div className="wb-project-path">{project.path}</div>
                </div>
                {activeRun && <RunStatusBadge status={activeRun.status} />}
              </div>

              {gitDiff && (
                <div className="wb-diff-card">
                  <div className="wb-diff-head">
                    <span>Git 状态 · {gitDiff.summary}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void loadGitDiff(project.project_id)}
                    >
                      刷新 Diff
                    </button>
                  </div>
                  {gitDiff.diff_stat && <pre className="wb-diff-stat">{gitDiff.diff_stat}</pre>}
                </div>
              )}

              {activeRun?.status === "awaiting_approval" && (
                <Banner
                  kind="warn"
                  action={
                    <div className="row">
                      <button type="button" className="btn btn-sm" onClick={() => void handleApproveRun("reject")}>
                        拒绝
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleApproveRun("approve")}>
                        批准执行
                      </button>
                    </div>
                  }
                >
                  命中高风险规则：{activeRun.risk_hits.join("、") || "需要人工确认"}
                </Banner>
              )}

              <div ref={logRef} className="wb-transcript">
                {(session?.turns ?? []).map((t, idx) => (
                  <div key={idx} className={`wb-turn ${t.role === "user" ? "is-user" : "is-agent"}`}>
                    <div className="wb-turn-role">
                      {t.role === "user" ? "指令" : session?.agent || "Agent"} · {shortTime(t.at)}
                    </div>
                    <pre className="wb-turn-body">{t.text}</pre>
                  </div>
                ))}
                {events.length > 0 && (
                  <div className="wb-live-events">
                    {events
                      .filter((ev) => ev.type === "stdout" || ev.type === "stderr")
                      .slice(-80)
                      .map((ev, i) => (
                        <div key={i} className={`wb-ev-line ${ev.type === "stderr" ? "is-err" : ""}`}>
                          {ev.data.line}
                        </div>
                      ))}
                  </div>
                )}
                {(session?.turns ?? []).length === 0 && events.length === 0 && (
                  <div className="wb-empty-log">输入指令后按 ⌘+Enter / Ctrl+Enter 一步直发并立即执行</div>
                )}
              </div>

              <div className="wb-composer">
                <textarea
                  className="wb-textarea"
                  rows={3}
                  placeholder={`向 ${project.name} 派发任务（⌘+Enter / Ctrl+Enter 立即执行）…`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      void dispatchPrompt();
                    }
                  }}
                />
                <div className="wb-composer-foot">
                  <span className="faint" style={{ fontSize: 12 }}>
                    当前软件：{selectedAgent}
                  </span>
                  <div className="row">
                    {runIsActive && (
                      <button type="button" className="btn btn-sm" onClick={() => void handleCancelRun()}>
                        中止运行
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={running || !draft.trim()}
                      onClick={() => void dispatchPrompt()}
                    >
                      {running ? "派发中…" : "发送并执行 (⌘+Enter)"}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
      )}

      {manageHiddenOpen && (
        <Modal title="管理隐藏项目" onClose={() => setManageHiddenOpen(false)}>
          <div className="stack">
            {allProjectsForManage.map((item) => (
              <div key={item.project_id} className="row" style={{ justifyContent: "space-between" }}>
                <div>
                  <strong>{item.name}</strong>
                  <div className="wb-project-path">{item.path}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void toggleHide(item, !item.hidden)}
                >
                  {item.hidden ? "恢复显示" : "隐藏"}
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
