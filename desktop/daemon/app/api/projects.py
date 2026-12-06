"""Remote project + remote-agent conversation endpoints (modules B/D).

    GET    /api/v1/bridge/projects                  projects + their agents
    GET    /api/v1/bridge/projects/{project_id}     one project in detail
    POST   /api/v1/bridge/projects/{id}/messages    send a message (new or existing)
    GET    /api/v1/bridge/sessions                  list conversations
    GET    /api/v1/bridge/sessions/{session_id}     transcript + last run
    POST   /api/v1/bridge/sessions/{id}/runs        execute the next turn
    DELETE /api/v1/bridge/sessions/{session_id}     forget a conversation

A "project" is an authorized workspace. The distinction is deliberate: the
operator registers a *workspace* (a path the daemon may touch), and the phone
sees a *project* (a thing you can talk to). `project_id == workspace_id`, so
there is no second source of truth to drift.

Everything here delegates execution to :class:`BridgeEngine`, which means the
PB-1 guarantee is inherited unchanged: exit status comes from ``Popen.wait()``
only, a risky prompt parks in ``awaiting_approval`` before any process exists,
and one run per workspace is enforced by the engine's write lock.
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Query, Request

from ..adapters.base import AdapterError
from ..adapters.process import hidden_window_kwargs
from ..container import DesktopApp
from ..errors import ApiError, BadRequest, NotFound
from ..services.bridge_engine import ACTIVE_STATES, MAX_PROMPT, TERMINAL_STATES
from ..services.sessions import (
    MAX_MESSAGE,
    SESSION_ID_RE,
    NativeSessionDiscovery,
    Session,
    SessionError,
    SessionStore,
    build_context_prompt,
    is_safe_project_path,
)
from ..sysinfo import platform_name

router = APIRouter(tags=["projects"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _sessions(app: DesktopApp) -> SessionStore:
    return app.sessions


def _clean(value: Any, field: str, limit: int, required: bool = False) -> str:
    text = str(value or "").strip()
    if required and not text:
        raise BadRequest("invalid_request", f"{field} 不能为空")
    if len(text) > limit:
        raise BadRequest("invalid_request", f"{field} 过长（上限 {limit}）")
    if "\x00" in text:
        raise BadRequest("invalid_request", f"{field} 含非法字符")
    return text


def _discovery(app: DesktopApp) -> NativeSessionDiscovery:
    custom = getattr(app, "native_discovery", None)
    return custom if isinstance(custom, NativeSessionDiscovery) else NativeSessionDiscovery()


def _canonical_path(raw: str) -> str:
    try:
        return str(Path(raw).expanduser().resolve())
    except OSError:
        return str(raw or "").strip()


def _find_discovered_project(app: DesktopApp, project_id: str) -> Optional[Dict[str, Any]]:
    available = [info.name for info in app.registry.discover() if info.available]
    for item in _discovery(app).discover_projects(available_agents=available):
        if item["project_id"] == project_id:
            return item
    return None


def _project_or_404(app: DesktopApp, project_id: str, *, auto_authorize: bool = False) -> Any:
    pid = str(project_id or "")
    workspace = app.config.workspace(pid)
    if workspace is not None:
        return workspace
    discovered = _find_discovered_project(app, pid)
    if discovered is None or not is_safe_project_path(discovered["path"]):
        raise NotFound("project_not_found", "项目未登记在授权工作区中")
    if not auto_authorize:
        return type(
            "_DiscoveredWorkspace",
            (),
            {
                "id": discovered["project_id"],
                "name": discovered["name"],
                "path": discovered["path"],
                "default_agent": (discovered.get("source_agents") or ["opencode"])[0],
            },
        )()
    # 用户主动对该自动发现项目发起会话时，将其登记进授权工作区以便 BridgeEngine 持有写锁执行。
    existing_list = [ws.to_dict() for ws in app.config.allowed_workspaces]
    if not any(item["id"] == discovered["project_id"] for item in existing_list):
        default_agent = (discovered.get("source_agents") or ["opencode"])[0]
        existing_list.append(
            {
                "id": discovered["project_id"],
                "name": discovered["name"],
                "path": discovered["path"],
                "default_agent": default_agent,
            }
        )
        app.store.update({"allowed_workspaces": existing_list})
    workspace = app.config.workspace(pid)
    if workspace is None:
        raise NotFound("project_not_found", "项目未登记在授权工作区中")
    return workspace


def run_output_text(snapshot: Dict[str, Any], limit: int = MAX_MESSAGE) -> str:
    """Collect a run's ``stdout`` events into the text of one agent turn.

    This is a *transcript* concern, not an exit-status one: PB-1 says the terminal
    state comes from ``Popen.wait()`` and nothing else, and that rule is untouched
    here. Reading stdout to show the user what the agent said is the entire point
    of having a conversation; reading it to decide *whether the run succeeded*
    would be the bug PB-1 forbids.

    The engine keeps only the tail of the event buffer, so a very long run yields
    its tail rather than its head — which is what a reader wants anyway.
    """
    lines: List[str] = []
    for event in snapshot.get("events") or []:
        if event.get("type") != "stdout":
            continue
        line = (event.get("data") or {}).get("line")
        if isinstance(line, str) and line.strip():
            lines.append(line)
    text = "\n".join(lines).strip()
    if len(text) > limit:
        return text[: limit - 1] + "…"
    return text


def materialize_last_run(app: DesktopApp, session: Session) -> None:
    """Fold a finished run's answer into the transcript, at most once per run.

    Done lazily on read rather than from a completion hook because a hook would
    need a thread that outlives the request and can be lost on daemon shutdown,
    leaving a transcript that silently disagrees with the run that produced it.
    Reading is idempotent: the guard is "is there already an agent turn carrying
    this ``run_id``", so repeated polls cost one dict copy and never duplicate.
    """
    run_id = session.last_run_id
    if not run_id:
        return
    if any(turn.role == "agent" and turn.run_id == run_id for turn in session.turns):
        return
    try:
        snapshot = app.engine.get(run_id, with_log=True)
    except ApiError:
        # The engine prunes old runs; a dangling pointer is not an error.
        return
    status = str(snapshot.get("status") or "")
    if status not in TERMINAL_STATES:
        return
    text = run_output_text(snapshot)
    if not text:
        if status != "completed":
            # A failed/cancelled run that printed nothing has nothing to say; the
            # run's state is already reported through ``last_run``. Writing prose
            # here would put invented words in the operator's transcript.
            return
        text = "（本轮没有输出）"
    app.sessions.touch_run(session.session_id, run_id, status, output=text)


def _project_entry(
    app: DesktopApp,
    workspace: Any,
    apps: List[Dict[str, Any]],
    *,
    source: str = "workspace",
    source_agents: Optional[List[str]] = None,
    last_active_at: Optional[str] = None,
) -> Dict[str, Any]:
    """One project, shaped for the phone's picker."""
    listed = {entry["id"]: entry for entry in app.engine.list_workspaces()["workspaces"]}
    entry = dict(
        listed.get(
            workspace.id,
            {
                "id": workspace.id,
                "name": workspace.name,
                "path": workspace.path,
                "status": "ok" if Path(workspace.path).is_dir() else "unavailable",
            },
        )
    )
    available = [item for item in apps if item.get("available")]
    # The default agent is only offered when it can actually run here; otherwise the
    # picker would preselect a dead option.
    default = workspace.default_agent if any(item["name"] == workspace.default_agent for item in available) else (
        available[0]["name"] if available else None
    )
    entry["project_id"] = workspace.id
    entry["default_agent"] = default
    entry["agents"] = apps
    entry["available_agents"] = [item["name"] for item in available]
    entry["runnable"] = bool(available) and entry.get("status", "ok") == "ok"
    sessions = _sessions(app).list_for_project(workspace.id, limit=1)
    entry["last_session_id"] = sessions[0].session_id if sessions else None
    entry["source"] = source
    entry["source_agents"] = list(source_agents or [])
    entry["last_active_at"] = last_active_at or (sessions[0].updated_at if sessions else None)
    entry["pinned"] = workspace.id in (app.config.pinned_project_ids or [])
    entry["hidden"] = workspace.id in (app.config.hidden_project_ids or [])
    return entry


@router.get("/bridge/projects")
def list_projects(
    request: Request,
    refresh: bool = Query(default=False),
    include_hidden: bool = Query(default=False),
) -> Dict[str, Any]:
    """Authorized + auto-discovered native agent projects, ordered by pinned & recent activity."""
    app = _desktop(request)
    infos = app.registry.discover(refresh=refresh)
    apps = [info.to_dict() for info in infos]
    available_names = [item["name"] for item in apps if item.get("available")]
    discovered = _discovery(app).discover_projects(available_agents=available_names)
    discovered_by_path = {_canonical_path(item["path"]): item for item in discovered}

    entries: List[Dict[str, Any]] = []
    seen_paths: set[str] = set()
    for workspace in app.config.allowed_workspaces:
        cpath = _canonical_path(workspace.path)
        seen_paths.add(cpath)
        native_meta = discovered_by_path.get(cpath)
        entries.append(
            _project_entry(
                app,
                workspace,
                apps,
                source="workspace",
                source_agents=native_meta.get("source_agents") if native_meta else [],
                last_active_at=native_meta.get("last_active_at") if native_meta else None,
            )
        )

    for item in discovered:
        cpath = _canonical_path(item["path"])
        if cpath in seen_paths:
            continue
        seen_paths.add(cpath)
        pseudo_ws = type(
            "_DiscoveredWorkspace",
            (),
            {
                "id": item["project_id"],
                "name": item["name"],
                "path": item["path"],
                "default_agent": (item.get("source_agents") or ["opencode"])[0],
            },
        )()
        entries.append(
            _project_entry(
                app,
                pseudo_ws,
                apps,
                source="discovered",
                source_agents=item.get("source_agents") or [],
                last_active_at=item.get("last_active_at"),
            )
        )

    hidden_count = sum(1 for item in entries if item.get("hidden"))
    if not include_hidden:
        entries = [item for item in entries if not item.get("hidden")]

    entries.sort(
        key=lambda item: (1 if item.get("pinned") else 0, item.get("last_active_at") or ""),
        reverse=True,
    )
    return {
        "projects": entries,
        "count": len(entries),
        "hidden_count": hidden_count,
        "runnable_count": sum(1 for entry in entries if entry["runnable"]),
        "agents": apps,
        "available_agents": available_names,
        "device_name": app.config.device_name,
        "platform": platform_name(),
    }


@router.put("/bridge/projects/{project_id}/visibility")
def update_project_visibility(
    request: Request,
    project_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Pin/unpin or hide/unhide a project in desktop config."""
    app = _desktop(request)
    pid = _clean(project_id, "project_id", 128, required=True)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"pinned", "hidden"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")

    pinned_ids = list(app.config.pinned_project_ids or [])
    hidden_ids = list(app.config.hidden_project_ids or [])

    if "pinned" in body:
        want_pin = bool(body["pinned"])
        pinned_ids = [x for x in pinned_ids if x != pid]
        if want_pin:
            pinned_ids.insert(0, pid)

    if "hidden" in body:
        want_hide = bool(body["hidden"])
        hidden_ids = [x for x in hidden_ids if x != pid]
        if want_hide:
            hidden_ids.append(pid)

    updated = app.store.update({
        "pinned_project_ids": pinned_ids,
        "hidden_project_ids": hidden_ids,
    })
    return {
        "project_id": pid,
        "pinned": pid in updated.pinned_project_ids,
        "hidden": pid in updated.hidden_project_ids,
        "pinned_project_ids": list(updated.pinned_project_ids),
        "hidden_project_ids": list(updated.hidden_project_ids),
    }


@router.get("/bridge/projects/{project_id}/git-diff")
def get_project_git_diff(request: Request, project_id: str) -> Dict[str, Any]:
    """Read-only ``git diff --stat`` summary for a project workspace."""
    app = _desktop(request)
    workspace = _project_or_404(app, project_id, auto_authorize=False)
    ws_path = Path(workspace.path)
    if not ws_path.is_dir():
        return {
            "project_id": workspace.id,
            "is_git_repo": False,
            "branch": "",
            "diff_stat": "",
            "changed_files": [],
            "summary": "工作区目录不可用",
        }

    def _run_git(args: List[str]) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", *args],
            cwd=str(ws_path),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=5,
            **hidden_window_kwargs(),
        )

    try:
        inside = _run_git(["rev-parse", "--is-inside-work-tree"])
        if inside.returncode != 0 or inside.stdout.strip().lower() != "true":
            return {
                "project_id": workspace.id,
                "is_git_repo": False,
                "branch": "",
                "diff_stat": "",
                "changed_files": [],
                "summary": "非 Git 仓库",
            }
        branch_res = _run_git(["rev-parse", "--abbrev-ref", "HEAD"])
        branch = branch_res.stdout.strip() if branch_res.returncode == 0 else ""
        status_res = _run_git(["status", "--short"])
        changed_files = [
            line.rstrip()
            for line in (status_res.stdout or "").splitlines()
            if line.strip()
        ][:80]
        diff_res = _run_git(["diff", "--stat"])
        diff_stat = (diff_res.stdout or "").strip()
        summary = f"分支 {branch or 'HEAD'} · {len(changed_files)} 个变更文件" if changed_files else f"分支 {branch or 'HEAD'} · 工作区干净"
        return {
            "project_id": workspace.id,
            "is_git_repo": True,
            "branch": branch,
            "diff_stat": diff_stat,
            "changed_files": changed_files,
            "summary": summary,
        }
    except (OSError, subprocess.SubprocessError):
        return {
            "project_id": workspace.id,
            "is_git_repo": False,
            "branch": "",
            "diff_stat": "",
            "changed_files": [],
            "summary": "无法读取 Git 状态",
        }


@router.get("/bridge/projects/{project_id}")
def get_project(request: Request, project_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    workspace = _project_or_404(app, project_id)
    apps = [info.to_dict() for info in app.registry.discover()]
    entry = _project_entry(app, workspace, apps)
    active = [
        run
        for run in app.engine.list_runs(limit=50)["runs"]
        if run["workspace_id"] == workspace.id and run["status"] in ACTIVE_STATES
    ]
    entry["active_runs"] = active
    entry["sessions"] = [
        session.public(with_turns=False) for session in _sessions(app).list_for_project(workspace.id, limit=10)
    ]
    return entry


@router.get("/bridge/projects/{project_id}/native-sessions")
def list_native_sessions(
    request: Request,
    project_id: str,
    limit: int = Query(default=30, ge=1, le=100),
) -> Dict[str, Any]:
    app = _desktop(request)
    workspace = _project_or_404(app, project_id, auto_authorize=False)
    available_names = [info.name for info in app.registry.discover() if info.available]
    sessions = _discovery(app).list_sessions(
        workspace.path,
        available_agents=available_names,
        limit=limit,
    )
    return {
        "project_id": workspace.id,
        "sessions": sessions,
        "count": len(sessions),
    }


@router.get("/bridge/native-sessions/{agent}/{session_id}/messages")
def get_native_session_messages(
    request: Request,
    agent: str,
    session_id: str,
    limit: int = Query(default=50, ge=1, le=200),
) -> Dict[str, Any]:
    app = _desktop(request)
    clean_agent = _clean(agent, "agent", 32, required=True)
    clean_sid = _clean(session_id, "session_id", 128, required=True)
    return _discovery(app).get_session_messages(clean_agent, clean_sid, limit=limit)


@router.post("/bridge/projects/{project_id}/messages")
def post_project_message(
    request: Request, project_id: str, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Append a message to a conversation, creating it on first use.

    Two modes, explicitly requested rather than inferred:

    * no ``session_id`` → new conversation (the caller then gets ``session_id``);
    * with ``session_id`` → the message is appended and the conversation's
      project/agent pairing is enforced, so a client cannot retarget a session.

    It does **not** start a run: the phone sends a message, then calls
    ``/sessions/{id}/runs`` (so a user can type while the previous turn is still
    finishing, and so a retry of the send cannot spawn two processes).
    """
    app = _desktop(request)
    workspace = _project_or_404(app, project_id, auto_authorize=True)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"message", "session_id", "agent", "native_session_id"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    message = _clean(body.get("message"), "message", MAX_MESSAGE, required=True)
    if len(message) > MAX_PROMPT:
        raise BadRequest("invalid_request", f"message 长度不得超过 {MAX_PROMPT}")
    session_id = _clean(body.get("session_id"), "session_id", 64)
    agent = _clean(body.get("agent"), "agent", 32)
    native_session_id = _clean(body.get("native_session_id"), "native_session_id", 128) or None

    store = _sessions(app)
    if session_id:
        if not SESSION_ID_RE.match(session_id):
            raise BadRequest("invalid_request", "session_id 非法")
        try:
            session = store.get(session_id)
        except SessionError as exc:
            raise ApiError(exc.status, exc.code, exc.message) from exc
        if session.project_id != workspace.id:
            raise BadRequest("invalid_request", "该会话属于另一个项目")
        if agent and agent != session.agent:
            raise BadRequest("invalid_request", "该会话已绑定其他 Agent，请新建会话")
        if native_session_id and not session.native_session_id:
            session.native_session_id = native_session_id
        store.append_turn(session.session_id, "user", message)
        return {
            "session_id": session.session_id,
            "project_id": session.project_id,
            "agent": session.agent,
            "accepted": True,
            "turn_count": len(store.get(session.session_id).turns),
            "native_session_id": session.native_session_id,
        }

    resolved_agent = agent or workspace.default_agent
    try:
        info = app.registry.detect(resolved_agent)
    except AdapterError as exc:
        raise ApiError(exc.status, exc.code, exc.message) from exc
    if not info.available:
        raise ApiError(503, "agent_unavailable", f"{info.label} 在本机不可用: {info.reason}")
    session = store.create(
        workspace.id,
        resolved_agent,
        message,
        native_session_id=native_session_id,
    )
    store.append_turn(session.session_id, "user", message)
    return {
        "session_id": session.session_id,
        "project_id": session.project_id,
        "agent": session.agent,
        "accepted": True,
        "turn_count": 1,
        "supports_resume": bool(info.supports_resume),
        "native_session_id": session.native_session_id,
    }


@router.get("/bridge/sessions")
def list_sessions(
    request: Request,
    project_id: Optional[str] = Query(default=None),
    limit: int = Query(default=20),
) -> Dict[str, Any]:
    app = _desktop(request)
    sessions = _sessions(app).list_for_project(project_id or "", limit=limit)
    return {
        "sessions": [session.public(with_turns=False) for session in sessions],
        "count": len(sessions),
    }


@router.get("/bridge/sessions/{session_id}")
def get_session(request: Request, session_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    try:
        session = _sessions(app).get(session_id)
    except SessionError as exc:
        raise ApiError(exc.status, exc.code, exc.message) from exc
    # Before serialising: a finished run's answer belongs in the transcript the
    # phone re-attaches to, otherwise reopening a conversation shows the questions
    # and none of the replies.
    materialize_last_run(app, session)
    payload = session.public()
    if session.last_run_id:
        try:
            payload["last_run"] = app.engine.get(session.last_run_id, with_log=False)
        except ApiError:
            payload["last_run"] = None
    else:
        payload["last_run"] = None
    return payload


@router.delete("/bridge/sessions/{session_id}")
def delete_session(request: Request, session_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    if not _sessions(app).delete(session_id):
        raise NotFound("session_not_found", "会话不存在或已过期")
    return {"deleted": True, "session_id": session_id}


@router.post("/bridge/sessions/{session_id}/runs", status_code=202)
def post_session_run(
    request: Request, session_id: str, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Execute the next turn of a conversation.

    The prompt handed to the CLI is the *latest user message*, prefixed with a
    folded transcript **only** when the adapter cannot resume by itself. Passing a
    fake ``--resume`` to a CLI that has no such flag would fail the run outright,
    so capability is read from the adapter, never guessed.
    """
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"model", "timeout_seconds", "require_approval", "native_session_id"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    try:
        session = _sessions(app).get(session_id)
    except SessionError as exc:
        raise ApiError(exc.status, exc.code, exc.message) from exc
    workspace = _project_or_404(app, session.project_id, auto_authorize=True)

    user_turns = [turn for turn in session.turns if turn.role == "user" and turn.text.strip()]
    if not user_turns:
        raise BadRequest("invalid_request", "该会话还没有用户消息，请先发送一条")

    info = app.registry.detect(session.agent)
    if not info.available:
        raise ApiError(503, "agent_unavailable", f"{info.label} 在本机不可用: {info.reason}")
    native_session_id = (
        _clean(body.get("native_session_id"), "native_session_id", 128) or session.native_session_id or None
    )
    last_user = user_turns[-1].text.strip()
    prompt = last_user if info.supports_resume else build_context_prompt(session, last_user)

    run_payload: Dict[str, Any] = {
        "workspace_id": workspace.id,
        "prompt": prompt,
        "agent": session.agent,
    }
    if info.supports_resume and native_session_id:
        run_payload["options"] = {"native_session_id": native_session_id}
    if body.get("model") is not None:
        run_payload["model"] = body["model"]
    if body.get("timeout_seconds") is not None:
        run_payload["timeout_seconds"] = body["timeout_seconds"]
    if body.get("require_approval") is not None:
        run_payload["require_approval"] = bool(body["require_approval"])
    created = app.engine.create_run(run_payload)
    _sessions(app).touch_run(session.session_id, created["run_id"], created["status"])
    return {
        "session_id": session.session_id,
        "project_id": workspace.id,
        "agent": session.agent,
        "supports_resume": bool(info.supports_resume),
        "run": created,
    }


__all__ = ["router"]
