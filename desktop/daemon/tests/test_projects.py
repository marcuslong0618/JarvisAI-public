"""Modules B/D: remote projects and remote-agent conversations.

What is being pinned down here:

* ``/bridge/projects`` lists **authorized workspaces only** — the phone sees the
  operator's whitelist, never the filesystem — and each entry carries the agents
  that can *actually* run there (probed, not assumed) plus the engine's lock state;
* a project whose agent is missing is reported ``runnable: false`` instead of
  preselection of a dead option;
* a conversation keeps ``session_id`` continuity: message → run → message → run,
  and the second run's prompt carries the first turn's context **only** when the
  adapter cannot resume by itself (a fake ``--resume`` would fail a real CLI);
* a session is bound to one project and one agent: a client cannot retarget it;
* a session belonging to project A is invisible from project B;
* execution still goes through :class:`BridgeEngine`, so PB-1 holds: the exit
  status comes from ``Popen.wait()`` and a high-risk prompt parks in
  ``awaiting_approval`` before any process exists;
* transcripts are ``0600`` and survive a daemon restart.
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Callable, Dict, Iterator

import pytest
from fastapi.testclient import TestClient

from app.container import DesktopApp
from app.main import create_app
from app.services.sessions import (
    CONTEXT_TURNS,
    MAX_MESSAGE,
    SessionStore,
    build_context_prompt,
)

TERMINAL = {"completed", "failed", "cancelled"}


def wait_for(predicate: Callable[[], bool], timeout: float = 20.0, interval: float = 0.05) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return predicate()


@pytest.fixture()
def bridge(engine_env: DesktopApp) -> Iterator[TestClient]:
    app = create_app(engine_env.store, desktop=engine_env)
    with TestClient(app) as client:
        yield client


def headers(client: TestClient) -> Dict[str, str]:
    return {"Authorization": "Bearer " + client.app.state.desktop.store.config.api_token}


def projects(client: TestClient) -> Dict[str, Any]:
    response = client.get("/api/v1/bridge/projects", headers=headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def new_session(client: TestClient, message: str = "先看看这个仓库", project_id: str = "demo") -> Dict[str, Any]:
    response = client.post(
        f"/api/v1/bridge/projects/{project_id}/messages",
        headers=headers(client),
        json={"message": message},
    )
    assert response.status_code == 200, response.text
    return response.json()


def run_session(client: TestClient, session_id: str, **body: Any) -> Dict[str, Any]:
    response = client.post(
        f"/api/v1/bridge/sessions/{session_id}/runs",
        headers=headers(client),
        json=body,
    )
    return response


def wait_terminal(client: TestClient, session_id: str, timeout: float = 25.0) -> Dict[str, Any]:
    def done() -> bool:
        payload = client.get(f"/api/v1/bridge/sessions/{session_id}", headers=headers(client)).json()
        run = payload.get("last_run") or {}
        return run.get("status") in TERMINAL

    assert wait_for(done, timeout=timeout), (
        client.get(f"/api/v1/bridge/sessions/{session_id}", headers=headers(client)).json()
    )
    return client.get(f"/api/v1/bridge/sessions/{session_id}", headers=headers(client)).json()


# -------------------------------------------------------------------------- projects
def test_projects_lists_authorized_workspaces_only(bridge: TestClient, tmp_path: Path) -> None:
    outside = tmp_path / "not-authorized"
    outside.mkdir()
    payload = projects(bridge)
    assert payload["count"] == 1
    entry = payload["projects"][0]
    assert entry["project_id"] == "demo"
    assert entry["name"] == "Demo"
    assert entry["status"] == "ok"
    assert entry["runnable"] is True
    assert "fake" in entry["available_agents"]
    # The unregistered directory is not advertised in any shape.
    assert str(outside) not in json.dumps(payload)
    # Nor is any path outside the whitelist's own entry.
    assert [item["project_id"] for item in payload["projects"]] == ["demo"]


def test_projects_reports_agent_capabilities(bridge: TestClient) -> None:
    payload = projects(bridge)
    agents = {item["name"]: item for item in payload["agents"]}
    assert agents["fake"]["available"] is True
    assert agents["fake"]["supports_resume"] is False
    # The capability flag is present on every agent, so the phone can decide.
    assert all("supports_resume" in item for item in payload["agents"])


def test_project_detail_includes_sessions_and_lock_state(bridge: TestClient) -> None:
    created = new_session(bridge)
    detail = bridge.get("/api/v1/bridge/projects/demo", headers=headers(bridge)).json()
    assert detail["project_id"] == "demo"
    assert detail["locked"] is False
    assert detail["active_runs"] == []
    assert [item["session_id"] for item in detail["sessions"]] == [created["session_id"]]


def test_unknown_project_is_404_not_a_path_probe(bridge: TestClient) -> None:
    """A traversal attempt must not reach the handler at all.

    ``..%2F..%2Fetc`` decodes to extra path segments, so Starlette's router answers
    before our handler runs — which is the outcome we want: no workspace lookup is
    attempted with a caller-supplied path. A plain unknown id *does* reach the
    handler and gets the typed ``project_not_found``.

    The exact code depends on whether the console bundle is built: with a built
    ``desktop/web/dist`` the SPA catch-all answers unmatched ``/api/*`` paths with
    ``not_found``. Both are correct — neither reaches the handler, neither echoes
    the path.
    """
    traversal = bridge.get("/api/v1/bridge/projects/..%2F..%2Fetc", headers=headers(bridge))
    assert traversal.status_code == 404
    assert traversal.json()["error"]["code"] in ("project_not_found", "http_404", "not_found")
    assert "etc" not in traversal.json()["error"].get("message", "")

    plain = bridge.get("/api/v1/bridge/projects/no-such-project", headers=headers(bridge))
    assert plain.status_code == 404
    assert plain.json()["error"]["code"] == "project_not_found"
    # The refusal echoes nothing: the caller-supplied id is not reflected back into a
    # message that could end up in a log line.
    assert "no-such-project" not in json.dumps(plain.json())


def test_project_is_not_runnable_when_its_agent_is_missing(bridge: TestClient) -> None:
    bridge.app.state.desktop.store.update(
        {
            "allowed_workspaces": [
                {
                    "id": "demo",
                    "name": "Demo",
                    "path": bridge.app.state.desktop.config.allowed_workspaces[0].path,
                    "default_agent": "not-installed",
                }
            ]
        }
    )
    entry = projects(bridge)["projects"][0]
    assert entry["runnable"] is True  # another agent is available here
    # ...but the dead default must not be preselected.
    assert entry["default_agent"] == "fake"

    bridge.app.state.desktop.store.update(
        {"allowed_workspaces": [{"id": "demo", "name": "Demo",
                                 "path": entry["path"], "default_agent": "not-installed"}]}
    )
    bridge.app.state.desktop.registry._adapters = {}  # type: ignore[attr-defined]
    payload = projects(bridge)
    assert payload["projects"][0]["runnable"] is False
    assert payload["projects"][0]["default_agent"] is None
    assert payload["available_agents"] == []


# ------------------------------------------------------------------------- messaging
def test_first_message_creates_a_session(bridge: TestClient) -> None:
    created = new_session(bridge, "帮我看下 CI 为什么红了")
    assert created["accepted"] is True
    assert created["agent"] == "fake"
    assert created["project_id"] == "demo"
    assert created["turn_count"] == 1
    assert created["supports_resume"] is False
    session = bridge.get(
        f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
    ).json()
    assert session["title"] == "帮我看下 CI 为什么红了"
    assert [turn["role"] for turn in session["turns"]] == ["user"]
    assert session["last_run"] is None


def test_message_does_not_start_a_run(bridge: TestClient) -> None:
    """Sending is cheap and retryable; executing is neither."""
    created = new_session(bridge)
    session = bridge.get(
        f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
    ).json()
    assert session["last_run_id"] is None
    assert bridge.app.state.desktop.engine.list_runs()["runs"] == []


def test_second_message_continues_the_same_session(bridge: TestClient) -> None:
    created = new_session(bridge, "第一条")
    follow = bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "第二条", "session_id": created["session_id"]},
    ).json()
    assert follow["session_id"] == created["session_id"]
    assert follow["turn_count"] == 2
    session = bridge.get(
        f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
    ).json()
    assert [turn["text"] for turn in session["turns"]] == ["第一条", "第二条"]


def test_session_cannot_be_retargeted_to_another_agent(bridge: TestClient) -> None:
    created = new_session(bridge)
    response = bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "换个模型", "session_id": created["session_id"], "agent": "other"},
    )
    assert response.status_code == 400
    assert "Agent" in response.json()["error"]["message"]


def test_session_cannot_be_retargeted_to_another_project(bridge: TestClient, tmp_path: Path) -> None:
    other = tmp_path / "other"
    other.mkdir()
    (other / "README.md").write_text("# other\n", encoding="utf-8")
    demo_path = bridge.app.state.desktop.config.allowed_workspaces[0].path
    bridge.app.state.desktop.store.update(
        {
            "allowed_workspaces": [
                {"id": "demo", "name": "Demo", "path": demo_path, "default_agent": "fake"},
                {"id": "other", "name": "Other", "path": str(other), "default_agent": "fake"},
            ]
        }
    )
    created = new_session(bridge, project_id="demo")
    response = bridge.post(
        "/api/v1/bridge/projects/other/messages",
        headers=headers(bridge),
        json={"message": "串台", "session_id": created["session_id"]},
    )
    assert response.status_code == 400
    assert "另一个项目" in response.json()["error"]["message"]


def test_message_rejects_unknown_fields_and_oversize(bridge: TestClient) -> None:
    bad_field = bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "hi", "stowaway": True},
    )
    assert bad_field.status_code == 400
    oversize = bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "x" * (MAX_MESSAGE + 1)},
    )
    assert oversize.status_code == 400


def test_empty_message_is_refused(bridge: TestClient) -> None:
    response = bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "   "},
    )
    assert response.status_code == 400


# ----------------------------------------------------------------------------- runs
def test_run_executes_and_records_the_transcript(bridge: TestClient) -> None:
    created = new_session(bridge, "ok")
    response = run_session(bridge, created["session_id"])
    assert response.status_code == 202, response.text
    run = response.json()["run"]
    assert run["workspace_id"] == "demo"
    assert run["agent"] == "fake"
    finished = wait_terminal(bridge, created["session_id"])
    assert finished["last_run"]["status"] == "completed"
    assert finished["last_run"]["exit_code"] == 0
    assert finished["last_run_id"] == run["run_id"]


def test_run_without_a_user_message_is_refused(bridge: TestClient) -> None:
    session = bridge.app.state.desktop.sessions.create("demo", "fake", "")
    response = run_session(bridge, session.session_id)
    assert response.status_code == 400
    assert "还没有用户消息" in response.json()["error"]["message"]


def test_run_unknown_session_is_404(bridge: TestClient) -> None:
    response = run_session(bridge, "deadbeefdeadbeef")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "session_not_found"


def test_high_risk_prompt_parks_before_spawning(bridge: TestClient) -> None:
    """PB-1 + approval gate: no process exists while ``awaiting_approval``."""
    created = new_session(bridge, "rm -rf /tmp/everything")
    run = run_session(bridge, created["session_id"]).json()["run"]
    assert run["status"] == "awaiting_approval"
    assert run["approval_id"]
    assert run["risk_hits"]
    # Nothing has been executed: no started_at, no exit code, no pid.
    detail = bridge.get(f"/api/v1/bridge/runs/{run['run_id']}", headers=headers(bridge)).json()
    assert detail["started_at"] is None
    assert detail["exit_code"] is None


def test_context_is_folded_only_for_stateless_adapters(bridge: TestClient) -> None:
    created = new_session(bridge, "第一轮问题")
    run_session(bridge, created["session_id"])
    wait_terminal(bridge, created["session_id"])
    bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "第二轮问题", "session_id": created["session_id"]},
    )
    session = bridge.app.state.desktop.sessions.get(created["session_id"])
    expected = build_context_prompt(session, "第二轮问题")
    second = run_session(bridge, created["session_id"]).json()["run"]
    # The prompt handed to the CLI carries the first turn, because the fake adapter
    # declares ``supports_resume = False``.
    assert "第一轮问题" in expected
    assert expected.endswith("助手:")
    assert second["prompt_length"] == len(expected)
    assert second["prompt_preview"].startswith("以下是本次会话")
    assert "第二轮问题" in second["prompt_preview"]
    wait_terminal(bridge, created["session_id"])


def test_first_turn_prompt_is_exactly_the_message(bridge: TestClient) -> None:
    created = new_session(bridge, "ok")
    run = run_session(bridge, created["session_id"]).json()["run"]
    # No history → no wrapper, so the CLI's first argv token is what the user typed.
    assert run["prompt_preview"] == "ok"
    assert wait_terminal(bridge, created["session_id"])["last_run"]["status"] == "completed"


def test_resume_capable_adapter_gets_the_bare_message(bridge: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    created = new_session(bridge, "第一轮")
    run_session(bridge, created["session_id"])
    wait_terminal(bridge, created["session_id"])
    bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "第二轮", "session_id": created["session_id"]},
    )
    adapter = bridge.app.state.desktop.registry.get("fake")
    monkeypatch.setattr(type(adapter), "supports_resume", True, raising=False)
    run = run_session(bridge, created["session_id"]).json()["run"]
    assert run["prompt_preview"] == "第二轮"
    wait_terminal(bridge, created["session_id"])


def test_one_run_per_workspace_is_enforced_by_the_engine(bridge: TestClient) -> None:
    first = new_session(bridge, "slow")
    started = run_session(bridge, first["session_id"]).json()["run"]
    # `create_run` returns before the worker thread flips the state, so wait for the
    # run to actually own the workspace lock rather than assuming it.  ``slow`` keeps
    # it busy for ~6 s, which is plenty of window for the second attempt.
    assert wait_for(
        lambda: bridge.get(f"/api/v1/bridge/runs/{started['run_id']}", headers=headers(bridge)).json()[
            "status"
        ]
        == "running",
        timeout=10.0,
    )
    second = new_session(bridge, "ok")
    blocked = run_session(bridge, second["session_id"])
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "workspace_busy"
    bridge.post(f"/api/v1/bridge/runs/{started['run_id']}/cancel", headers=headers(bridge))
    wait_terminal(bridge, first["session_id"])


# ------------------------------------------------------------------------- sessions
def test_sessions_are_scoped_to_their_project(bridge: TestClient, tmp_path: Path) -> None:
    other = tmp_path / "other"
    other.mkdir()
    demo_path = bridge.app.state.desktop.config.allowed_workspaces[0].path
    bridge.app.state.desktop.store.update(
        {
            "allowed_workspaces": [
                {"id": "demo", "name": "Demo", "path": demo_path, "default_agent": "fake"},
                {"id": "other", "name": "Other", "path": str(other), "default_agent": "fake"},
            ]
        }
    )
    demo_session = new_session(bridge, "demo 的事", project_id="demo")
    other_session = new_session(bridge, "other 的事", project_id="other")
    listed = bridge.get(
        "/api/v1/bridge/sessions", headers=headers(bridge), params={"project_id": "demo"}
    ).json()
    assert [item["session_id"] for item in listed["sessions"]] == [demo_session["session_id"]]
    assert other_session["session_id"] not in json.dumps(listed)


def test_delete_session_removes_it(bridge: TestClient) -> None:
    created = new_session(bridge)
    deleted = bridge.delete(
        f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
    )
    assert deleted.status_code == 200
    assert (
        bridge.get(
            f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
        ).status_code
        == 404
    )
    assert (
        bridge.delete(
            f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
        ).status_code
        == 404
    )


# --------------------------------------------------------------- agent turn folding
def test_finished_run_answer_lands_in_the_transcript(bridge: TestClient) -> None:
    """Reopening a conversation must show the answers, not just the questions.

    Reading the run's ``stdout`` events is a transcript concern; PB-1 still owns
    the terminal state, which continues to come only from ``Popen.wait()``.
    """
    created = new_session(bridge, "ok")
    run_session(bridge, created["session_id"])
    finished = wait_terminal(bridge, created["session_id"])
    roles = [turn["role"] for turn in finished["turns"]]
    assert roles == ["user", "agent"], finished["turns"]
    answer = finished["turns"][-1]
    assert "hello from fake agent" in answer["text"]
    assert "second line" in answer["text"]
    assert answer["run_id"] == finished["last_run_id"]
    assert answer["status"] == "completed"
    # The output is data, never a status claim: the exit code stands on its own.
    assert finished["last_run"]["exit_code"] == 0


def test_reading_the_session_twice_does_not_duplicate_the_answer(bridge: TestClient) -> None:
    created = new_session(bridge, "ok")
    run_session(bridge, created["session_id"])
    wait_terminal(bridge, created["session_id"])
    for _ in range(3):
        payload = bridge.get(
            f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
        ).json()
    assert [turn["role"] for turn in payload["turns"]] == ["user", "agent"]


def test_failed_run_without_output_adds_no_invented_prose(bridge: TestClient) -> None:
    created = new_session(bridge, "fail")
    run_session(bridge, created["session_id"])
    finished = wait_terminal(bridge, created["session_id"])
    assert finished["last_run"]["status"] == "failed"
    assert finished["last_run"]["exit_code"] == 3
    # stderr is not the agent's answer, and nothing may be fabricated in its place.
    assert [turn["role"] for turn in finished["turns"]] == ["user"]


def test_agent_turn_waits_until_the_run_is_terminal(bridge: TestClient) -> None:
    created = new_session(bridge, "slow")
    run_session(bridge, created["session_id"])
    early = bridge.get(
        f"/api/v1/bridge/sessions/{created['session_id']}", headers=headers(bridge)
    ).json()
    assert [turn["role"] for turn in early["turns"]] == ["user"]
    bridge.post(
        f"/api/v1/bridge/runs/{early['last_run_id']}/cancel", headers=headers(bridge)
    )
    wait_terminal(bridge, created["session_id"])


def test_second_run_folds_the_first_answer_into_context(bridge: TestClient) -> None:
    created = new_session(bridge, "ok")
    run_session(bridge, created["session_id"])
    wait_terminal(bridge, created["session_id"])
    bridge.post(
        "/api/v1/bridge/projects/demo/messages",
        headers=headers(bridge),
        json={"message": "第二轮问题", "session_id": created["session_id"]},
    )
    session = bridge.app.state.desktop.sessions.get(created["session_id"])
    prompt = build_context_prompt(session, "第二轮问题")
    # The first agent turn is in the transcript, so a stateless CLI inherits it.
    assert "hello from fake agent" in prompt
    second = run_session(bridge, created["session_id"]).json()["run"]
    assert second["prompt_length"] == len(prompt)
    wait_terminal(bridge, created["session_id"])


def test_transcripts_survive_a_restart(bridge: TestClient) -> None:
    created = new_session(bridge, "重启前的第一句")
    path = Path(bridge.app.state.desktop.store.home) / "sessions.json"
    assert path.exists()
    reloaded = SessionStore(path)
    assert reloaded.get(created["session_id"]).turns[0].text == "重启前的第一句"


def test_transcript_file_is_private(engine_env: DesktopApp) -> None:
    app = create_app(engine_env.store, desktop=engine_env)
    with TestClient(app) as client:
        new_session(client)
    path = Path(engine_env.store.home) / "sessions.json"
    if os.name != "nt":
        assert (path.stat().st_mode & 0o777) == 0o600
    # No raw log lines: only user/agent turns are persisted.
    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload["version"] == 1
    assert payload["sessions"][0]["turns"][0]["role"] == "user"


def test_context_prompt_bounds_history(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services.sessions import Session, Turn

    session = Session(
        session_id="abcdefgh",
        project_id="demo",
        agent="fake",
        title="t",
        created_at="now",
        updated_at="now",
        turns=[Turn(role="user", text=f"m{index}", at="now") for index in range(CONTEXT_TURNS * 4)],
    )
    prompt = build_context_prompt(session, "最新一句")
    assert prompt.endswith("用户: 最新一句\n助手:")
    # Only the tail of the transcript is folded in.
    assert "m0\n" not in prompt
    assert f"m{CONTEXT_TURNS * 4 - 1}" in prompt


def test_context_prompt_on_the_first_turn_is_the_message_itself() -> None:
    """No history means no boilerplate: the CLI receives exactly what was typed.

    Wrapping a lone instruction would change its first argv token, and a CLI that
    selects a subcommand from that token would fail on the very first message.
    """
    from app.services.sessions import Session, Turn

    session = Session(
        session_id="abcdefgh",
        project_id="demo",
        agent="fake",
        title="t",
        created_at="now",
        updated_at="now",
        turns=[Turn(role="user", text="ok", at="now")],
    )
    assert build_context_prompt(session, "ok") == "ok"


def test_context_prompt_does_not_repeat_the_current_message() -> None:
    from app.services.sessions import Session, Turn

    session = Session(
        session_id="abcdefgh",
        project_id="demo",
        agent="fake",
        title="t",
        created_at="now",
        updated_at="now",
        turns=[
            Turn(role="user", text="第一轮", at="now"),
            Turn(role="agent", text="第一轮答复", at="now"),
            Turn(role="user", text="第二轮", at="now"),
        ],
    )
    prompt = build_context_prompt(session, "第二轮")
    assert prompt.count("第二轮") == 1
    assert "第一轮" in prompt
    assert "第一轮答复" in prompt


# ------------------------------------------------------------------------ device tier
def test_a_paired_phone_can_use_projects_but_not_settings(bridge: TestClient) -> None:
    desktop = bridge.app.state.desktop
    minted = desktop.devices.pair("phone-x", "Pixel", "android")
    device = {"Authorization": "Bearer " + minted["token"]}
    assert bridge.get("/api/v1/bridge/projects", headers=device).status_code == 200
    assert (
        bridge.post(
            "/api/v1/bridge/projects/demo/messages",
            headers=device,
            json={"message": "从手机发起"},
        ).status_code
        == 200
    )
    assert bridge.get("/api/v1/settings", headers=device).status_code == 403
    assert bridge.get("/api/v1/jme/audit", headers=device).status_code == 200
    # The JME importer reads an arbitrary path: console only.
    importer = bridge.post(
        "/api/v1/jme/import", headers=device, json={"source_path": "/etc/passwd", "dry_run": True}
    )
    assert importer.status_code == 403
    assert importer.json()["error"]["code"] == "console_only"


def test_unknown_token_is_still_401_everywhere(bridge: TestClient) -> None:
    garbage = {"Authorization": "Bearer not-a-real-token"}
    assert bridge.get("/api/v1/bridge/projects", headers=garbage).status_code == 401
    assert bridge.get("/api/v1/settings", headers=garbage).status_code == 401
    assert bridge.post(
        "/api/v1/jme/import", headers=garbage, json={"source_path": "/tmp/x"}
    ).status_code == 401


# ------------------------------------------------------- native session discovery & resume
def test_native_discovery_filters_dangerous_paths_and_reads_opencode_and_claude_readonly(
    bridge: TestClient, tmp_path: Path
) -> None:
    import json
    import sqlite3
    from app.services.sessions import NativeSessionDiscovery, is_safe_project_path

    assert is_safe_project_path("/") is False
    assert is_safe_project_path("/System") is False
    assert is_safe_project_path(str(Path.home() / ".ssh")) is False
    assert is_safe_project_path(r"C:\Windows") is False

    proj_dir = tmp_path / "my_oc_proj"
    proj_dir.mkdir()
    db_path = tmp_path / "opencode.db"
    con = sqlite3.connect(db_path)
    con.execute("CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT NOT NULL, name TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL)")
    con.execute("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, directory TEXT NOT NULL, title TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, time_archived INTEGER)")
    con.execute("CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL)")
    con.execute("CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL)")
    con.execute("INSERT INTO project VALUES ('p1', ?, 'MyOC', 1000, 2000)", (str(proj_dir),))
    con.execute("INSERT INTO project VALUES ('p_bad', '/System', 'Sys', 1000, 3000)")
    con.execute("INSERT INTO session_v2 VALUES ('ses_1', 'p1', ?, '重构登录', 1000, 2500, NULL)", (str(proj_dir),))
    con.execute("INSERT INTO session_message VALUES ('m1', 'ses_1', 'user', 1, 1100, 1100, ?)", (json.dumps({"text": "你好"}),))
    con.execute("INSERT INTO session_message VALUES ('m2', 'ses_1', 'assistant', 2, 1200, 1200, ?)", (json.dumps({}),))
    con.execute("INSERT INTO session_part VALUES ('m2', 'ses_1', 1, 'text', 1200, 1200, ?)", (json.dumps({"text": "收到，我来帮你"}),))
    con.commit()
    con.close()

    claude_dir = tmp_path / "claude_projects" / "projA"
    claude_dir.mkdir(parents=True)
    claude_proj_path = tmp_path / "my_claude_proj"
    claude_proj_path.mkdir()
    (claude_dir / "c_ses_1.jsonl").write_text(
        "\n".join([
            json.dumps({"type": "user", "cwd": str(claude_proj_path), "sessionId": "c_ses_1", "timestamp": "2026-12-01T00:00:00Z", "message": {"role": "user", "content": "修个 bug"}}),
            json.dumps({"type": "assistant", "cwd": str(claude_proj_path), "sessionId": "c_ses_1", "timestamp": "2026-12-01T00:01:00Z", "message": {"role": "assistant", "content": [{"type": "text", "text": "已定位"}]}}),
        ]) + "\n",
        encoding="utf-8",
    )

    # 注册临时发现器并模拟 opencode 与 claude_code 可用
    from app.adapters.base import AdapterInfo
    desktop = bridge.app.state.desktop
    desktop.native_discovery = NativeSessionDiscovery(
        opencode_db=db_path,
        claude_projects_dir=tmp_path / "claude_projects",
        codex_sessions_dir=tmp_path / "missing_codex",
    )
    orig_discover = desktop.registry.discover
    desktop.registry.discover = lambda refresh=False: [
        AdapterInfo("opencode", "OpenCode", True, "/usr/bin/opencode", "1.0", "ready", None, ("opencode",), "", True),
        AdapterInfo("claude_code", "Claude Code", True, "/usr/bin/claude", "1.0", "ready", None, ("claude",), "", True),
    ]
    try:
        listed = bridge.get("/api/v1/bridge/projects", headers=headers(bridge))
        assert listed.status_code == 200
        projects = listed.json()["projects"]
        paths = [p["path"] for p in projects]
        assert str(proj_dir.resolve()) in paths
        assert str(claude_proj_path.resolve()) in paths
        assert "/System" not in paths

        oc_proj = next(p for p in projects if p["path"] == str(proj_dir.resolve()))
        assert oc_proj["source"] == "discovered"
        assert "opencode" in oc_proj["source_agents"]

        sess_res = bridge.get(
            f"/api/v1/bridge/projects/{oc_proj['project_id']}/native-sessions",
            headers=headers(bridge),
        )
        assert sess_res.status_code == 200
        sessions = sess_res.json()["sessions"]
        assert len(sessions) == 1
        assert sessions[0]["native_session_id"] == "ses_1"
        assert sessions[0]["title"] == "重构登录"

        msg_res = bridge.get(
            "/api/v1/bridge/native-sessions/opencode/ses_1/messages",
            headers=headers(bridge),
        )
        assert msg_res.status_code == 200
        msgs = msg_res.json()["messages"]
        assert [(m["role"], m["text"]) for m in msgs] == [("user", "你好"), ("agent", "收到，我来帮你")]

        claude_msgs = bridge.get(
            "/api/v1/bridge/native-sessions/claude_code/c_ses_1/messages",
            headers=headers(bridge),
        )
        assert claude_msgs.status_code == 200
        assert [(m["role"], m["text"]) for m in claude_msgs.json()["messages"]] == [("user", "修个 bug"), ("agent", "已定位")]
    finally:
        desktop.registry.discover = orig_discover


def test_adapters_build_native_resume_commands() -> None:
    from app.adapters.base import RunOptions
    from app.adapters.claude_code import ClaudeCodeAdapter
    from app.adapters.codex import CodexAdapter
    from app.adapters.opencode import OpencodeAdapter

    opts = RunOptions(extra={"native_session_id": "ses_abc123"})
    oc_cmd = OpencodeAdapter().build_command("继续", "/tmp", opts)
    assert "--session" in oc_cmd and "ses_abc123" in oc_cmd

    cc_cmd = ClaudeCodeAdapter().build_command("继续", "/tmp", opts)
    assert "--resume" in cc_cmd and "ses_abc123" in cc_cmd

    cx_cmd = CodexAdapter().build_command("继续", "/tmp", opts)
    assert cx_cmd[:4] == ["codex", "exec", "resume", "ses_abc123"]


def test_is_safe_project_path_rejects_temp_dirs() -> None:
    """B-03 regression: /tmp and /var/tmp probes must never surface as remote projects."""
    from app.services.sessions import is_safe_project_path

    assert is_safe_project_path("/tmp") is False
    assert is_safe_project_path("/private/tmp") is False
    assert is_safe_project_path("/var/tmp") is False
