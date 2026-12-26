"""Lightweight MCP JSON-RPC 2.0 client supporting stdio and Streamable HTTP.

Security invariants:
- ``McpStdioClient`` always invokes ``asyncio.create_subprocess_exec`` (never a shell)
  with ``build_safe_subprocess_env`` so daemon secrets, API keys, and tokens never leak.
- ``McpHttpClient`` validates every URL via ``validate_mcp_http_url`` (SSRF + optional
  ``allowed_hosts`` allowlist) and disables HTTP redirects.
- Supports explicit ``abort()`` that immediately kills active stdio subprocesses.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from ..errors import BadRequest
from ..security import redact_text
from .env_guard import build_safe_subprocess_env, validate_mcp_http_url

MCP_PROTOCOL_VERSION = "2024-11-05"
DEFAULT_MCP_TIMEOUT = 15.0
MAX_MCP_RESPONSE_BYTES = 2 * 1024 * 1024


class McpError(RuntimeError):
    """Raised when an MCP transport or JSON-RPC call fails."""


class McpStdioClient:
    """JSON-RPC 2.0 client over stdio (supports both NDJSON and Content-Length framing)."""

    def __init__(
        self,
        command: str,
        args: Optional[List[str]] = None,
        *,
        env: Optional[Dict[str, str]] = None,
        cwd: Optional[str] = None,
        timeout: float = DEFAULT_MCP_TIMEOUT,
    ) -> None:
        self.command = str(command or "").strip()
        self.args = [str(a) for a in (args or [])]
        self.env = build_safe_subprocess_env(env)
        self.cwd = cwd
        self.timeout = max(1.0, float(timeout))
        self._proc: Optional[asyncio.subprocess.Process] = None
        self._seq = 0
        self._use_content_length = False

    async def start(self) -> None:
        if not self.command or "\x00" in self.command:
            raise McpError("MCP stdio 命令为空或非法")
        self._proc = await asyncio.create_subprocess_exec(
            self.command,
            *self.args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=self.env,
            cwd=self.cwd,
        )

    async def initialize(self) -> Dict[str, Any]:
        if self._proc is None:
            await self.start()
        result = await self._request(
            "initialize",
            {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "jarvis-desktop", "version": "3.2.2"},
            },
        )
        await self._notify("notifications/initialized", {})
        return result

    async def list_tools(self) -> List[Dict[str, Any]]:
        result = await self._request("tools/list", {})
        tools = result.get("tools") if isinstance(result, dict) else []
        return tools if isinstance(tools, list) else []

    async def call_tool(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        result = await self._request(
            "tools/call",
            {"name": str(name), "arguments": arguments if isinstance(arguments, dict) else {}},
        )
        return result if isinstance(result, dict) else {"content": result}

    def abort(self) -> None:
        """Immediately terminate the underlying stdio subprocess."""
        proc = self._proc
        if proc is not None and proc.returncode is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            except OSError:
                pass

    async def close(self) -> None:
        proc = self._proc
        self._proc = None
        if proc is None:
            return
        if proc.stdin is not None and not proc.stdin.is_closing():
            try:
                proc.stdin.close()
            except Exception:
                pass
        if proc.returncode is None:
            try:
                proc.terminate()
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except (asyncio.TimeoutError, ProcessLookupError, OSError):
                try:
                    proc.kill()
                    await asyncio.wait_for(proc.wait(), timeout=1.0)
                except Exception:
                    pass

    async def _send_raw(self, payload: Dict[str, Any]) -> None:
        assert self._proc is not None and self._proc.stdin is not None
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if self._use_content_length:
            frame = f"Content-Length: {len(encoded)}\r\n\r\n".encode("ascii") + encoded
        else:
            frame = encoded + b"\n"
        self._proc.stdin.write(frame)
        await asyncio.wait_for(self._proc.stdin.drain(), timeout=self.timeout)

    async def _read_message(self) -> Dict[str, Any]:
        assert self._proc is not None and self._proc.stdout is not None
        stdout = self._proc.stdout
        while True:
            line = await asyncio.wait_for(stdout.readline(), timeout=self.timeout)
            if not line:
                stderr_text = ""
                if self._proc.stderr is not None:
                    try:
                        err_bytes = await asyncio.wait_for(self._proc.stderr.read(4096), timeout=0.5)
                        stderr_text = redact_text(err_bytes.decode("utf-8", errors="replace").strip())
                    except Exception:
                        pass
                raise McpError(f"MCP 进程提前退出{(': ' + stderr_text) if stderr_text else ''}")
            stripped = line.strip()
            if not stripped:
                continue
            low = stripped.lower()
            if low.startswith(b"content-length:"):
                self._use_content_length = True
                try:
                    length = int(stripped.split(b":", 1)[1].strip())
                except ValueError as exc:
                    raise McpError("无效的 Content-Length 头") from exc
                if length <= 0 or length > MAX_MCP_RESPONSE_BYTES:
                    raise McpError("MCP 响应体超出限制")
                # Consume remaining headers until blank line.
                while True:
                    hdr = await asyncio.wait_for(stdout.readline(), timeout=self.timeout)
                    if not hdr or hdr in (b"\r\n", b"\n"):
                        break
                body = await asyncio.wait_for(stdout.readexactly(length), timeout=self.timeout)
                return json.loads(body.decode("utf-8"))
            if stripped.startswith(b"{"):
                if len(stripped) > MAX_MCP_RESPONSE_BYTES:
                    raise McpError("MCP 响应体超出限制")
                return json.loads(stripped.decode("utf-8"))

    async def _notify(self, method: str, params: Dict[str, Any]) -> None:
        await self._send_raw({"jsonrpc": "2.0", "method": method, "params": params})

    async def _request(self, method: str, params: Dict[str, Any]) -> Any:
        self._seq += 1
        req_id = self._seq
        await self._send_raw({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params})
        while True:
            msg = await self._read_message()
            if not isinstance(msg, dict):
                continue
            # Ignore notifications while waiting for the matching response id.
            if msg.get("id") != req_id:
                continue
            if "error" in msg and msg["error"] is not None:
                err = msg["error"]
                detail = err.get("message") if isinstance(err, dict) else str(err)
                raise McpError(redact_text(str(detail or "MCP 调用错误")))
            return msg.get("result")


class McpHttpClient:
    """JSON-RPC 2.0 client over Streamable HTTP with SSRF & ``allowed_hosts`` checks."""

    def __init__(
        self,
        url: str,
        *,
        allowed_hosts: Optional[List[str]] = None,
        allow_localhost: bool = False,
        headers: Optional[Dict[str, str]] = None,
        timeout: float = DEFAULT_MCP_TIMEOUT,
        transport: Any = None,
    ) -> None:
        self.url = str(url or "").strip()
        self.allowed_hosts = list(allowed_hosts or [])
        self.allow_localhost = bool(allow_localhost)
        self.extra_headers = dict(headers or {})
        self.timeout = max(1.0, float(timeout))
        self.transport = transport
        self._session_id: Optional[str] = None
        self._seq = 0

    def _validate(self) -> None:
        ok, reason = validate_mcp_http_url(
            self.url,
            allowed_hosts=self.allowed_hosts or None,
            allow_localhost=self.allow_localhost,
        )
        if not ok:
            raise BadRequest("ssrf_blocked", f"MCP HTTP URL 被安全策略拦截：{reason}")

    async def initialize(self) -> Dict[str, Any]:
        result = await self._request(
            "initialize",
            {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "jarvis-desktop", "version": "3.2.2"},
            },
        )
        return result if isinstance(result, dict) else {}

    async def list_tools(self) -> List[Dict[str, Any]]:
        result = await self._request("tools/list", {})
        tools = result.get("tools") if isinstance(result, dict) else []
        return tools if isinstance(tools, list) else []

    async def call_tool(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        result = await self._request(
            "tools/call",
            {"name": str(name), "arguments": arguments if isinstance(arguments, dict) else {}},
        )
        return result if isinstance(result, dict) else {"content": result}

    def _parse_response(self, resp: httpx.Response) -> Dict[str, Any]:
        ctype = (resp.headers.get("content-type") or "").lower()
        if "text/event-stream" in ctype:
            for block in resp.text.replace("\r\n", "\n").split("\n\n"):
                data_lines = [
                    line[5:].strip()
                    for line in block.split("\n")
                    if line.startswith("data:")
                ]
                if not data_lines:
                    continue
                payload = "\n".join(data_lines)
                try:
                    obj = json.loads(payload)
                    if isinstance(obj, dict) and ("result" in obj or "error" in obj):
                        return obj
                except ValueError:
                    continue
            raise McpError("MCP SSE 响应未包含有效 JSON-RPC 结果")
        data = resp.json()
        if not isinstance(data, dict):
            raise McpError("MCP HTTP 响应不是 JSON 对象")
        return data

    async def _request(self, method: str, params: Dict[str, Any]) -> Any:
        self._validate()
        self._seq += 1
        req_id = self._seq
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            **self.extra_headers,
        }
        if self._session_id:
            headers["Mcp-Session-Id"] = self._session_id

        body = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params}
        async with httpx.AsyncClient(
            timeout=self.timeout,
            follow_redirects=False,
            transport=self.transport,
        ) as client:
            resp = await client.post(self.url, headers=headers, json=body)
            sid = resp.headers.get("mcp-session-id")
            if sid:
                self._session_id = sid
            if resp.status_code >= 300 and resp.status_code < 400:
                raise McpError("拒绝 MCP HTTP 重定向（防 SSRF 绕过）")
            resp.raise_for_status()
            msg = self._parse_response(resp)

        if "error" in msg and msg["error"] is not None:
            err = msg["error"]
            detail = err.get("message") if isinstance(err, dict) else str(err)
            raise McpError(redact_text(str(detail or "MCP HTTP 调用错误")))
        return msg.get("result")


async def test_mcp_plugin(
    plugin: Dict[str, Any],
    *,
    timeout: float = 10.0,
    http_transport: Any = None,
) -> Dict[str, Any]:
    """Probe an MCP plugin (stdio or HTTP), run ``initialize`` + ``tools/list``."""
    kind = str(plugin.get("kind") or "")
    cfg = plugin.get("config") or {}
    started = time.monotonic()

    if kind == "skill":
        return {
            "ok": True,
            "kind": "skill",
            "latency_ms": 0,
            "tools": [],
            "message": "SKILL.md 插件格式校验通过",
            "error": None,
        }

    client: Any = None
    try:
        if kind == "mcp_stdio":
            client = McpStdioClient(
                command=str(cfg.get("command") or ""),
                args=list(cfg.get("args") or []),
                env=dict(cfg.get("env") or {}),
                cwd=cfg.get("cwd"),
                timeout=timeout,
            )
            await client.initialize()
            tools = await client.list_tools()
        elif kind == "mcp_http":
            client = McpHttpClient(
                url=str(cfg.get("url") or ""),
                allowed_hosts=list(cfg.get("allowed_hosts") or []),
                allow_localhost=bool(cfg.get("allow_localhost", False)),
                headers=dict(cfg.get("headers") or {}),
                timeout=timeout,
                transport=http_transport,
            )
            await client.initialize()
            tools = await client.list_tools()
        else:
            return {
                "ok": False,
                "kind": kind,
                "latency_ms": 0,
                "tools": [],
                "error": f"不支持的插件类型: {kind}",
            }

        elapsed_ms = int((time.monotonic() - started) * 1000)
        tool_summaries = [
            {
                "name": str(t.get("name") or ""),
                "description": str(t.get("description") or "")[:160],
            }
            for t in tools[:50]
            if isinstance(t, dict) and t.get("name")
        ]
        return {
            "ok": True,
            "kind": kind,
            "latency_ms": elapsed_ms,
            "tools": tool_summaries,
            "error": None,
        }
    except BadRequest as exc:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "kind": kind,
            "latency_ms": elapsed_ms,
            "tools": [],
            "error": exc.message,
        }
    except Exception as exc:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "kind": kind,
            "latency_ms": elapsed_ms,
            "tools": [],
            "error": redact_text(str(exc)) or "MCP 连通测试失败",
        }
    finally:
        if isinstance(client, McpStdioClient):
            await client.close()


async def call_mcp_plugin_tool(
    plugin: Dict[str, Any],
    tool_name: str,
    arguments: Optional[Dict[str, Any]] = None,
    *,
    timeout: float = DEFAULT_MCP_TIMEOUT,
    active_clients: Optional[List[McpStdioClient]] = None,
    http_transport: Any = None,
) -> Dict[str, Any]:
    """Execute a single MCP tool call and return the JSON result."""
    kind = str(plugin.get("kind") or "")
    cfg = plugin.get("config") or {}
    if kind == "mcp_stdio":
        client = McpStdioClient(
            command=str(cfg.get("command") or ""),
            args=list(cfg.get("args") or []),
            env=dict(cfg.get("env") or {}),
            cwd=cfg.get("cwd"),
            timeout=timeout,
        )
        if active_clients is not None:
            active_clients.append(client)
        try:
            await client.initialize()
            return await client.call_tool(tool_name, arguments)
        finally:
            if active_clients is not None and client in active_clients:
                active_clients.remove(client)
            await client.close()
    if kind == "mcp_http":
        http_client = McpHttpClient(
            url=str(cfg.get("url") or ""),
            allowed_hosts=list(cfg.get("allowed_hosts") or []),
            allow_localhost=bool(cfg.get("allow_localhost", False)),
            headers=dict(cfg.get("headers") or {}),
            timeout=timeout,
            transport=http_transport,
        )
        await http_client.initialize()
        return await http_client.call_tool(tool_name, arguments)
    raise BadRequest("unsupported_plugin_kind", f"插件类型不支持工具调用: {kind}")
