"""Desktop-only true OpenAI Codex Sidecar endpoints (Tier 3 console bearer only).

    GET  /api/v1/codex/status
    POST /api/v1/codex/config/sync
    POST /api/v1/codex/turns                   (SSE stream)
    POST /api/v1/codex/turns/{run_id}/approve
    POST /api/v1/codex/turns/{run_id}/interrupt
    POST /api/v1/codex/responses-proxy/responses
    GET  /api/v1/codex/workspace-diff
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional

from fastapi import APIRouter, Query, Request
from starlette.responses import StreamingResponse

from ..codex.config_sync import sync_codex_config
from ..codex.responses_proxy import proxy_responses_stream
from ..container import DesktopApp
from ..errors import BadRequest
from ..plugins.env_guard import safe_resolve_within
from ..plugins.executor import resolve_allowed_workspace

router = APIRouter(tags=["codex"])

SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/codex/status")
def codex_status(request: Request) -> Dict[str, Any]:
    return _desktop(request).codex_bridge.status()


@router.post("/codex/config/sync")
def codex_sync_config(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return sync_codex_config(
        app,
        sandbox_mode=str(body.get("sandbox_mode") or "workspace-write"),
        approval_policy=str(body.get("approval_policy") or "on-request"),
        model_id=body.get("model_id"),
    )


SSE_KEEPALIVE_SECONDS = 10.0


async def iter_sse_with_keepalive(
    events: AsyncIterator[tuple],
    *,
    heartbeat_seconds: float = SSE_KEEPALIVE_SECONDS,
) -> AsyncIterator[bytes]:
    """Forward ``(event_name, data)`` tuples as SSE frames with ``: keepalive`` heartbeats."""
    queue: asyncio.Queue = asyncio.Queue()
    sentinel = object()

    async def _pump() -> None:
        try:
            async for event_name, data in events:
                await queue.put((event_name, data))
        except Exception as exc:
            await queue.put(("error", {"code": "stream_error", "message": str(exc)}))
        finally:
            await queue.put(sentinel)

    pump_task = asyncio.create_task(_pump())
    try:
        while True:
            try:
                item = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
            except asyncio.TimeoutError:
                yield b": keepalive\n\n"
                continue
            if item is sentinel:
                break
            event_name, data = item
            encoded = json.dumps(data, ensure_ascii=False)
            yield f"event: {event_name}\ndata: {encoded}\n\n".encode("utf-8")
    finally:
        if not pump_task.done():
            pump_task.cancel()
            try:
                await pump_task
            except (asyncio.CancelledError, Exception):
                pass


@router.post("/codex/turns")
async def start_codex_turn(request: Request, payload: Optional[Dict[str, Any]] = None) -> StreamingResponse:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    message = str(body.get("message") or "").strip()
    if not message:
        raise BadRequest("invalid_request", "消息不能为空")

    turns_iter = app.codex_bridge.stream_turn(
        workspace_path=body.get("workspace_path"),
        message=message,
        sandbox_mode=str(body.get("sandbox_mode") or "workspace-write"),
        approval_policy=str(body.get("approval_policy") or "on-request"),
        model_id=body.get("model_id"),
        thread_id=body.get("thread_id"),
    )

    return StreamingResponse(
        iter_sse_with_keepalive(turns_iter, heartbeat_seconds=SSE_KEEPALIVE_SECONDS),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.post("/codex/turns/{run_id}/approve")
def approve_codex_turn(
    request: Request,
    run_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return app.codex_bridge.approve(
        run_id,
        str(body.get("approval_id") or ""),
        str(body.get("decision") or ""),
    )


@router.post("/codex/turns/{run_id}/interrupt")
async def interrupt_codex_turn(request: Request, run_id: str) -> Dict[str, Any]:
    return await _desktop(request).codex_bridge.interrupt(run_id)


@router.post("/codex/responses-proxy/responses")
async def codex_responses_proxy(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> StreamingResponse:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return StreamingResponse(
        proxy_responses_stream(app, body, model_id=body.get("model")),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


def _run_git(ws: Path, args: List[str]) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args],
        cwd=str(ws),
        shell=False,
        capture_output=True,
        text=True,
        timeout=6,
    )


def _validate_rel_file(raw: str) -> str:
    clean = str(raw or "").strip().replace("\\", "/")
    if not clean:
        return ""
    if clean.startswith("/") or (len(clean) >= 2 and clean[1] == ":") or ".." in clean.split("/") or "\x00" in clean:
        raise BadRequest("invalid_file_path", "文件路径不合法")
    return clean


def _parse_numstat(text: str) -> Dict[str, tuple]:
    stats: Dict[str, tuple] = {}
    for line in (text or "").splitlines():
        parts = line.split("\t", 2)
        if len(parts) != 3:
            continue
        add_s, rem_s, path = parts
        added = int(add_s) if add_s.isdigit() else 0
        removed = int(rem_s) if rem_s.isdigit() else 0
        prev_a, prev_r = stats.get(path, (0, 0))
        stats[path] = (prev_a + added, prev_r + removed)
    return stats


@router.get("/codex/workspace-diff")
def get_workspace_diff(
    request: Request,
    workspace_path: str = Query(...),
    file: str = Query(default=""),
) -> Dict[str, Any]:
    """Read-only workspace git status and unified diff strictly within ``allowed_workspaces``."""
    app = _desktop(request)
    ws = resolve_allowed_workspace(app, workspace_path, require_explicit=True)
    assert ws is not None

    rel_file = _validate_rel_file(file)
    try:
        inside = _run_git(ws, ["rev-parse", "--is-inside-work-tree"])
    except Exception:
        return {
            "workspace": str(ws),
            "is_git_repo": False,
            "branch": "",
            "files": [],
            "selected_file": None,
            "diff": "",
        }

    if inside.returncode != 0 or inside.stdout.strip().lower() != "true":
        return {
            "workspace": str(ws),
            "is_git_repo": False,
            "branch": "",
            "files": [],
            "selected_file": None,
            "diff": "",
        }

    branch_res = _run_git(ws, ["rev-parse", "--abbrev-ref", "HEAD"])
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 else "HEAD"

    status_res = _run_git(ws, ["status", "--porcelain=v1", "-uall"])
    unstaged_stats = _parse_numstat(_run_git(ws, ["diff", "--numstat"]).stdout)
    cached_stats = _parse_numstat(_run_git(ws, ["diff", "--cached", "--numstat"]).stdout)

    files: List[Dict[str, Any]] = []
    for raw_line in (status_res.stdout or "").splitlines():
        if len(raw_line) < 4:
            continue
        code = raw_line[:2]
        path_part = raw_line[3:].strip()
        if " -> " in path_part:
            path_part = path_part.split(" -> ", 1)[1].strip()
        path_part = path_part.strip('"')
        if code == "??":
            st_char = "?"
        elif "D" in code:
            st_char = "D"
        elif "A" in code:
            st_char = "A"
        elif "R" in code:
            st_char = "R"
        else:
            st_char = "M"
        u_a, u_r = unstaged_stats.get(path_part, (0, 0))
        c_a, c_r = cached_stats.get(path_part, (0, 0))
        files.append(
            {
                "path": path_part,
                "status": st_char,
                "added": u_a + c_a,
                "removed": u_r + c_r,
            }
        )
        if len(files) >= 200:
            break

    selected = rel_file or (files[0]["path"] if files else "")
    diff_text = ""
    if selected:
        selected_entry = next((f for f in files if f["path"] == selected), None)
        if selected_entry and selected_entry["status"] == "?":
            try:
                target_path = safe_resolve_within(ws, ws / selected, allow_missing=False, reject_symlinks=True)
                if target_path.is_file():
                    lines = target_path.read_text(encoding="utf-8", errors="replace").splitlines()[:300]
                    header = f"--- /dev/null\n+++ b/{selected}\n@@ -0,0 +1,{len(lines)} @@\n"
                    diff_text = header + "\n".join(f"+{ln}" for ln in lines)
            except Exception:
                diff_text = ""
        else:
            d_head = _run_git(ws, ["diff", "HEAD", "--", selected])
            diff_text = d_head.stdout if d_head.returncode == 0 and d_head.stdout else _run_git(ws, ["diff", "--", selected]).stdout

    return {
        "workspace": str(ws),
        "is_git_repo": True,
        "branch": branch,
        "files": files,
        "selected_file": selected or None,
        "diff": (diff_text or "")[:48_000],
    }


__all__ = ["router"]
