"""macOS permissions guide endpoints (Tier 3: console-only)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Request

from ..container import DesktopApp
from ..errors import BadRequest

router = APIRouter(prefix="/permissions", tags=["permissions"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/status")
def get_permissions_status(request: Request) -> Dict[str, Any]:
    return _desktop(request).mac_permissions.status()


@router.post("/open-pane")
def open_permission_pane(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    permission_id = body.get("permission_id")
    uri = body.get("uri")
    return _desktop(request).mac_permissions.open_pane(
        permission_id=str(permission_id) if permission_id is not None else None,
        uri=str(uri) if uri is not None else None,
    )


@router.post("/complete")
def complete_permissions_guide(request: Request) -> Dict[str, Any]:
    return _desktop(request).mac_permissions.complete()


__all__ = ["router"]
