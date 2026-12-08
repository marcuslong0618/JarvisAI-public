"""Health and settings endpoints (contract 2.1)."""
from __future__ import annotations

import os
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Request

from ..config import ALLOW_LAN_ENV, LAN_HOST, LOOPBACK_HOSTS
from ..container import DesktopApp
from ..errors import BadRequest, Forbidden
from ..security import mask_secret
from ..services.media_files import is_sensitive_path

router = APIRouter(tags=["settings"])
health_router = APIRouter(tags=["health"])

EDITABLE_FIELDS = {
    "device_name",
    "listen_host",
    "listen_port",
    "jme_base_url",
    "linux_hub_url",
    "allowed_workspaces",
    "allowed_media_roots",
    "budget_daily_usd",
    "budget_monthly_usd",
    "usd_to_cny_rate",
    "cc_switch_db_path",
    "jme_timeout_seconds",
    "jme_token",
    "pinned_project_ids",
    "hidden_project_ids",
    "jai_default_model_id",
    "jai_fast_model_id",
    "jai_web_search_mode",
    "jai_reasoning_effort",
}


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _settings_payload(app: DesktopApp) -> Dict[str, Any]:
    token = app.store.jme_token()
    return app.store.config.public_dict(jme_token_masked=mask_secret(token))


@health_router.get("/health")
def get_health(request: Request) -> Dict[str, Any]:
    """Unauthenticated by design: the console needs it before it holds a token."""
    return _desktop(request).health_snapshot()


@router.get("/settings")
def get_settings(request: Request) -> Dict[str, Any]:
    return _settings_payload(_desktop(request))


@router.put("/settings")
def put_settings(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - EDITABLE_FIELDS - {"jme_token_masked", "node_id", "api_token"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持修改字段: {sorted(unknown)}")
    patch = {k: v for k, v in body.items() if k in EDITABLE_FIELDS and k != "jme_token"}
    _validate_patch(patch)
    if patch:
        app.store.update(patch)
    if "jme_token" in body:
        app.store.set_jme_token(body.get("jme_token"))
    app.audit.append(
        "settings.update",
        fields=sorted(k for k in body if k != "jme_token"),
        jme_token_changed="jme_token" in body,
    )
    return _settings_payload(app)


def _looks_absolute(path: str) -> bool:
    """A path the daemon will accept: POSIX absolute/``~`` or a Windows absolute.

    ``~`` is expanded later by :class:`WorkspaceEntry`; ``C:\\dir`` and
    ``\\\\host\\share\\dir`` are absolute on Windows. ``C:dir`` (drive-relative) and
    ``\\\\?\\`` (NT namespace) are refused by ``runtime.real_workspace_dir`` anyway,
    so they are not accepted here either.
    """
    if path.startswith(("/", "~")):
        return True
    if len(path) >= 3 and path[1] == ":" and path[2] in ("\\", "/") and path[0].isalpha():
        return True
    return path.startswith("\\\\") and not path.startswith("\\\\?\\")


def _validate_patch(patch: Dict[str, Any]) -> None:
    if "listen_port" in patch:
        try:
            port = int(patch["listen_port"])
        except (TypeError, ValueError):
            raise BadRequest("invalid_request", "listen_port 必须是整数")
        if not 1 <= port <= 65535:
            raise BadRequest("invalid_request", "listen_port 必须在 1..65535")
        patch["listen_port"] = port
    if "listen_host" in patch:
        allowed_hosts = list(LOOPBACK_HOSTS)
        if os.environ.get(ALLOW_LAN_ENV) == "1":
            allowed_hosts.append(LAN_HOST)
        if patch["listen_host"] not in allowed_hosts:
            raise BadRequest(
                "invalid_request",
                f"监听地址仅允许回环地址{'（已开启局域网模式）或 ' + LAN_HOST if LAN_HOST in allowed_hosts else ''}",
            )
    for field in ("budget_daily_usd", "budget_monthly_usd", "usd_to_cny_rate", "jme_timeout_seconds"):
        if field in patch:
            try:
                value = float(patch[field])
            except (TypeError, ValueError):
                raise BadRequest("invalid_request", f"{field} 必须是数字")
            if value < 0:
                raise BadRequest("invalid_request", f"{field} 不能为负数")
            patch[field] = value
    if "jme_base_url" in patch:
        value = str(patch["jme_base_url"] or "").strip()
        if value and not value.startswith(("http://", "https://")):
            raise BadRequest("invalid_request", "jme_base_url 必须以 http(s):// 开头")
        patch["jme_base_url"] = value
    if "allowed_workspaces" in patch:
        items = patch["allowed_workspaces"]
        if not isinstance(items, list):
            raise BadRequest("invalid_request", "allowed_workspaces 必须是数组")
        if len(items) > 64:
            raise BadRequest("invalid_request", "allowed_workspaces 最多 64 项")
        for item in items:
            if isinstance(item, dict):
                path = str(item.get("path") or "").strip()
            else:
                path = str(item or "").strip()
            if path and not _looks_absolute(path):
                raise BadRequest("invalid_request", "工作区路径必须为绝对路径（/ 或 ~ 开头，Windows 为 C:\\ 或 \\\\host\\share）")
    if "allowed_media_roots" in patch:
        roots = patch["allowed_media_roots"]
        if not isinstance(roots, list):
            raise BadRequest("invalid_request", "allowed_media_roots 必须是数组")
        if len(roots) > 32:
            raise BadRequest("invalid_request", "allowed_media_roots 最多 32 项")
        for item in roots:
            raw = str(item or "").strip()
            if not raw or not _looks_absolute(raw):
                raise BadRequest("invalid_request", "授权媒体目录必须为绝对路径（/ 或 ~ 开头）")
            from pathlib import Path

            if is_sensitive_path(Path(os.path.expanduser(raw))):
                raise Forbidden("path_forbidden", "禁止将系统或凭据敏感目录加入媒体白名单")
    for field in ("device_name", "linux_hub_url", "cc_switch_db_path"):
        if field in patch:
            patch[field] = str(patch[field] or "").strip()[:400]
    for field in ("pinned_project_ids", "hidden_project_ids"):
        if field in patch:
            if not isinstance(patch[field], list):
                raise BadRequest("invalid_request", f"{field} 必须是数组")
            patch[field] = [str(x or "").strip()[:128] for x in patch[field] if str(x or "").strip()][:256]
    for field in ("jai_default_model_id", "jai_fast_model_id"):
        if field in patch:
            patch[field] = str(patch[field] or "").strip()[:128]
    if "jai_web_search_mode" in patch:
        mode = str(patch["jai_web_search_mode"] or "").strip().lower()
        if mode not in ("auto", "force", "off"):
            raise BadRequest("invalid_request", "jai_web_search_mode 必须是 auto / force / off")
        patch["jai_web_search_mode"] = mode
    if "jai_reasoning_effort" in patch:
        effort = str(patch["jai_reasoning_effort"] or "").strip().lower()
        if effort not in ("minimal", "low", "medium", "high", "xhigh"):
            raise BadRequest("invalid_request", "jai_reasoning_effort 必须是 minimal / low / medium / high / xhigh")
        patch["jai_reasoning_effort"] = effort


__all__ = ["router", "health_router"]
