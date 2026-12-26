"""Desktop-only JAI chat endpoints (Tier 3 console bearer only).

    GET    /api/v1/chat/sessions
    POST   /api/v1/chat/sessions
    GET    /api/v1/chat/sessions/{session_id}
    PATCH  /api/v1/chat/sessions/{session_id}
    DELETE /api/v1/chat/sessions/{session_id}
    POST   /api/v1/chat/send                (SSE stream)
    POST   /api/v1/chat/{run_id}/approve
    POST   /api/v1/chat/{run_id}/cancel
"""
from __future__ import annotations

import json
from typing import Any, AsyncIterator, Dict, Optional

from fastapi import APIRouter, Query, Request
from starlette.responses import StreamingResponse

from ..container import DesktopApp
from ..errors import BadRequest, NotFound

router = APIRouter(tags=["chat"])

SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/chat/sessions")
def list_chat_sessions(
    request: Request,
    q: str = Query(default=""),
    limit: int = Query(default=50, ge=1, le=200),
) -> Dict[str, Any]:
    app = _desktop(request)
    items = app.chat_sessions.list_sessions(q=q, limit=limit)
    return {"sessions": items, "count": len(items)}


@router.post("/chat/sessions", status_code=201)
def create_chat_session(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    cfg = app.store.config
    session = app.chat_sessions.create_session(
        title=str(body.get("title") or ""),
        model_id=str(body.get("model_id") or cfg.jai_default_model_id or ""),
        reasoning_effort=str(body.get("reasoning_effort") or cfg.jai_reasoning_effort or "medium"),
        web_search_mode=str(body.get("web_search_mode") or cfg.jai_web_search_mode or "auto"),
    )
    return {"session": session}


@router.get("/chat/sessions/{session_id}")
def get_chat_session(request: Request, session_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    return {"session": app.chat_sessions.get_session(session_id)}


@router.patch("/chat/sessions/{session_id}")
def patch_chat_session(
    request: Request,
    session_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"title", "pinned", "model_id", "reasoning_effort", "web_search_mode"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    updated = app.chat_sessions.update_session(session_id, body)
    return {"session": updated}


@router.delete("/chat/sessions/{session_id}")
def delete_chat_session(request: Request, session_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    if not app.chat_sessions.delete_session(session_id):
        raise NotFound("chat_session_not_found", "对话不存在")
    return {"deleted": True, "session_id": session_id}


@router.post("/chat/send")
async def send_chat(request: Request, payload: Optional[Dict[str, Any]] = None) -> StreamingResponse:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {
        "session_id",
        "message",
        "model_id",
        "reasoning_effort",
        "web_search_mode",
        "attachments",
        "sandbox_mode",
        "workspace_path",
    }
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    message = str(body.get("message") or "").strip()
    attachments = body.get("attachments") or []
    if not message and not attachments:
        raise BadRequest("invalid_request", "消息不能为空")
    if not isinstance(attachments, list):
        raise BadRequest("invalid_request", "attachments 必须是数组")

    async def event_stream() -> AsyncIterator[bytes]:
        async for event_name, data in app.jai_chat.stream_send(
            session_id=body.get("session_id"),
            message=message,
            model_id=body.get("model_id"),
            reasoning_effort=body.get("reasoning_effort"),
            web_search_mode=body.get("web_search_mode"),
            attachments=attachments,
            sandbox_mode=body.get("sandbox_mode"),
            workspace_path=body.get("workspace_path"),
        ):
            encoded = json.dumps(data, ensure_ascii=False)
            yield f"event: {event_name}\ndata: {encoded}\n\n".encode("utf-8")

    return StreamingResponse(event_stream(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/chat/{run_id}/approve")
def approve_chat_run(
    request: Request,
    run_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return app.jai_chat.approve(
        run_id,
        str(body.get("approval_id") or ""),
        str(body.get("decision") or ""),
    )


@router.post("/chat/{run_id}/cancel")
def cancel_chat_run(request: Request, run_id: str) -> Dict[str, Any]:
    return _desktop(request).jai_chat.cancel(run_id)


__all__ = ["router"]
