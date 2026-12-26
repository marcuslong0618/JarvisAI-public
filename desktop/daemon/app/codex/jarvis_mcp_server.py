"""Built-in Jarvis stdio MCP Server registered to ``codex app-server``.

Exposes JarvisAI's unique local capabilities to the true OpenAI Codex open-source
engine without any external MCP framework dependencies:
- ``jarvis_file_search``: queries the v3.2.1 read-only WAL fast file search index
  (local/WeChat/WeCom documents).
- ``jarvis_memory_recall``: read-only search against the embedded JME v6 database.
- ``jarvis_memory_save``: sanitized write to JME v6 (blocks base64 images & secrets).

Launch via:
    python -m app.codex.jarvis_mcp_server
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import ConfigStore
from ..security import redact_text
from ..services.embedded_jme import EmbeddedJme
from ..services.media_files import MediaFilesService

MCP_PROTOCOL_VERSION = "2024-11-05"
_BASE64_IMAGE_RE = re.compile(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{32,}")

TOOLS: List[Dict[str, Any]] = [
    {
        "name": "jarvis_file_search",
        "description": "Search local, WeChat, and WeCom office documents using the v3.2.1 fast WAL index.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Search keywords or filename."},
                "kind": {"type": "string", "enum": ["all", "doc", "video", "image", "audio"], "default": "all"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 30, "default": 10},
            },
            "required": ["query"],
        },
    },
    {
        "name": "jarvis_memory_recall",
        "description": "Read-only semantic/keyword recall from the Jarvis embedded JME v6 memory store.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Memory search query."},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 6},
            },
        },
    },
    {
        "name": "jarvis_memory_save",
        "description": "Save a sanitized text note into Jarvis embedded JME v6 memory (no images or secrets).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "Memory content to store."},
                "summary": {"type": "string", "description": "Short summary (optional)."},
                "memory_type": {
                    "type": "string",
                    "enum": ["PROFILE", "SEMANTIC", "EPISODIC", "PROJECT", "WORKING", "REFLECTION"],
                    "default": "EPISODIC",
                },
            },
            "required": ["content"],
        },
    },
]


class JarvisMcpHandler:
    """In-process dispatcher for ``jarvis_mcp_server`` (also directly unit-testable)."""

    def __init__(self, store_home: Optional[Path] = None) -> None:
        if store_home is not None:
            self.store = ConfigStore(home=Path(store_home))
        else:
            raw = (os.environ.get("JARVIS_DESKTOP_HOME") or "").strip()
            self.store = ConfigStore(home=Path(raw)) if raw else ConfigStore()
        self.jme = EmbeddedJme(self.store.home / "jme" / "embedded.db")
        self.media_files = MediaFilesService(self.store)

    def handle_request(self, msg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        method = str(msg.get("method") or "")
        req_id = msg.get("id")
        params = msg.get("params") if isinstance(msg.get("params"), dict) else {}

        # Notifications carry no id and expect no response.
        if req_id is None:
            return None

        try:
            if method == "initialize":
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": MCP_PROTOCOL_VERSION,
                        "capabilities": {"tools": {}},
                        "serverInfo": {"name": "jarvis-builtin", "version": "3.2.2"},
                    },
                }
            if method == "tools/list":
                return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
            if method == "tools/call":
                name = str(params.get("name") or "")
                args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
                data = self._call_tool(name, args)
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                        "isError": False,
                    },
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"},
            }
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": redact_text(str(exc)) or "Tool execution failed"}],
                    "isError": True,
                },
            }

    def _call_tool(self, name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        if name == "jarvis_file_search":
            query = str(args.get("query") or "").strip()
            kind = str(args.get("kind") or "all").strip().lower()
            limit = max(1, min(int(args.get("limit") or 10), 30))
            res = self.media_files.search_files(query=query, kind=kind, limit=limit)
            items = [
                {
                    "name": it.get("name"),
                    "path": it.get("path"),
                    "source": it.get("source"),
                    "size_bytes": it.get("size_bytes"),
                    "modified_at": it.get("modified_at"),
                }
                for it in (res.get("items") or [])
            ]
            return {"query": query, "count": len(items), "elapsed_ms": res.get("elapsed_ms", 0), "items": items}

        if name == "jarvis_memory_recall":
            query = str(args.get("query") or "").strip()
            limit = max(1, min(int(args.get("limit") or 6), 20))
            res = (
                self.jme.search(query, limit=limit, status="ACTIVE")
                if query
                else self.jme.list_items(limit=limit, status="ACTIVE")
            )
            items = [
                {
                    "id": it.get("id"),
                    "memory_type": it.get("memory_type"),
                    "summary": it.get("summary") or str(it.get("content") or "")[:120],
                    "content": str(it.get("content") or "")[:400],
                    "updated_at": it.get("updated_at"),
                }
                for it in (res.get("data") or [])
            ]
            return {"count": len(items), "items": items}

        if name == "jarvis_memory_save":
            raw_content = str(args.get("content") or "").strip()
            if not raw_content:
                raise ValueError("content 不能为空")
            if _BASE64_IMAGE_RE.search(raw_content):
                raise ValueError("禁止将原图 base64 数据写入 JME 记忆库")
            sanitized = redact_text(raw_content)
            mtype = str(args.get("memory_type") or "EPISODIC").upper()
            if mtype not in ("PROFILE", "SEMANTIC", "EPISODIC", "PROJECT", "WORKING", "REFLECTION"):
                mtype = "EPISODIC"
            summary = redact_text(str(args.get("summary") or sanitized[:80]))
            created = self.jme.create(
                {
                    "memory_type": mtype,
                    "content": sanitized,
                    "summary": summary,
                    "importance": 6.0,
                    "confidence": 0.85,
                }
            )
            return {"saved": True, "id": created.get("id"), "memory_type": mtype}

        raise ValueError(f"Unknown tool: {name}")


def main() -> None:  # pragma: no cover - stdio entrypoint
    handler = JarvisMcpHandler()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        if not isinstance(msg, dict):
            continue
        resp = handler.handle_request(msg)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":  # pragma: no cover
    main()
