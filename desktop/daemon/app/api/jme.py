"""Embedded JME HTTP surface.

Route shapes mirror the phone's ``IMemoryProvider`` one-for-one so a single
client implementation can drive either backend:

    GET    /api/v1/jme/status            -> {mode, connected, memoryCount, pendingSyncCount}
    GET    /api/v1/jme/memories?q=       -> search (``q``) or list (no ``q``)
    POST   /api/v1/jme/memories          -> create
    GET    /api/v1/jme/memories/{id}     -> read one
    PATCH  /api/v1/jme/memories/{id}     -> update
    DELETE /api/v1/jme/memories/{id}     -> soft forget
    POST   /api/v1/jme/sync              -> idempotent offline batch upsert
    POST   /api/v1/jme/import            -> one-shot legacy import (read-only source)
    GET    /api/v1/jme/import/candidates -> what an import *would* find (dry run)

Every response is additive: unknown client fields are rejected rather than
ignored, so a version skew fails loudly instead of writing partial records.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from ..container import DesktopApp
from ..errors import BadRequest
from ..services.embedded_jme import DEFAULT_LIMIT, MAX_BATCH, MAX_LIMIT

router = APIRouter(tags=["jme"])
#: Console-only half of the JME surface. A paired phone owns its memories, but the
#: importer reads an *arbitrary filesystem path* chosen by the caller — that is a
#: desktop-console operation, never a pocket one. Separating the router is what
#: makes the distinction enforceable in ``api/__init__.py`` instead of by comment.
console_router = APIRouter(tags=["jme"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _store(request: Request):
    return _desktop(request).jme_store


@router.get("/jme/status")
def jme_status(request: Request) -> Dict[str, Any]:
    """Contract shape plus the extra fields the desktop console renders."""
    status = _store(request).status()
    pending = _desktop(request).pending_sync_count()
    status["pendingSyncCount"] = pending
    status["memoryCount"] = status.get("memory_count", 0)
    return status


@router.get("/jme/memories")
def jme_list_or_search(
    request: Request,
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=DEFAULT_LIMIT),
    offset: int = Query(default=0),
    memory_type: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    since_seq: Optional[int] = Query(default=None),
) -> Dict[str, Any]:
    store = _store(request)
    if q is not None and q.strip():
        return store.search(q, limit=limit, offset=offset, memory_type=memory_type, status=status)
    return store.list_items(
        limit=limit,
        offset=offset,
        memory_type=memory_type,
        status=status,
        since_seq=since_seq,
    )


@router.get("/jme/memories/{memory_id}")
def jme_get(request: Request, memory_id: str) -> Dict[str, Any]:
    return {"data": _store(request).get(memory_id)}


@router.post("/jme/memories", status_code=201)
def jme_create(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    created = _store(request).create(body)
    organizer = getattr(_desktop(request), "memory_organizer", None)
    if organizer is not None:
        organizer.trigger_background(reason="write", debounce_seconds=5.0)
    return {"data": created}


@router.patch("/jme/memories/{memory_id}")
def jme_update(
    request: Request, memory_id: str, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return {"data": _store(request).update(memory_id, body)}


@router.delete("/jme/memories/{memory_id}")
def jme_delete(
    request: Request,
    memory_id: str,
    reason: Optional[str] = Query(default=None),
    hard: bool = Query(default=False),
) -> Dict[str, Any]:
    """Soft forget by default: JME keeps history, and so does this store."""
    return _store(request).delete(memory_id, reason=reason, hard=hard)


@router.post("/jme/sync")
def jme_sync(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Idempotent upsert of the phone's offline queue (``syncPendingChanges()``)."""
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    records = body.get("records")
    if records is None:
        records = []
    if not isinstance(records, list):
        raise BadRequest("invalid_request", "records 必须是数组")
    if len(records) > MAX_BATCH:
        raise BadRequest("invalid_request", f"单批最多 {MAX_BATCH} 条")
    result = _store(request).apply_sync_batch(records)
    result["batch_size"] = len(records)
    organizer = getattr(_desktop(request), "memory_organizer", None)
    if organizer is not None:
        has_writes = bool(result.get("inserted") or result.get("updated"))
        organizer.trigger_background(
            reason="sync_connect",
            debounce_seconds=3.0,
            respect_cooldown=not has_writes,
        )
    return result


@console_router.post("/jme/import")
def jme_import(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """One-shot import from an existing JME database.

    ``source_path`` is required (no guessing where somebody's old data lives).
    ``dry_run`` defaults to **true** so a mis-click cannot write anything; the
    console's button sends ``dry_run: false`` only after showing the preview.
    """
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"source_path", "dry_run"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    raw = str(body.get("source_path") or "").strip()
    if not raw:
        raise BadRequest("invalid_request", "source_path 不能为空")
    if len(raw) > 400:
        raise BadRequest("invalid_request", "source_path 过长")
    dry_run = body.get("dry_run", True)
    if not isinstance(dry_run, bool):
        raise BadRequest("invalid_request", "dry_run 必须是布尔值")
    return _store(request).import_from_jme(Path(raw), dry_run=dry_run)


@console_router.get("/jme/import/candidates")
def jme_import_candidates(
    request: Request, source_path: str = Query(..., max_length=400)
) -> Dict[str, Any]:
    """Dry-run preview for the console (no writes at all)."""
    return _store(request).preview_import(Path(source_path))


@console_router.post("/jme/organize")
def jme_organize_now(request: Request) -> Dict[str, Any]:
    """Run an immediate LLM memory consolidation pass."""
    organizer = getattr(_desktop(request), "memory_organizer", None)
    if organizer is None:
        return {"status": "skipped", "reason": "记忆整理服务未启用"}
    return organizer.organize_all(reason="manual")


@console_router.get("/jme/organize/status")
def jme_organize_status(request: Request) -> Dict[str, Any]:
    """Return status and last run summary of the LLM memory organizer."""
    organizer = getattr(_desktop(request), "memory_organizer", None)
    if organizer is None:
        return {"running": False, "last_run_at": None, "last_result": None}
    return organizer.status()


@router.get("/jme/audit")
def jme_audit(request: Request, limit: int = Query(default=50)) -> Dict[str, Any]:
    """Recent memory mutations recorded inside the embedded store."""
    return {"entries": _store(request).recent_audit(limit=limit)}


@router.get("/jme/jkg/overview")
def jme_jkg_overview(request: Request) -> Dict[str, Any]:
    """Read-only JKG overview derived from the embedded desktop store."""
    return _store(request).jkg_overview()


__all__ = ["router", "console_router", "MAX_LIMIT"]
