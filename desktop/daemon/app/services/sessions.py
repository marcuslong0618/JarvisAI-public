"""Remote project + agent conversation surface for the phone (modules B/D).

The engine already knows how to run one agent process in one workspace. What the
phone needs is a *conversation*, not a process: pick a project, see which agents
can run there, keep talking with ``session_id`` continuity, and approve risky
steps without re-reading JSON.

This module adds that layer without touching the engine's state machine:

* ``GET  /api/v1/bridge/projects``
      one entry per authorized workspace, each with its own agent list (probed,
      not assumed) and its busy/lock state, so the phone's picker can be honest.
* ``GET  /api/v1/bridge/projects/{project_id}``
      one project in detail (agents, git summary, current run).
* ``POST /api/v1/bridge/projects/{project_id}/messages``
      send a message. With no ``session_id`` a conversation is created; with one,
      the message is appended and the *same* project/agent pairing is enforced.
* ``GET  /api/v1/bridge/sessions`` / ``GET /api/v1/bridge/sessions/{id}``
      list and inspect conversations (transcript + last run).
* ``POST /api/v1/bridge/sessions/{id}/runs``
      execute the next turn (delegates to the engine, keeping PB-1 intact).

Transcript persistence
----------------------
Sessions live in ``~/.jarvis-desktop/sessions.json`` (atomic, ``0600``) so a
daemon restart does not erase what the operator said. They are *not* the JME:
memory is long-term, sessions are transport-level conversation state, and mixing
them would let a chat transcript leak into memory retrieval.

Continuity is honest: each CLI here is invoked non-interactively, so ``--resume``
is only passed for adapters that declare it. The transcript is the authoritative
record of the conversation either way, and ``next_prompt`` carries the recent
turns so a stateless CLI still answers in context.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
import tempfile
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from ..config import atomic_write_private

SESSIONS_FILENAME = "sessions.json"
MAX_SESSIONS = 64
MAX_TURNS = 40
MAX_MESSAGE = 20_000
MAX_TITLE = 80
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
#: How many previous turns are folded into ``next_prompt`` for stateless CLIs.
CONTEXT_TURNS = 6


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class SessionError(Exception):
    """Failure carrying the HTTP status the router returns."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = int(status)
        self.code = code
        self.message = message


@dataclass
class Turn:
    role: str  # "user" | "agent"
    text: str
    at: str
    run_id: Optional[str] = None
    status: Optional[str] = None


@dataclass
class Session:
    session_id: str
    project_id: str
    agent: str
    title: str
    created_at: str
    updated_at: str
    turns: List[Turn] = field(default_factory=list)
    last_run_id: Optional[str] = None
    native_session_id: Optional[str] = None

    def public(self, with_turns: bool = True) -> Dict[str, Any]:
        data: Dict[str, Any] = {
            "session_id": self.session_id,
            "project_id": self.project_id,
            "agent": self.agent,
            "title": self.title,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "turn_count": len(self.turns),
            "last_run_id": self.last_run_id,
            "native_session_id": self.native_session_id,
        }
        if with_turns:
            data["turns"] = [asdict(turn) for turn in self.turns[-MAX_TURNS:]]
        return data


class SessionStore:
    """Thread-safe, on-disk conversation transcripts."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.RLock()
        self._sessions: Dict[str, Session] = {}
        self._load()

    # ------------------------------------------------------------------ storage
    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            # Corrupt transcripts must not stop the daemon from starting; the file
            # is left on disk for inspection rather than silently overwritten.
            return
        items = raw.get("sessions") if isinstance(raw, dict) else None
        if not isinstance(items, list):
            return
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                turns = [
                    Turn(
                        role=str(entry.get("role") or "user"),
                        text=str(entry.get("text") or "")[:MAX_MESSAGE],
                        at=str(entry.get("at") or utc_now()),
                        run_id=(str(entry["run_id"]) if entry.get("run_id") else None),
                        status=(str(entry["status"]) if entry.get("status") else None),
                    )
                    for entry in (item.get("turns") or [])
                    if isinstance(entry, dict)
                ]
                session = Session(
                    session_id=str(item["session_id"]),
                    project_id=str(item["project_id"]),
                    agent=str(item.get("agent") or ""),
                    title=str(item.get("title") or "")[:MAX_TITLE],
                    created_at=str(item.get("created_at") or utc_now()),
                    updated_at=str(item.get("updated_at") or utc_now()),
                    turns=turns,
                    last_run_id=(str(item["last_run_id"]) if item.get("last_run_id") else None),
                    native_session_id=(
                        str(item["native_session_id"]) if item.get("native_session_id") else None
                    ),
                )
            except KeyError:
                continue
            self._sessions[session.session_id] = session

    def _save_locked(self) -> None:
        payload = {
            "version": 1,
            "sessions": [
                {
                    **{key: value for key, value in asdict(session).items() if key != "turns"},
                    "turns": [asdict(turn) for turn in session.turns],
                }
                for session in self._sessions.values()
            ],
        }
        atomic_write_private(
            self.path,
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        )

    # ------------------------------------------------------------------- mutate
    def create(
        self,
        project_id: str,
        agent: str,
        first_message: str = "",
        native_session_id: Optional[str] = None,
    ) -> Session:
        now = utc_now()
        session = Session(
            session_id=secrets.token_hex(8),
            project_id=str(project_id or ""),
            agent=str(agent or ""),
            title=(first_message or "").strip().splitlines()[0][:MAX_TITLE] if first_message else "新会话",
            created_at=now,
            updated_at=now,
            native_session_id=(str(native_session_id).strip() if native_session_id else None),
        )
        with self._lock:
            self._sessions[session.session_id] = session
            while len(self._sessions) > MAX_SESSIONS:
                oldest = min(self._sessions.values(), key=lambda item: item.updated_at)
                self._sessions.pop(oldest.session_id, None)
            self._save_locked()
        return session

    def append_turn(
        self,
        session_id: str,
        role: str,
        text: str,
        run_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> Turn:
        turn = Turn(role=role, text=str(text or "")[:MAX_MESSAGE], at=utc_now(), run_id=run_id, status=status)
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                raise SessionError(404, "session_not_found", "会话不存在或已过期")
            session.turns.append(turn)
            if len(session.turns) > MAX_TURNS * 4:
                session.turns = session.turns[-MAX_TURNS * 4 :]
            session.updated_at = turn.at
            if run_id:
                session.last_run_id = run_id
            if not session.title or session.title == "新会话":
                session.title = turn.text.strip().splitlines()[0][:MAX_TITLE] or session.title
            self._save_locked()
        return turn

    def touch_run(self, session_id: str, run_id: str, status: str, output: str = "") -> None:
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                return
            session.last_run_id = run_id
            session.updated_at = utc_now()
            if output:
                session.turns.append(
                    Turn(role="agent", text=output[:MAX_MESSAGE], at=utc_now(), run_id=run_id, status=status)
                )
            self._save_locked()

    # --------------------------------------------------------------------- read
    def get(self, session_id: str) -> Session:
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                raise SessionError(404, "session_not_found", "会话不存在或已过期")
            return session

    def list_for_project(self, project_id: str, limit: int = 20) -> List[Session]:
        with self._lock:
            items = [
                session
                for session in self._sessions.values()
                if not project_id or session.project_id == str(project_id)
            ]
            return sorted(items, key=lambda item: item.updated_at, reverse=True)[: max(1, min(limit, 100))]

    def delete(self, session_id: str) -> bool:
        with self._lock:
            removed = self._sessions.pop(str(session_id or ""), None)
            if removed is None:
                return False
            self._save_locked()
        return True


def build_context_prompt(session: Session, message: str) -> str:
    """Fold recent turns into one prompt for a stateless CLI.

    Only ``user``/``agent`` text is included — never a run's raw log, which can be
    thousands of lines and would crowd out the actual conversation.

    The trailing user turn **is** the message being sent, so it is dropped before
    folding: keeping it would duplicate the instruction (once inside the transcript,
    once as the final question) and, on the very first turn of a session, would wrap
    the only instruction in boilerplate. That is not cosmetic — a CLI whose first
    argv token selects a subcommand would misread the boilerplate as one, and a fresh
    conversation would fail for no reason the operator could see.
    """
    turns = [turn for turn in session.turns if turn.text.strip()]
    if turns and turns[-1].role == "user" and turns[-1].text.strip() == str(message or "").strip():
        turns = turns[:-1]
    history = turns[-CONTEXT_TURNS * 2 :]
    if not history:
        return message
    lines = ["以下是本次会话最近的内容，仅用于保持上下文连续性："]
    for turn in history:
        speaker = "用户" if turn.role == "user" else "助手"
        lines.append(f"{speaker}: {turn.text.strip()[:2000]}")
    lines.append("")
    lines.append(f"用户: {message}")
    lines.append("助手:")
    return "\n".join(lines)


__all__ = [
    "SessionError",
    "SessionStore",
    "Session",
    "Turn",
    "SESSION_ID_RE",
    "SESSIONS_FILENAME",
    "build_context_prompt",
    "MAX_MESSAGE",
    "is_safe_project_path",
    "native_project_id",
    "NativeSessionDiscovery",
]


_FORBIDDEN_POSIX_PREFIXES = (
    "/System",
    "/bin",
    "/sbin",
    "/usr",
    "/etc",
    "/tmp",
    "/private/tmp",
    "/var/tmp",
    "/private/var/tmp",
    "/private/etc",
    "/private/var/db",
    "/private/var/root",
    "/var/db",
    "/var/root",
    "/Library",
)


def _read_only_uri(path: Path) -> str:
    """``file:`` URI with ``mode=ro`` that SQLite accepts for any Windows/POSIX path.

    A raw ``file:D:\\中文 目录\\opencode.db?mode=ro`` is not a valid URI (drive letter looks like a
    scheme, spaces and ``%`` are unescaped). :meth:`pathlib.Path.as_uri` yields the canonical
    percent-encoded ``file:///D:/...`` form.
    """
    try:
        return Path(path).resolve().as_uri() + "?mode=ro"
    except (ValueError, OSError):
        return f"file:{Path(path).as_posix()}?mode=ro"


def _windows_protected_roots() -> List[str]:
    """OS directories a project must never be registered under (Windows only).

    Read from the environment first so a non-``C:`` system drive is still covered, with the
    conventional ``C:`` locations as a floor.
    """
    roots: List[str] = []
    for var in ("SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData"):
        value = os.environ.get(var)
        if value:
            roots.append(value)
    roots += [r"C:\Windows", r"C:\Program Files", r"C:\Program Files (x86)", r"C:\ProgramData"]
    return roots


def _is_windows_protected(resolved: Path) -> bool:
    """True for a drive/share root or anything inside a Windows system directory."""
    if os.name != "nt":
        return False
    # ``D:\\`` and ``\\\\server\\share\\`` are their own parent: a whole drive is never a project.
    if resolved.parent == resolved:
        return True
    key = os.path.normcase(str(resolved))
    for root in _windows_protected_roots():
        base = os.path.normcase(os.path.normpath(root))
        if key == base or key.startswith(base + os.sep):
            return True
    return False


def is_safe_project_path(raw_path: str) -> bool:
    """Filter out root, OS/system directories, sensitive dotdirs, and missing paths."""
    text = str(raw_path or "").strip()
    if not text or "\x00" in text:
        return False
    normalized_raw = text.replace("\\", "/").lower()
    if normalized_raw in ("/", "c:/", "c:") or normalized_raw.startswith(
        ("c:/windows", "c:/program files", "c:/programdata")
    ):
        return False
    for prefix in _FORBIDDEN_POSIX_PREFIXES:
        if normalized_raw == prefix or normalized_raw.startswith(prefix + "/"):
            return False
    try:
        resolved = Path(text).expanduser().resolve()
    except OSError:
        return False
    if not resolved.is_dir():
        return False
    try:
        if resolved == Path(tempfile.gettempdir()).resolve():
            return False
    except OSError:
        pass
    posix = str(resolved)
    if posix == "/":
        return False
    if _is_windows_protected(resolved):
        return False
    home = Path.home().resolve()
    if resolved == home:
        return False
    for forbidden_home_sub in (".ssh", ".gnupg", ".aws", ".kube"):
        target = home / forbidden_home_sub
        if resolved == target or target in resolved.parents:
            return False
    for prefix in _FORBIDDEN_POSIX_PREFIXES:
        if posix == prefix or posix.startswith(prefix + "/"):
            return False
    return True


def native_project_id(path: str) -> str:
    """Deterministic project_id for an auto-discovered workspace directory."""
    try:
        canonical = str(Path(path).expanduser().resolve())
    except OSError:
        canonical = str(path or "").strip()
    return "native_" + hashlib.sha1(canonical.encode("utf-8")).hexdigest()[:12]


def _epoch_ms_to_iso(value: Any) -> str:
    try:
        ms = float(value)
    except (TypeError, ValueError):
        return utc_now()
    if ms <= 0:
        return utc_now()
    seconds = ms / 1000.0 if ms > 1e11 else ms
    return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _extract_text_blocks(raw: Any) -> str:
    if isinstance(raw, str):
        return raw.strip()
    if isinstance(raw, list):
        parts: List[str] = []
        for item in raw:
            if isinstance(item, str) and item.strip():
                parts.append(item.strip())
            elif isinstance(item, dict) and item.get("type") in ("text", "input_text", "output_text"):
                t = item.get("text")
                if isinstance(t, str) and t.strip():
                    parts.append(t.strip())
        return "\n".join(parts).strip()
    if isinstance(raw, dict):
        if isinstance(raw.get("text"), str):
            return raw["text"].strip()
        if "content" in raw:
            return _extract_text_blocks(raw["content"])
    return ""


class NativeSessionDiscovery:
    """Read-only inspector for native CLI agent projects, sessions, and transcripts."""

    def __init__(
        self,
        *,
        opencode_db: Optional[Path] = None,
        claude_projects_dir: Optional[Path] = None,
        codex_sessions_dir: Optional[Path] = None,
        dsh_sessions_dir: Optional[Path] = None,
    ) -> None:
        home = Path(os.environ.get("HOME") or str(Path.home()))
        self.opencode_db = opencode_db or (home / ".local" / "share" / "opencode" / "opencode.db")
        self.claude_projects_dir = claude_projects_dir or (home / ".claude" / "projects")
        self.codex_sessions_dir = codex_sessions_dir or (home / ".codex" / "sessions")
        self.dsh_sessions_dir = dsh_sessions_dir or (home / ".dsh" / "sessions")

    # --------------------------------------------------------------- discovery
    def discover_projects(self, available_agents: Optional[Iterable[str]] = None) -> List[Dict[str, Any]]:
        allowed = set(available_agents) if available_agents is not None else None
        by_path: Dict[str, Dict[str, Any]] = {}

        def record(path: str, agent: str, updated_at: str, name: Optional[str] = None) -> None:
            if allowed is not None and agent not in allowed:
                return
            if not is_safe_project_path(path):
                return
            canonical = str(Path(path).expanduser().resolve())
            existing = by_path.get(canonical)
            if existing is None:
                by_path[canonical] = {
                    "project_id": native_project_id(canonical),
                    "name": (name or Path(canonical).name or canonical),
                    "path": canonical,
                    "source": "discovered",
                    "source_agents": [agent],
                    "last_active_at": updated_at,
                }
            else:
                if agent not in existing["source_agents"]:
                    existing["source_agents"].append(agent)
                if updated_at > (existing.get("last_active_at") or ""):
                    existing["last_active_at"] = updated_at

        for item in self._opencode_projects():
            record(item["path"], "opencode", item["updated_at"], item.get("name"))
        for item in self._claude_projects():
            record(item["path"], "claude_code", item["updated_at"])
        for item in self._codex_projects():
            record(item["path"], "codex", item["updated_at"])
        for item in self._dsh_projects():
            record(item["path"], "dsh", item["updated_at"])

        return sorted(by_path.values(), key=lambda entry: entry.get("last_active_at") or "", reverse=True)

    def list_sessions(
        self,
        project_path: str,
        *,
        available_agents: Optional[Iterable[str]] = None,
        limit: int = 30,
    ) -> List[Dict[str, Any]]:
        try:
            canonical = str(Path(project_path).expanduser().resolve())
        except OSError:
            return []
        allowed = set(available_agents) if available_agents is not None else None
        out: List[Dict[str, Any]] = []
        if allowed is None or "opencode" in allowed:
            out.extend(self._opencode_sessions(canonical, limit=limit))
        if allowed is None or "claude_code" in allowed:
            out.extend(self._claude_sessions(canonical, limit=limit))
        if allowed is None or "codex" in allowed:
            out.extend(self._codex_sessions(canonical, limit=limit))
        if allowed is None or "dsh" in allowed:
            out.extend(self._dsh_sessions(canonical, limit=limit))
        out.sort(key=lambda item: item.get("updated_at") or "", reverse=True)
        return out[: max(1, min(limit, 100))]

    def get_session_messages(
        self, agent: str, session_id: str, *, limit: int = 50
    ) -> Dict[str, Any]:
        clamped = max(1, min(int(limit or 50), 200))
        if agent == "opencode":
            return self._opencode_messages(session_id, limit=clamped)
        if agent == "claude_code":
            return self._claude_messages(session_id, limit=clamped)
        if agent == "codex":
            return self._codex_messages(session_id, limit=clamped)
        return {"agent": agent, "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}

    # ---------------------------------------------------------------- opencode
    def _open_opencode_ro(self) -> Optional[sqlite3.Connection]:
        if not self.opencode_db.is_file():
            return None
        try:
            con = sqlite3.connect(_read_only_uri(self.opencode_db), uri=True, timeout=1.5)
            con.row_factory = sqlite3.Row
            return con
        except sqlite3.Error:
            return None

    @staticmethod
    def _opencode_tables(con: sqlite3.Connection) -> set[str]:
        return {
            row[0]
            for row in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        }

    def _opencode_projects(self) -> List[Dict[str, Any]]:
        con = self._open_opencode_ro()
        if con is None:
            return []
        try:
            tables = self._opencode_tables(con)
            if "project" not in tables:
                return []
            sess_table = "session_v2" if "session_v2" in tables else ("session" if "session" in tables else None)
            if sess_table:
                rows = con.execute(
                    f"""
                    SELECT p.worktree AS worktree, p.name AS name,
                           COALESCE(MAX(s.time_updated), p.time_updated) AS ts
                    FROM project p
                    LEFT JOIN {sess_table} s ON s.project_id = p.id
                    GROUP BY p.id
                    """
                ).fetchall()
            else:
                rows = con.execute("SELECT worktree, name, time_updated AS ts FROM project").fetchall()
            return [
                {
                    "path": str(row["worktree"]),
                    "name": row["name"],
                    "updated_at": _epoch_ms_to_iso(row["ts"]),
                }
                for row in rows
                if row["worktree"]
            ]
        except sqlite3.Error:
            return []
        finally:
            con.close()

    def _opencode_sessions(self, canonical_path: str, *, limit: int) -> List[Dict[str, Any]]:
        con = self._open_opencode_ro()
        if con is None:
            return []
        try:
            tables = self._opencode_tables(con)
            sess_table = "session_v2" if "session_v2" in tables else ("session" if "session" in tables else None)
            if not sess_table:
                return []
            msg_table = "session_message" if "session_message" in tables else ("message" if "message" in tables else None)
            archived_clause = "AND s.time_archived IS NULL" if sess_table == "session_v2" else ""
            if msg_table:
                rows = con.execute(
                    f"""
                    SELECT s.id, s.title, s.time_created, s.time_updated,
                           COUNT(m.id) AS msg_count
                    FROM {sess_table} s
                    LEFT JOIN project p ON p.id = s.project_id
                    LEFT JOIN {msg_table} m ON m.session_id = s.id AND m.type IN ('user', 'assistant')
                    WHERE (s.directory = ? OR p.worktree = ?) {archived_clause}
                    GROUP BY s.id
                    ORDER BY s.time_updated DESC
                    LIMIT ?
                    """,
                    (canonical_path, canonical_path, limit),
                ).fetchall()
            else:
                rows = con.execute(
                    f"""
                    SELECT s.id, s.title, s.time_created, s.time_updated, 0 AS msg_count
                    FROM {sess_table} s
                    LEFT JOIN project p ON p.id = s.project_id
                    WHERE (s.directory = ? OR p.worktree = ?) {archived_clause}
                    ORDER BY s.time_updated DESC
                    LIMIT ?
                    """,
                    (canonical_path, canonical_path, limit),
                ).fetchall()
            return [
                {
                    "native_session_id": str(row["id"]),
                    "agent": "opencode",
                    "title": str(row["title"] or "").strip() or "OpenCode 会话",
                    "created_at": _epoch_ms_to_iso(row["time_created"]),
                    "updated_at": _epoch_ms_to_iso(row["time_updated"]),
                    "message_count": int(row["msg_count"] or 0),
                }
                for row in rows
            ]
        except sqlite3.Error:
            return []
        finally:
            con.close()

    def _opencode_messages(self, session_id: str, *, limit: int) -> Dict[str, Any]:
        con = self._open_opencode_ro()
        if con is None:
            return {"agent": "opencode", "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}
        try:
            tables = self._opencode_tables(con)
            msg_table = "session_message" if "session_message" in tables else ("message" if "message" in tables else None)
            part_table = "session_part" if "session_part" in tables else ("part" if "part" in tables else None)
            if not msg_table:
                return {"agent": "opencode", "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}
            rows = con.execute(
                f"""
                SELECT id, type, time_created, data
                FROM {msg_table}
                WHERE session_id = ? AND type IN ('user', 'assistant')
                ORDER BY seq ASC, time_created ASC
                """,
                (session_id,),
            ).fetchall()
            parts_by_msg: Dict[str, List[str]] = {}
            if part_table:
                part_rows = con.execute(
                    f"""
                    SELECT message_id, data
                    FROM {part_table}
                    WHERE session_id = ? AND type = 'text'
                    ORDER BY ordinal ASC
                    """,
                    (session_id,),
                ).fetchall()
                for pr in part_rows:
                    try:
                        pdata = json.loads(pr["data"])
                        text = str(pdata.get("text") or "").strip()
                    except (ValueError, TypeError, AttributeError):
                        text = ""
                    if text:
                        parts_by_msg.setdefault(str(pr["message_id"]), []).append(text)
            messages: List[Dict[str, Any]] = []
            for row in rows:
                msg_id = str(row["id"])
                role = "agent" if row["type"] == "assistant" else "user"
                text = "\n".join(parts_by_msg.get(msg_id, [])).strip()
                if not text:
                    try:
                        mdata = json.loads(row["data"])
                        text = _extract_text_blocks(mdata)
                    except (ValueError, TypeError):
                        text = ""
                if not text:
                    continue
                messages.append(
                    {
                        "role": role,
                        "text": text[:MAX_MESSAGE],
                        "at": _epoch_ms_to_iso(row["time_created"]),
                    }
                )
            total = len(messages)
            has_more = total > limit
            return {
                "agent": "opencode",
                "native_session_id": session_id,
                "messages": messages[-limit:],
                "total": total,
                "has_more": has_more,
            }
        except sqlite3.Error:
            return {"agent": "opencode", "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}
        finally:
            con.close()

    # ------------------------------------------------------------- claude code
    def _iter_claude_files(self) -> Iterable[Path]:
        if not self.claude_projects_dir.is_dir():
            return []
        try:
            return sorted(self.claude_projects_dir.glob("*/*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
        except OSError:
            return []

    @staticmethod
    def _parse_claude_jsonl(path: Path) -> Tuple[Optional[str], str, List[Dict[str, Any]]]:
        cwd: Optional[str] = None
        session_id = path.stem
        messages: List[Dict[str, Any]] = []
        try:
            with path.open("r", encoding="utf-8", errors="replace") as fh:
                for raw_line in fh:
                    line = raw_line.strip()
                    if not line:
                        continue
                    try:
                        obj = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(obj, dict):
                        continue
                    if cwd is None and isinstance(obj.get("cwd"), str):
                        cwd = obj["cwd"]
                    if isinstance(obj.get("sessionId"), str) and obj["sessionId"].strip():
                        session_id = obj["sessionId"].strip()
                    kind = obj.get("type")
                    if kind in ("user", "assistant"):
                        msg = obj.get("message")
                        text = _extract_text_blocks(msg if msg is not None else obj)
                        if text:
                            messages.append(
                                {
                                    "role": "agent" if kind == "assistant" else "user",
                                    "text": text[:MAX_MESSAGE],
                                    "at": str(obj.get("timestamp") or utc_now()),
                                }
                            )
        except OSError:
            return None, session_id, []
        return cwd, session_id, messages

    def _claude_projects(self) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for path in self._iter_claude_files():
            cwd, _, _ = self._parse_claude_jsonl(path)
            if cwd:
                items.append({"path": cwd, "updated_at": _epoch_ms_to_iso(path.stat().st_mtime)})
        return items

    def _claude_sessions(self, canonical_path: str, *, limit: int) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for path in self._iter_claude_files():
            cwd, session_id, messages = self._parse_claude_jsonl(path)
            if not cwd:
                continue
            try:
                if str(Path(cwd).expanduser().resolve()) != canonical_path:
                    continue
            except OSError:
                continue
            title = next((m["text"].splitlines()[0][:MAX_TITLE] for m in messages if m["role"] == "user"), "Claude 会话")
            updated = messages[-1]["at"] if messages else _epoch_ms_to_iso(path.stat().st_mtime)
            created = messages[0]["at"] if messages else updated
            out.append(
                {
                    "native_session_id": session_id,
                    "agent": "claude_code",
                    "title": title,
                    "created_at": created,
                    "updated_at": updated,
                    "message_count": len(messages),
                }
            )
            if len(out) >= limit:
                break
        return out

    def _claude_messages(self, session_id: str, *, limit: int) -> Dict[str, Any]:
        for path in self._iter_claude_files():
            _, parsed_id, messages = self._parse_claude_jsonl(path)
            if parsed_id == session_id or path.stem == session_id:
                total = len(messages)
                return {
                    "agent": "claude_code",
                    "native_session_id": session_id,
                    "messages": messages[-limit:],
                    "total": total,
                    "has_more": total > limit,
                }
        return {"agent": "claude_code", "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}

    # ------------------------------------------------------------------- codex
    def _iter_codex_files(self) -> Iterable[Path]:
        if not self.codex_sessions_dir.is_dir():
            return []
        try:
            return sorted(self.codex_sessions_dir.rglob("*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
        except OSError:
            return []

    @staticmethod
    def _parse_codex_jsonl(path: Path) -> Tuple[Optional[str], str, List[Dict[str, Any]]]:
        cwd: Optional[str] = None
        session_id = path.stem
        messages: List[Dict[str, Any]] = []
        try:
            with path.open("r", encoding="utf-8", errors="replace") as fh:
                for raw_line in fh:
                    line = raw_line.strip()
                    if not line:
                        continue
                    try:
                        obj = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(obj, dict):
                        continue
                    kind = obj.get("type")
                    payload = obj.get("payload") if isinstance(obj.get("payload"), dict) else obj
                    if kind == "session_meta":
                        if isinstance(payload.get("cwd"), str):
                            cwd = payload["cwd"]
                        if isinstance(payload.get("id"), str) and payload["id"].strip():
                            session_id = payload["id"].strip()
                    elif kind in ("event_msg", "response_item"):
                        role_raw = payload.get("role") or payload.get("type")
                        if role_raw in ("user", "user_message", "assistant", "agent_message"):
                            text = _extract_text_blocks(payload.get("content") or payload.get("message") or payload)
                            if text:
                                messages.append(
                                    {
                                        "role": "agent" if role_raw in ("assistant", "agent_message") else "user",
                                        "text": text[:MAX_MESSAGE],
                                        "at": str(obj.get("timestamp") or utc_now()),
                                    }
                                )
        except OSError:
            return None, session_id, []
        return cwd, session_id, messages

    def _codex_projects(self) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for path in self._iter_codex_files():
            cwd, _, _ = self._parse_codex_jsonl(path)
            if cwd:
                items.append({"path": cwd, "updated_at": _epoch_ms_to_iso(path.stat().st_mtime)})
        return items

    def _codex_sessions(self, canonical_path: str, *, limit: int) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for path in self._iter_codex_files():
            cwd, session_id, messages = self._parse_codex_jsonl(path)
            if not cwd:
                continue
            try:
                if str(Path(cwd).expanduser().resolve()) != canonical_path:
                    continue
            except OSError:
                continue
            title = next((m["text"].splitlines()[0][:MAX_TITLE] for m in messages if m["role"] == "user"), "Codex 会话")
            updated = messages[-1]["at"] if messages else _epoch_ms_to_iso(path.stat().st_mtime)
            created = messages[0]["at"] if messages else updated
            out.append(
                {
                    "native_session_id": session_id,
                    "agent": "codex",
                    "title": title,
                    "created_at": created,
                    "updated_at": updated,
                    "message_count": len(messages),
                }
            )
            if len(out) >= limit:
                break
        return out

    def _codex_messages(self, session_id: str, *, limit: int) -> Dict[str, Any]:
        for path in self._iter_codex_files():
            _, parsed_id, messages = self._parse_codex_jsonl(path)
            if parsed_id == session_id or path.stem == session_id:
                total = len(messages)
                return {
                    "agent": "codex",
                    "native_session_id": session_id,
                    "messages": messages[-limit:],
                    "total": total,
                    "has_more": total > limit,
                }
        return {"agent": "codex", "native_session_id": session_id, "messages": [], "total": 0, "has_more": False}

    # --------------------------------------------------------------------- dsh
    def _dsh_projects(self) -> List[Dict[str, Any]]:
        # 本机 dsh 会话为 .v4.jsonl.zstd 压缩且 headless 无 --resume，结构不明或压缩时优雅跳过。
        return []

    def _dsh_sessions(self, canonical_path: str, *, limit: int) -> List[Dict[str, Any]]:
        return []
