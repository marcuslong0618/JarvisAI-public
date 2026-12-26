"""Tests for v3.2.2 True OpenAI Codex Sidecar Fusion (Phase 1, 2, 3)."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

import pytest

from app.codex.app_server_bridge import CodexAppServerBridge
from app.codex.binary import locate_codex_binary
from app.codex.config_sync import codex_home_dir, sync_codex_config
from app.codex.jarvis_mcp_server import JarvisMcpHandler
from app.codex.responses_proxy import (
    convert_responses_to_chat_request,
    proxy_responses_stream,
)
from app.errors import BadRequest
from app.plugins.env_guard import mask_sensitive_headers
from app.plugins.executor import resolve_allowed_workspace
from app.plugins.mcp_client import McpStdioClient
from app.plugins.toml_compat import loads_toml

REPO_ROOT = Path(__file__).resolve().parents[3]


def _write_mock_app_server(path: Path) -> Path:
    code = r'''
import json, os, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

leaked = [k for k in os.environ if k.startswith(("OPENAI_", "ANTHROPIC_", "AWS_"))]
has_hub_key = bool(os.environ.get("JARVIS_HUB_API_KEY"))
codex_home = os.environ.get("CODEX_HOME", "")

pending_turn = None
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    mid = msg.get("id")
    method = msg.get("method")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {"userAgent": "mock-codex/1.0"}})
    elif method == "initialized":
        continue
    elif method == "thread/start":
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": "thr_mock_1"}}})
    elif method == "turn/start":
        send({"jsonrpc": "2.0", "id": mid, "result": {"turn": {"id": "turn_mock_1"}}})
        send({
            "jsonrpc": "2.0",
            "method": "item/started",
            "params": {"item": {"id": "it1", "type": "commandExecution"}},
        })
        send({
            "jsonrpc": "2.0",
            "method": "turn/diff/updated",
            "params": {"diff": "--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-old\n+new\n"},
        })
        # Server-initiated approval request
        send({
            "jsonrpc": "2.0",
            "id": 9001,
            "method": "item/commandExecution/requestApproval",
            "params": {"command": "echo ok", "reason": "Run safe test command"},
        })
        pending_turn = True
    elif mid == 9001 and pending_turn:
        dec = (msg.get("result") or {}).get("decision")
        summary = f"DEC={dec};HUB={has_hub_key};LEAK={len(leaked)};HOME_OK={bool(codex_home)}"
        send({
            "jsonrpc": "2.0",
            "method": "item/agentMessage/delta",
            "params": {"delta": summary},
        })
        send({
            "jsonrpc": "2.0",
            "method": "turn/completed",
            "params": {"status": "completed"},
        })
        pending_turn = False
    elif method == "turn/interrupt":
        send({"jsonrpc": "2.0", "method": "turn/completed", "params": {"status": "interrupted"}})
        break
'''
    path.write_text(code, encoding="utf-8")
    return path


def test_locate_codex_binary_honest_missing_and_override(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("JARVIS_CODEX_BIN", raising=False)
    monkeypatch.setattr("shutil.which", lambda _name: None)

    missing = locate_codex_binary(tmp_path)
    assert missing["available"] is False
    assert missing["sandboxed"] is False
    assert "fetch-codex-bin.mjs" in str(missing["install_hint"])

    fake_bin = tmp_path / "bin" / "codex"
    fake_bin.parent.mkdir(parents=True)
    fake_bin.write_text("#!/bin/sh\necho codex-test 0.1.0\n", encoding="utf-8")
    fake_bin.chmod(0o755)
    found = locate_codex_binary(tmp_path, probe_version=True)
    assert found["available"] is True
    assert found["source"] == "jarvis-bin"
    assert found["sandboxed"] is True


def test_config_sync_isolated_home_no_plaintext_secrets_and_builtin_mcp(
    client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    desktop = client.app.state.desktop
    # Pretend a secret key exists in runtime resolver.
    monkeypatch.setattr(
        "app.codex.config_sync.resolve_runtime_hub_key",
        lambda _d, model_id=None: "sk-live-secret-never-write",
    )

    info = sync_codex_config(
        desktop,
        sandbox_mode="read-only",
        approval_policy="on-request",
        model_id="cloud:gpt-5",
    )
    cfg_path = Path(info["config_path"])
    assert cfg_path.parent == codex_home_dir(desktop.store.home)
    raw = cfg_path.read_text(encoding="utf-8")
    assert "sk-live-secret-never-write" not in raw
    assert 'env_key = "JARVIS_HUB_API_KEY"' in raw

    parsed = loads_toml(raw)
    assert parsed["sandbox_mode"] == "read-only"
    assert parsed["approval_policy"] == "on-request"
    assert "jarvishub" in parsed["model_providers"]
    assert parsed["model_providers"]["jarvishub"]["wire_api"] == "responses"
    assert parsed["model_providers"]["jarvishub"]["base_url"].endswith("/api/v1/codex/responses-proxy")
    assert "jarvis_builtin" in parsed["mcp_servers"]


def test_workspace_whitelist_enforcement_m1(client, tmp_path: Path) -> None:
    desktop = client.app.state.desktop
    outside = tmp_path / "outside_dir"
    outside.mkdir()
    with pytest.raises(BadRequest) as exc_info:
        resolve_allowed_workspace(desktop, str(outside), require_explicit=True)
    assert exc_info.value.code == "workspace_not_allowed"

    with pytest.raises(BadRequest) as exc_req:
        resolve_allowed_workspace(desktop, None, require_explicit=True)
    assert exc_req.value.code == "workspace_required"


def test_mask_sensitive_headers() -> None:
    masked = mask_sensitive_headers(
        {
            "Authorization": "Bearer abc123",
            "X-API-Key": "k-secret",
            "X-Custom-Token": "tok",
            "Content-Type": "application/json",
        }
    )
    assert masked["Authorization"] == "***"
    assert masked["X-API-Key"] == "***"
    assert masked["X-Custom-Token"] == "***"
    assert masked["Content-Type"] == "application/json"


def test_codex_app_server_bridge_roundtrip_and_approval(
    client,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    desktop = client.app.state.desktop
    ws = tmp_path / "ws"
    ws.mkdir()
    # Register ws in allowed_workspaces
    desktop.store.update({"allowed_workspaces": [{"id": "ws1", "name": "WS", "path": str(ws)}]})
    monkeypatch.setenv("OPENAI_API_KEY", "must-not-leak")
    monkeypatch.setattr(
        "app.codex.app_server_bridge.resolve_runtime_hub_key",
        lambda _d, model_id=None: "mem-only-hub-key",
    )

    mock_server = _write_mock_app_server(tmp_path / "mock_app_server.py")
    bridge = CodexAppServerBridge(desktop)
    events: List[tuple] = []

    async def _run() -> None:
        async for ev_name, data in bridge.stream_turn(
            workspace_path=str(ws),
            message="hello codex",
            sandbox_mode="workspace-write",
            approval_policy="on-request",
            command_override=[sys.executable, str(mock_server)],
        ):
            events.append((ev_name, data))
            if ev_name == "approval_required":
                bridge.approve(data["run_id"], data["approval_id"], "approve")

    asyncio.run(_run())
    names = [n for n, _ in events]
    assert "session" in names
    assert "tool_call" in names
    assert "diff" in names
    assert "approval_required" in names
    assert "delta" in names
    assert names[-1] == "done"

    delta_text = "".join(d.get("text", "") for n, d in events if n == "delta")
    assert "DEC=approved" in delta_text
    assert "HUB=True" in delta_text
    assert "LEAK=0" in delta_text
    assert "HOME_OK=True" in delta_text


def test_codex_api_status_and_missing_binary_error(client, auth, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("JARVIS_CODEX_BIN", raising=False)
    monkeypatch.setattr("shutil.which", lambda _name: None)

    st = client.get("/api/v1/codex/status", headers=auth)
    assert st.status_code == 200
    assert st.json()["available"] is False
    assert st.json()["sandboxed"] is False

    # Unauthenticated must return 401
    assert client.get("/api/v1/codex/status").status_code == 401

    sync_resp = client.post(
        "/api/v1/codex/config/sync",
        headers=auth,
        json={"sandbox_mode": "read-only", "approval_policy": "on-request"},
    )
    assert sync_resp.status_code == 200
    assert "jarvis_builtin" in sync_resp.json()["mcp_servers"]


def test_jarvis_builtin_mcp_server_stdio(tmp_path: Path) -> None:
    # In-process direct test
    handler = JarvisMcpHandler(store_home=tmp_path)
    save = handler.handle_request(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {
                "name": "jarvis_memory_save",
                "arguments": {"content": "项目代号 JarvisCodex2026", "memory_type": "PROJECT"},
            },
        }
    )
    assert save is not None and save["result"]["isError"] is False

    recall = handler.handle_request(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "jarvis_memory_recall", "arguments": {"query": "JarvisCodex2026"}},
        }
    )
    assert recall is not None and "JarvisCodex2026" in recall["result"]["content"][0]["text"]

    # Real stdio MCP subprocess check
    daemon_root = str(REPO_ROOT / "desktop" / "daemon")

    async def _run_stdio() -> None:
        mcp = McpStdioClient(
            sys.executable,
            ["-m", "app.codex.jarvis_mcp_server"],
            env={"PYTHONPATH": daemon_root},
            cwd=daemon_root,
            timeout=10.0,
        )
        try:
            init = await mcp.initialize()
            assert init["serverInfo"]["name"] == "jarvis-builtin"
            tools = await mcp.list_tools()
            tool_names = {t["name"] for t in tools}
            assert {"jarvis_file_search", "jarvis_memory_recall", "jarvis_memory_save"}.issubset(tool_names)
            search_res = await mcp.call_tool("jarvis_file_search", {"query": "nonexistent_xyz"})
            assert search_res["isError"] is False
        finally:
            await mcp.close()

    asyncio.run(_run_stdio())


def test_workflow_and_notices_compliance() -> None:
    wf = REPO_ROOT / ".github" / "workflows" / "build-codex-sidecar.yml"
    assert wf.is_file()
    wf_text = wf.read_text(encoding="utf-8")
    assert "aarch64-apple-darwin" in wf_text
    assert "x86_64-apple-darwin" in wf_text
    assert "x86_64-pc-windows-msvc" in wf_text

    fetcher = REPO_ROOT / "desktop" / "scripts" / "fetch-codex-bin.mjs"
    assert fetcher.is_file()

    notices = (REPO_ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    assert "openai/codex" in notices
    assert "Copyright OpenAI" in notices
    assert "codex app-server" in notices
    assert not (REPO_ROOT / "desktop" / "src-tauri" / "src" / "agent_core").exists()


def test_responses_proxy_converts_text_and_tool_calls_sse(client, auth) -> None:
    import httpx

    # Unauthorized request must be rejected (401).
    assert client.post("/api/v1/codex/responses-proxy/responses", json={"input": "hi"}).status_code == 401

    # Request conversion check (instructions + function_call + function_call_output + tools)
    chat_req = convert_responses_to_chat_request(
        {
            "model": "gpt-5",
            "instructions": "Be concise.",
            "input": [
                {"role": "user", "content": [{"type": "input_text", "text": "search docs"}]},
                {"type": "function_call", "call_id": "call_1", "name": "jarvis_file_search", "arguments": '{"query":"x"}'},
                {"type": "function_call_output", "call_id": "call_1", "output": '{"count":0}'},
            ],
            "tools": [{"type": "function", "name": "jarvis_file_search", "parameters": {"type": "object"}}],
        }
    )
    assert chat_req["messages"][0] == {"role": "system", "content": "Be concise."}
    assert chat_req["messages"][2]["tool_calls"][0]["function"]["name"] == "jarvis_file_search"
    assert chat_req["messages"][3]["role"] == "tool"
    assert chat_req["tools"][0]["function"]["name"] == "jarvis_file_search"

    # Stream conversion check (reasoning_content + text + tool_calls -> Responses SSE)
    sse_body = (
        'data: {"choices":[{"delta":{"reasoning_content":"Thinking..."}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"world"}}]}\n\n'
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_abc_rc","function":{"name":"jarvis_file_search","arguments":"{\\"q\\":"}}]}}]}\n\n'
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"test\\"}"}}]}}]}\n\n'
        'data: {"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15},"choices":[{"delta":{}}]}\n\n'
        "data: [DONE]\n\n"
    ).encode("utf-8")

    def mock_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=sse_body)

    desktop = client.app.state.desktop

    async def _collect() -> str:
        chunks: List[bytes] = []
        async for chunk in proxy_responses_stream(
            desktop,
            {"model": "gpt-5", "input": "hi", "stream": True},
            transport=httpx.MockTransport(mock_handler),
        ):
            chunks.append(chunk)
        return b"".join(chunks).decode("utf-8")

    out = asyncio.run(_collect())
    assert "event: response.created" in out
    assert "event: response.output_item.added" in out
    assert "event: response.output_text.delta" in out
    assert "Hello " in out
    assert "event: response.function_call_arguments.delta" in out
    assert "jarvis_file_search" in out
    assert "event: response.output_item.done" in out
    assert "event: response.completed" in out

    # Second-turn request with preceding assistant text + tool_calls must merge cleanly
    # and carry cached reasoning_content back to DeepSeek.
    turn2 = convert_responses_to_chat_request(
        {
            "model": "deepseek-flash",
            "input": [
                {"role": "user", "content": "hi"},
                {"role": "assistant", "content": [{"type": "output_text", "text": "Let me check."}]},
                {"type": "function_call", "call_id": "call_abc_rc", "name": "jarvis_file_search", "arguments": '{"q":"test"}'},
                {"type": "function_call_output", "call_id": "call_abc_rc", "output": "{}"},
            ],
        },
        override_model="deepseek-flash",
    )
    assert turn2["messages"][1]["role"] == "assistant"
    assert turn2["messages"][1]["content"] == "Let me check."
    assert turn2["messages"][1]["tool_calls"][0]["id"] == "call_abc_rc"
    assert turn2["messages"][1]["reasoning_content"] == "Thinking..."


def test_workspace_diff_endpoint_whitelist_and_git(client, auth, tmp_path: Path) -> None:
    import subprocess

    outside = tmp_path / "outside_ws"
    outside.mkdir()
    bad = client.get(
        "/api/v1/codex/workspace-diff",
        headers=auth,
        params={"workspace_path": str(outside)},
    )
    assert bad.status_code == 400

    ws = tmp_path / "git_ws"
    ws.mkdir()
    subprocess.run(["git", "init"], cwd=str(ws), check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=str(ws), check=True, capture_output=True)
    subprocess.run(["git", "config", "user.name", "Tester"], cwd=str(ws), check=True, capture_output=True)
    (ws / "hello.py").write_text("print('v1')\n", encoding="utf-8")
    subprocess.run(["git", "add", "hello.py"], cwd=str(ws), check=True, capture_output=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=str(ws), check=True, capture_output=True)
    (ws / "hello.py").write_text("print('v2')\n", encoding="utf-8")

    desktop = client.app.state.desktop
    desktop.store.update({"allowed_workspaces": [{"id": "gw", "name": "GitWS", "path": str(ws)}]})

    res = client.get(
        "/api/v1/codex/workspace-diff",
        headers=auth,
        params={"workspace_path": str(ws)},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_git_repo"] is True
    assert len(data["files"]) == 1
    assert data["files"][0]["path"] == "hello.py"
    assert data["files"][0]["status"] == "M"
    assert "+print('v2')" in data["diff"]


def test_proxy_filters_non_function_tools_and_logs_upstream_errors(client) -> None:
    import httpx

    # Non-function Responses tools (web_search, custom, local_shell) must be dropped.
    converted = convert_responses_to_chat_request(
        {
            "model": "deepseek-flash",
            "input": "hi",
            "tools": [
                {"type": "web_search"},
                {"type": "custom", "name": "apply_patch"},
                {"type": "local_shell"},
                {"type": "function", "name": "read_doc", "description": "Read", "parameters": {"type": "object"}},
            ],
        }
    )
    assert len(converted["tools"]) == 1
    assert converted["tools"][0]["function"]["name"] == "read_doc"

    # Upstream 502/400 error details must be surfaced in response.failed.
    def failing_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(502, text="Upstream gateway timeout")

    desktop = client.app.state.desktop

    async def _collect_err() -> str:
        chunks: List[bytes] = []
        async for chunk in proxy_responses_stream(
            desktop,
            {"model": "deepseek-flash", "input": "hi"},
            transport=httpx.MockTransport(failing_handler),
        ):
            chunks.append(chunk)
        return b"".join(chunks).decode("utf-8")

    err_out = asyncio.run(_collect_err())
    assert "event: response.failed" in err_out
    assert "502" in err_out
    assert "Upstream gateway timeout" in err_out


def test_sse_keepalive_emits_comment_frames_without_cancelling_stream() -> None:
    from app.api.codex import iter_sse_with_keepalive

    async def slow_events():
        yield ("session", {"run_id": "r1"})
        await asyncio.sleep(0.12)
        yield ("delta", {"text": "ok"})
        yield ("done", {"status": "completed"})

    async def _collect() -> str:
        chunks: List[bytes] = []
        async for frame in iter_sse_with_keepalive(slow_events(), heartbeat_seconds=0.04):
            chunks.append(frame)
        return b"".join(chunks).decode("utf-8")

    out = asyncio.run(_collect())
    assert ": keepalive\n\n" in out
    assert "event: session" in out
    assert "event: delta" in out
    assert "event: done" in out
