"""Schedule, morning briefing, and JME hot backup endpoints.

Tier 2 (`router`, phone + console):
    GET /api/v1/schedules/briefings/latest
    GET /api/v1/schedules/briefings

Tier 3 (`console_router`, desktop console only):
    GET  /api/v1/schedules
    PUT  /api/v1/schedules/{schedule_id}
    POST /api/v1/schedules/{schedule_id}/run
    GET  /api/v1/schedules/history
    GET  /api/v1/schedules/backups
"""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from ..container import DesktopApp

router = APIRouter(tags=["schedules"])
console_router = APIRouter(tags=["schedules"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/schedules/briefings/latest")
def get_latest_briefing(request: Request) -> Dict[str, Any]:
    return _desktop(request).scheduler.latest_briefing()


@router.get("/schedules/briefings")
def list_briefings(request: Request, limit: int = Query(default=10, ge=1, le=30)) -> Dict[str, Any]:
    return _desktop(request).scheduler.list_briefings(limit=limit)


@console_router.get("/schedules")
def list_schedules(request: Request) -> Dict[str, Any]:
    return _desktop(request).scheduler.list_schedules()


@console_router.put("/schedules/{schedule_id}")
def update_schedule(
    request: Request,
    schedule_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    return _desktop(request).scheduler.update_schedule(schedule_id, payload or {})


@console_router.post("/schedules/{schedule_id}/run")
def run_schedule_now(request: Request, schedule_id: str) -> Dict[str, Any]:
    return _desktop(request).scheduler.run_now(schedule_id)


@console_router.get("/schedules/history")
def list_schedule_history(request: Request, limit: int = Query(default=30, ge=1, le=50)) -> Dict[str, Any]:
    return _desktop(request).scheduler.list_history(limit=limit)


@console_router.get("/schedules/backups")
def list_jme_backups(request: Request) -> Dict[str, Any]:
    return _desktop(request).scheduler.list_backups()


__all__ = ["router", "console_router"]
