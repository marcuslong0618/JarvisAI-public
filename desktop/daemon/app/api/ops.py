"""Controlled Mac system operations API (Tier 2: device-reachable)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Request

from ..container import DesktopApp
from ..errors import BadRequest

router = APIRouter(prefix="/ops", tags=["ops"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/status")
def ops_status(request: Request) -> Dict[str, Any]:
    return _desktop(request).mac_ops.capabilities()


@router.post("/cleanup/scan")
def cleanup_scan(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    min_age_days = int(body.get("min_age_days") if body.get("min_age_days") is not None else 30)
    return _desktop(request).mac_ops.scan_cleanup(min_age_days=min_age_days)


@router.post("/cleanup/execute")
def cleanup_execute(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    confirm_token = str(body.get("confirm_token") or "")
    raw_ids = body.get("item_ids")
    item_ids: List[str] = [str(x) for x in raw_ids] if isinstance(raw_ids, list) else []
    return _desktop(request).mac_ops.execute_cleanup(confirm_token, item_ids)


@router.post("/downloads")
async def create_download(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    url = str(body.get("url") or "").strip()
    if not url:
        raise BadRequest("invalid_request", "缺少 url")
    filename = str(body["filename"]) if body.get("filename") else None
    target_dir = str(body["target_dir"]) if body.get("target_dir") else None
    return await _desktop(request).mac_ops.start_download(
        url, filename=filename, target_dir=target_dir
    )


@router.get("/downloads")
def list_downloads(request: Request) -> Dict[str, Any]:
    return _desktop(request).mac_ops.list_downloads()


@router.post("/downloads/{download_id}/cancel")
def cancel_download(request: Request, download_id: str) -> Dict[str, Any]:
    return _desktop(request).mac_ops.cancel_download(download_id)


@router.post("/install/plan")
def plan_install(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    package = str(body.get("package") or "")
    return _desktop(request).mac_ops.plan_install(package)


@router.post("/install/execute")
def execute_install(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body = payload or {}
    package = str(body.get("package") or "")
    return _desktop(request).mac_ops.execute_install(package)


__all__ = ["router"]
