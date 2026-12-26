"""Desktop-only Plugin Marketplace & Codex Compatibility endpoints (Tier 3 console bearer).

Security invariants:
- ``GET /plugins/installed`` always masks sensitive HTTP header values as ``***`` (M11).
- ``POST /plugins/import-codex`` reads ONLY the fixed ``~/.codex/config.toml`` path and
  imports entries with ``enabled = False`` (M11).
- ``workspace_path`` query params are strictly validated against ``allowed_workspaces`` (M1).
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from ..container import DesktopApp
from ..errors import BadRequest
from ..plugins.agents_md import load_cascading_agents_md
from ..plugins.env_guard import mask_plugin_secrets
from ..plugins.executor import resolve_allowed_workspace

router = APIRouter(tags=["plugins"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _resolve_ws(app: DesktopApp, workspace_path: str) -> Optional[Path]:
    return resolve_allowed_workspace(app, workspace_path or None, require_explicit=False)


@router.get("/plugins/marketplace")
def get_marketplace(request: Request) -> Dict[str, Any]:
    app = _desktop(request)
    items = app.plugins.list_marketplace()
    return {"items": items, "count": len(items)}


@router.get("/plugins/installed")
def get_installed(request: Request) -> Dict[str, Any]:
    app = _desktop(request)
    items = app.plugins.list_installed(masked=True)
    return {"items": items, "count": len(items)}


@router.post("/plugins/install", status_code=201)
def install_plugin(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    manifest = body.get("manifest") if isinstance(body.get("manifest"), dict) else body
    skill_content = body.get("skill_content")
    installed = app.plugins.install(
        manifest,
        skill_content=str(skill_content) if skill_content is not None else None,
    )
    return {"plugin": mask_plugin_secrets(installed)}


@router.post("/plugins/import-codex")
def import_codex(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    # M11: Do NOT allow arbitrary external config_path reads.
    if body.get("config_path"):
        raise BadRequest("forbidden_config_path", "出于安全限制，仅允许只读固定路径 ~/.codex/config.toml")
    selected_ids = body.get("selected_ids")
    if selected_ids is not None and not isinstance(selected_ids, list):
        raise BadRequest("invalid_request", "selected_ids 必须是字符串数组")
    dry_run = bool(body.get("dry_run", selected_ids is None))
    return app.plugins.import_codex(
        config_path=None,
        selected_ids=[str(x) for x in selected_ids] if selected_ids is not None else None,
        dry_run=dry_run,
    )


@router.post("/plugins/{plugin_id}/toggle")
def toggle_plugin(
    request: Request,
    plugin_id: str,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    app = _desktop(request)
    body = payload or {}
    enabled = body.get("enabled") if isinstance(body, dict) and "enabled" in body else None
    plugin = app.plugins.toggle(plugin_id, enabled=bool(enabled) if enabled is not None else None)
    return {"plugin": mask_plugin_secrets(plugin)}


@router.post("/plugins/{plugin_id}/test")
async def test_plugin(request: Request, plugin_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    return await app.plugins.test_plugin(plugin_id)


@router.delete("/plugins/{plugin_id}")
def delete_plugin(request: Request, plugin_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    return app.plugins.uninstall(plugin_id)


@router.post("/plugins/runs/{run_id}/approve")
def approve_plugin_run(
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


@router.post("/plugins/runs/{run_id}/abort")
def abort_plugin_run(request: Request, run_id: str) -> Dict[str, Any]:
    return _desktop(request).jai_chat.cancel(run_id)


@router.get("/plugins/skills")
def list_skills(
    request: Request,
    workspace_path: str = Query(default=""),
) -> Dict[str, Any]:
    app = _desktop(request)
    ws = _resolve_ws(app, workspace_path)
    return app.skills.build_metadata_prompt(workspace=ws)


@router.get("/plugins/agents-md")
def get_agents_md(
    request: Request,
    workspace_path: str = Query(default=""),
) -> Dict[str, Any]:
    app = _desktop(request)
    ws = _resolve_ws(app, workspace_path)
    return load_cascading_agents_md(workspace=ws, cwd=ws)


__all__ = ["router"]
