"""Desktop-only cloud account, quota, ledger, redeem, and sync endpoints."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from ..container import DesktopApp
from ..errors import BadRequest

router = APIRouter(prefix="/cloud", tags=["cloud"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _dict(payload: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if payload is None:
        return {}
    if not isinstance(payload, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return payload


@router.get("/status")
def cloud_status(request: Request) -> Dict[str, Any]:
    return _desktop(request).cloud_account.status()


@router.put("/config")
def update_cloud_config(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.update_config(str(body.get("cloud_base_url") or ""))


@router.post("/send-otp")
def cloud_send_otp(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.send_otp(
        email=str(body.get("email") or ""),
        purpose=str(body.get("purpose") or "register"),
    )


@router.post("/register")
def cloud_register(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.register(
        email=str(body.get("email") or ""),
        otp_code=str(body.get("otp_code") or ""),
        password=str(body.get("password") or ""),
        nickname=str(body.get("nickname") or ""),
    )


@router.post("/login")
def cloud_login(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.login(
        email=str(body.get("email") or ""),
        password=body.get("password"),
        otp_code=body.get("otp_code"),
    )


@router.post("/logout")
def cloud_logout(request: Request) -> Dict[str, Any]:
    return _desktop(request).cloud_account.logout()


@router.delete("/account")
def cloud_delete_account(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.delete_account(
        password=body.get("password"),
        otp_code=body.get("otp_code"),
    )


@router.get("/quota")
def cloud_quota(request: Request) -> Dict[str, Any]:
    return _desktop(request).cloud_account.get_quota()


@router.get("/ledger")
def cloud_ledger(
    request: Request,
    limit: int = Query(default=30, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    return _desktop(request).cloud_account.get_ledger(limit=limit, offset=offset)


@router.post("/redeem")
def cloud_redeem(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    return _desktop(request).cloud_account.redeem(str(body.get("code") or ""))


@router.get("/models")
def cloud_models(request: Request) -> Dict[str, Any]:
    return _desktop(request).cloud_account.list_models()


@router.post("/sync/now")
def cloud_sync_now(
    request: Request, payload: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    body = _dict(payload)
    prefs = body.get("preferences") if isinstance(body.get("preferences"), dict) else None
    return _desktop(request).cloud_account.sync_now(prefs)
