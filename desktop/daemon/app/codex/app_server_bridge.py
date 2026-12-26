"""Stdio JSON-RPC 2.0 bridge to the real ``codex app-server`` subprocess.

Security invariants:
- Strictly enforces ``allowed_workspaces`` whitelist before spawning any process (M1).
- Launches via ``asyncio.create_subprocess_exec`` (never a shell).
- Uses an isolated ``CODEX_HOME=<store_home>/codex-home``.
- Uses ``build_safe_subprocess_env`` allowlist; passes ``JARVIS_HUB_API_KEY`` strictly
  in memory env (never written to config.toml or logs).
- Never fabricates ``sandboxed: true`` when the ``codex`` binary is missing.
"""
from __future__ import annotations

import asyncio
import json
import logging
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

from ..errors import BadRequest, NotFound
from ..plugins.env_guard import build_safe_subprocess_env
from ..plugins.executor import resolve_allowed_workspace
from ..security import redact_text
from .binary import locate_codex_binary
from .config_sync import codex_home_dir, resolve_runtime_hub_key, sync_codex_config

LOGGER = logging.getLogger("jarvis.desktop.codex")

APPROVAL_TIMEOUT_SECONDS = 300.0
INIT_TIMEOUT_SECONDS = 15.0
READ_TIMEOUT_SECONDS = 180.0


@dataclass
class CodexPendingApproval:
    approval_id: str
    rpc_id: Any
    method: str
    summary: str
    params: Dict[str, Any]
    event: asyncio.Event = field(default_factory=asyncio.Event)
    decision: Optional[str] = None


@dataclass
class CodexRun:
    run_id: str
    workspace: str
    sandbox_mode: str
    approval_policy: str
    proc: Optional[asyncio.subprocess.Process] = None
    thread_id: Optional[str] = None
    turn_id: Optional[str] = None
    interrupted: bool = False
    pending_approval: Optional[CodexPendingApproval] = None
    _write_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def send_json(self, payload: Dict[str, Any]) -> None:
        if self.proc is None or self.proc.stdin is None or self.proc.stdin.is_closing():
            return
        data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
        async with self._write_lock:
            self.proc.stdin.write(data)
            await self.proc.stdin.drain()


def _is_approval_request(msg: Dict[str, Any]) -> bool:
    method = str(msg.get("method") or "")
    return "id" in msg and (
        "requestApproval" in method
        or "approval" in method.lower()
        or method.endswith("/approve")
    )


class CodexAppServerBridge:
    """Manages active ``codex app-server`` sessions and translates events to SSE."""

    def __init__(self, desktop: Any) -> None:
        self.desktop = desktop
        self._runs: Dict[str, CodexRun] = {}
        self._lock = threading.RLock()
        self.active_model_id: Optional[str] = None

    def status(self) -> Dict[str, Any]:
        info = locate_codex_binary(self.desktop.store.home, probe_version=True)
        info["codex_home"] = str(codex_home_dir(self.desktop.store.home))
        info["config_exists"] = (codex_home_dir(self.desktop.store.home) / "config.toml").is_file()
        return info

    def get_run(self, run_id: str) -> Optional[CodexRun]:
        with self._lock:
            return self._runs.get(run_id)

    def approve(self, run_id: str, approval_id: str, decision: str) -> Dict[str, Any]:
        run = self.get_run(run_id)
        if run is None or run.pending_approval is None:
            raise NotFound("approval_not_found", "未找到待审批的 Codex 操作")
        pending = run.pending_approval
        if approval_id and pending.approval_id != approval_id:
            raise BadRequest("invalid_request", "approval_id 不匹配")
        clean = str(decision or "").strip().lower()
        if clean not in ("approve", "approved", "decline", "declined", "reject", "rejected"):
            raise BadRequest("invalid_request", "decision 必须是 approve 或 decline")
        normalized = "approved" if clean in ("approve", "approved") else "declined"
        pending.decision = normalized
        pending.event.set()
        return {
            "run_id": run_id,
            "approval_id": pending.approval_id,
            "decision": normalized,
        }

    async def interrupt(self, run_id: str) -> Dict[str, Any]:
        run = self.get_run(run_id)
        if run is None:
            raise NotFound("run_not_found", "Codex 运行不存在或已结束")
        run.interrupted = True
        if run.pending_approval is not None:
            run.pending_approval.decision = "declined"
            run.pending_approval.event.set()
        if run.thread_id and run.turn_id:
            try:
                await run.send_json(
                    {
                        "jsonrpc": "2.0",
                        "method": "turn/interrupt",
                        "params": {"threadId": run.thread_id, "turnId": run.turn_id},
                    }
                )
            except Exception:
                pass
        if run.proc is not None and run.proc.returncode is None:
            try:
                run.proc.terminate()
            except OSError:
                pass
        return {"run_id": run_id, "interrupted": True}

    def shutdown(self) -> None:
        with self._lock:
            active = list(self._runs.values())
        for run in active:
            if run.proc is not None and run.proc.returncode is None:
                try:
                    run.proc.kill()
                except OSError:
                    pass

    async def stream_turn(
        self,
        *,
        workspace_path: Optional[str],
        message: str,
        sandbox_mode: str = "workspace-write",
        approval_policy: str = "on-request",
        model_id: Optional[str] = None,
        thread_id: Optional[str] = None,
        command_override: Optional[List[str]] = None,
    ) -> AsyncIterator[Tuple[str, Dict[str, Any]]]:
        """Spawn ``codex app-server`` for a turn and yield ``(event_name, data)`` SSE tuples."""
        clean_msg = str(message or "").strip()
        if not clean_msg:
            raise BadRequest("invalid_request", "消息不能为空")

        # M1: strictly enforce allowed_workspaces whitelist.
        ws = resolve_allowed_workspace(self.desktop, workspace_path, require_explicit=True)
        assert ws is not None

        run_id = f"cdx_{uuid.uuid4().hex[:14]}"
        if command_override:
            cmd = [str(c) for c in command_override]
            bin_info: Dict[str, Any] = {"available": True, "path": cmd[0], "source": "override", "sandboxed": True}
        else:
            bin_info = locate_codex_binary(self.desktop.store.home, probe_version=False)
            if not bin_info["available"] or not bin_info["path"]:
                yield (
                    "error",
                    {
                        "run_id": run_id,
                        "code": "codex_binary_missing",
                        "sandboxed": False,
                        "install_hint": bin_info.get("install_hint"),
                        "message": bin_info.get("message") or "未检测到 codex 二进制",
                    },
                )
                return
            cmd = [str(bin_info["path"]), "app-server"]

        sync_info = sync_codex_config(
            self.desktop,
            sandbox_mode=sandbox_mode,
            approval_policy=approval_policy,
            model_id=model_id,
        )
        self.active_model_id = model_id or self.desktop.store.config.jai_default_model_id or None
        safe_env = build_safe_subprocess_env()
        # Prevent system VPN proxies from hijacking loopback traffic to 127.0.0.1
        for proxy_key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
            safe_env.pop(proxy_key, None)
        safe_env["NO_PROXY"] = "127.0.0.1,localhost,::1"
        safe_env["no_proxy"] = "127.0.0.1,localhost,::1"
        safe_env["CODEX_HOME"] = sync_info["codex_home"]
        # Inject local daemon bearer token into JARVIS_HUB_API_KEY so codex app-server
        # authenticates against /api/v1/codex/responses-proxy (Tier 3) without exposing
        # upstream Cloud JWTs or BYOK API keys outside the daemon process.
        proxy_token = str(getattr(self.desktop.store.config, "api_token", "") or "").strip()
        if not proxy_token:
            try:
                self.desktop.store.ensure_initialized()
                proxy_token = str(getattr(self.desktop.store.config, "api_token", "") or "").strip()
            except Exception:
                proxy_token = ""
        if proxy_token:
            safe_env["JARVIS_HUB_API_KEY"] = proxy_token

        run = CodexRun(
            run_id=run_id,
            workspace=str(ws),
            sandbox_mode=sync_info["sandbox_mode"],
            approval_policy=sync_info["approval_policy"],
            thread_id=thread_id,
        )
        with self._lock:
            self._runs[run_id] = run

        seq = 0

        def next_id() -> int:
            nonlocal seq
            seq += 1
            return seq

        async def read_next() -> Optional[Dict[str, Any]]:
            assert run.proc is not None and run.proc.stdout is not None
            while True:
                line = await asyncio.wait_for(run.proc.stdout.readline(), timeout=READ_TIMEOUT_SECONDS)
                if not line:
                    return None
                stripped = line.strip()
                if not stripped or not stripped.startswith(b"{"):
                    continue
                try:
                    obj = json.loads(stripped.decode("utf-8"))
                    if isinstance(obj, dict):
                        return obj
                except ValueError:
                    continue

        async def wait_response(expected_id: int) -> Dict[str, Any]:
            while True:
                msg = await asyncio.wait_for(read_next(), timeout=INIT_TIMEOUT_SECONDS)
                if msg is None:
                    raise RuntimeError("codex app-server 进程提前退出")
                if msg.get("id") == expected_id and ("result" in msg or "error" in msg):
                    if "error" in msg and msg["error"] is not None:
                        err = msg["error"]
                        detail = err.get("message") if isinstance(err, dict) else str(err)
                        raise RuntimeError(redact_text(str(detail or "codex app-server 错误")))
                    return msg.get("result") if isinstance(msg.get("result"), dict) else {}

        try:
            run.proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env=safe_env,
                cwd=str(ws),
            )
            yield (
                "session",
                {
                    "run_id": run_id,
                    "workspace": str(ws),
                    "sandbox_mode": run.sandbox_mode,
                    "approval_policy": run.approval_policy,
                    "sandboxed": bool(bin_info.get("sandboxed", True)),
                    "engine": "codex-app-server",
                    "codex_home": sync_info["codex_home"],
                },
            )

            # 1. initialize
            init_id = next_id()
            await run.send_json(
                {
                    "jsonrpc": "2.0",
                    "id": init_id,
                    "method": "initialize",
                    "params": {
                        "clientInfo": {
                            "name": "jarvis-desktop",
                            "title": "Jarvis Desktop",
                            "version": "3.2.2",
                        }
                    },
                }
            )
            await wait_response(init_id)
            await run.send_json({"jsonrpc": "2.0", "method": "initialized", "params": {}})

            # 2. thread/start (if not continuing an existing thread)
            if not run.thread_id:
                thr_id = next_id()
                await run.send_json(
                    {
                        "jsonrpc": "2.0",
                        "id": thr_id,
                        "method": "thread/start",
                        "params": {
                            "cwd": str(ws),
                            "sandbox": run.sandbox_mode,
                            "approvalPolicy": run.approval_policy,
                        },
                    }
                )
                thr_res = await wait_response(thr_id)
                thread_obj = thr_res.get("thread") if isinstance(thr_res.get("thread"), dict) else {}
                run.thread_id = str(thread_obj.get("id") or thr_res.get("threadId") or f"thr_{run_id}")

            # 3. turn/start
            turn_req_id = next_id()
            await run.send_json(
                {
                    "jsonrpc": "2.0",
                    "id": turn_req_id,
                    "method": "turn/start",
                    "params": {
                        "threadId": run.thread_id,
                        "input": [{"type": "text", "text": clean_msg}],
                        "cwd": str(ws),
                        "sandbox": run.sandbox_mode,
                        "approvalPolicy": run.approval_policy,
                    },
                }
            )

            # 4. Event loop: forward deltas, tool calls, diffs, approvals, completion.
            while not run.interrupted:
                msg = await read_next()
                if msg is None:
                    break

                if msg.get("id") == turn_req_id and isinstance(msg.get("result"), dict):
                    turn_obj = msg["result"].get("turn") if isinstance(msg["result"].get("turn"), dict) else {}
                    run.turn_id = str(turn_obj.get("id") or msg["result"].get("turnId") or "") or None
                    continue

                if msg.get("id") == turn_req_id and msg.get("error") is not None:
                    err = msg["error"]
                    detail = err.get("message") if isinstance(err, dict) else str(err)
                    yield ("error", {"run_id": run_id, "code": "codex_turn_error", "message": redact_text(str(detail))})
                    return

                # Server-initiated approval request
                if _is_approval_request(msg):
                    params = msg.get("params") if isinstance(msg.get("params"), dict) else {}
                    approval_id = f"apr_{uuid.uuid4().hex[:10]}"
                    method = str(msg.get("method") or "approval")
                    summary = str(
                        params.get("reason")
                        or params.get("command")
                        or f"Codex 请求审批：{method}"
                    )[:300]
                    pending = CodexPendingApproval(
                        approval_id=approval_id,
                        rpc_id=msg["id"],
                        method=method,
                        summary=summary,
                        params=params,
                    )
                    run.pending_approval = pending
                    yield (
                        "approval_required",
                        {
                            "run_id": run_id,
                            "approval_id": approval_id,
                            "method": method,
                            "summary": summary,
                            "params": params,
                        },
                    )
                    try:
                        await asyncio.wait_for(pending.event.wait(), timeout=APPROVAL_TIMEOUT_SECONDS)
                    except asyncio.TimeoutError:
                        pending.decision = "declined"
                    run.pending_approval = None
                    dec = pending.decision or "declined"
                    await run.send_json(
                        {
                            "jsonrpc": "2.0",
                            "id": msg["id"],
                            "result": {"decision": dec},
                        }
                    )
                    yield ("status", {"run_id": run_id, "approval_id": approval_id, "decision": dec})
                    continue

                method = str(msg.get("method") or "")
                params = msg.get("params") if isinstance(msg.get("params"), dict) else {}

                if method in ("item/agentMessage/delta", "turn/delta", "codex/event/agent_message_delta"):
                    text = str(params.get("delta") or params.get("text") or "")
                    if text:
                        yield ("delta", {"run_id": run_id, "text": text})
                elif method in (
                    "item/reasoning/summaryTextDelta",
                    "item/reasoning/textDelta",
                    "codex/event/agent_reasoning_delta",
                    "codex/event/reasoning_content_delta",
                ):
                    text = str(params.get("delta") or params.get("text") or "")
                    if text:
                        yield ("thinking", {"run_id": run_id, "text": text})
                elif method in ("item/started", "item/completed", "tool/call"):
                    item = params.get("item") if isinstance(params.get("item"), dict) else params
                    item_type = str(item.get("type") or "")
                    if item_type in ("userMessage", "agentMessage", "reasoning"):
                        continue
                    yield (
                        "tool_call",
                        {
                            "run_id": run_id,
                            "phase": method,
                            "item": item,
                        },
                    )
                elif method in ("turn/diff/updated", "patch/diff"):
                    diff = str(params.get("diff") or params.get("patch") or "")
                    yield ("diff", {"run_id": run_id, "diff": diff[:16_000]})
                elif method == "error":
                    err_obj = params.get("error") if isinstance(params.get("error"), dict) else {}
                    will_retry = bool(params.get("willRetry", False))
                    if not will_retry:
                        msg_err = redact_text(str(err_obj.get("message") or "Codex 引擎调用失败"))
                        yield ("error", {"run_id": run_id, "code": "codex_upstream_error", "message": msg_err})
                        return
                elif method == "turn/completed":
                    turn_obj = params.get("turn") if isinstance(params.get("turn"), dict) else {}
                    turn_status = str(turn_obj.get("status") or params.get("status") or "completed")
                    if turn_status == "failed":
                        err_obj = turn_obj.get("error") if isinstance(turn_obj.get("error"), dict) else {}
                        msg_err = redact_text(str(err_obj.get("message") or "Codex 执行失败"))
                        yield ("error", {"run_id": run_id, "code": "codex_turn_failed", "message": msg_err})
                        return
                    yield (
                        "done",
                        {
                            "run_id": run_id,
                            "thread_id": run.thread_id,
                            "turn_id": run.turn_id,
                            "interrupted": run.interrupted,
                            "status": turn_status,
                        },
                    )
                    return

            yield (
                "done",
                {
                    "run_id": run_id,
                    "thread_id": run.thread_id,
                    "turn_id": run.turn_id,
                    "interrupted": run.interrupted,
                    "status": "interrupted" if run.interrupted else "completed",
                },
            )
        except Exception as exc:
            LOGGER.warning("codex app-server run %s failed: %s", run_id, redact_text(str(exc)))
            yield (
                "error",
                {
                    "run_id": run_id,
                    "code": "codex_bridge_error",
                    "message": redact_text(str(exc)) or "Codex 引擎执行失败",
                },
            )
        finally:
            if run.proc is not None and run.proc.returncode is None:
                try:
                    run.proc.terminate()
                    await asyncio.wait_for(run.proc.wait(), timeout=2.0)
                except (asyncio.TimeoutError, ProcessLookupError, OSError):
                    try:
                        run.proc.kill()
                    except OSError:
                        pass
            with self._lock:
                self._runs.pop(run_id, None)
