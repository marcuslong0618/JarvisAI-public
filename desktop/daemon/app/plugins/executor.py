"""Plugin & workspace execution helpers (strictly enforces allowed_workspaces)."""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..errors import BadRequest
from .agents_md import load_cascading_agents_md
from .env_guard import is_within_dir
from .mcp_client import McpStdioClient, call_mcp_plugin_tool
from .skills_loader import extract_skill_triggers, is_skills_command

DEFAULT_MAX_STEPS = 8
VALID_SANDBOX_MODES = ("read-only", "workspace-write", "danger-full-access")


def normalize_sandbox_mode(mode: Optional[str]) -> str:
    clean = str(mode or "workspace-write").strip().lower()
    if clean in VALID_SANDBOX_MODES:
        return clean
    return "workspace-write"


def _truncate_preview(value: Any, limit: int = 800) -> str:
    try:
        text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    except Exception:
        text = str(value)
    return text[:limit] + ("…" if len(text) > limit else "")


def resolve_allowed_workspace(
    desktop: Any,
    workspace_path: Optional[str] = None,
    *,
    require_explicit: bool = False,
) -> Optional[Path]:
    """Validate and resolve a workspace path strictly against ``allowed_workspaces`` (M1)."""
    allowed_entries = list(getattr(desktop.store.config, "allowed_workspaces", None) or [])
    allowed_roots: List[Path] = []
    for entry in allowed_entries:
        try:
            p = Path(entry.path).expanduser().resolve()
            if p.is_dir():
                allowed_roots.append(p)
        except OSError:
            continue

    raw = str(workspace_path or "").strip()
    if not raw:
        if require_explicit:
            raise BadRequest("workspace_required", "请先选择已授权的工作区目录")
        return allowed_roots[0] if allowed_roots else None

    candidate = Path(raw).expanduser()
    try:
        resolved = candidate.resolve()
    except OSError as exc:
        raise BadRequest("invalid_workspace", f"工作区路径无效: {exc}") from exc

    if not resolved.is_dir():
        raise BadRequest("invalid_workspace", f"工作区目录不存在: {resolved}")

    if not allowed_roots:
        raise BadRequest("workspace_not_allowed", "尚未配置工作区白名单，请在「设置」或「工作台」添加工作区")

    for root in allowed_roots:
        if resolved == root or is_within_dir(root, resolved):
            return resolved

    raise BadRequest("workspace_not_allowed", "所选目录不在 allowed_workspaces 白名单内")


class AgentExecutor:
    """High-level coordinator bridging AGENTS.md, Skills, and MCP into JaiChatEngine."""

    def __init__(self, desktop: Any, *, max_steps: int = DEFAULT_MAX_STEPS) -> None:
        self.desktop = desktop
        self.max_steps = max_steps

    def resolve_workspace(self, workspace_path: Optional[str] = None, *, strict: bool = True) -> Optional[Path]:
        if strict:
            return resolve_allowed_workspace(self.desktop, workspace_path, require_explicit=False)
        return resolve_allowed_workspace(self.desktop, None, require_explicit=False)

    def build_context_injection(
        self,
        *,
        message: str,
        workspace: Optional[Path] = None,
    ) -> Dict[str, Any]:
        """Collect cascading AGENTS.md, <=8KB skill catalog, and on-demand skill bodies."""
        agents_info = load_cascading_agents_md(workspace=workspace, cwd=workspace)
        skills_catalog = self.desktop.skills.build_metadata_prompt(workspace=workspace)
        triggered_names = extract_skill_triggers(message)
        loaded_skills: List[Dict[str, Any]] = []
        for name in triggered_names[:4]:
            loaded = self.desktop.skills.load_skill_body(name, workspace=workspace)
            if loaded is not None:
                loaded_skills.append(loaded)

        return {
            "agents_md": agents_info,
            "skills_catalog": skills_catalog,
            "loaded_skills": loaded_skills,
            "skills_command": is_skills_command(message),
        }

    def format_skills_listing(self, workspace: Optional[Path] = None) -> str:
        cat = self.desktop.skills.build_metadata_prompt(workspace=workspace)
        skills = cat.get("skills") or []
        if not skills:
            return "当前未发现任何 Agent Skills。可在「插件」页安装内置模板，或在 `~/.agents/skills/` / `<workspace>/.agents/skills/` 中放入 `SKILL.md`。"
        lines = [
            f"已发现 {cat['total_skills']} 个 Skills（元数据预算 {cat['used_bytes']} / {cat['budget_bytes']} B）：",
        ]
        for s in skills:
            lines.append(f"- **`${s['slug']}`**（{s['source']} · {s['permission']}）：{s['description'] or '无简介'}")
        lines.append("\n在对话中输入 `$<skill-name>` 即可按需加载完整正文。")
        return "\n".join(lines)

    async def call_mcp_tool(
        self,
        plugin_id: str,
        tool_name: str,
        arguments: Optional[Dict[str, Any]] = None,
        *,
        active_clients: Optional[List[McpStdioClient]] = None,
    ) -> Dict[str, Any]:
        plugin = self.desktop.plugins.get_plugin(plugin_id)
        if not plugin.get("enabled", True):
            raise BadRequest("plugin_disabled", f"插件 {plugin_id} 当前已停用")
        started = time.monotonic()
        result = await call_mcp_plugin_tool(
            plugin,
            tool_name,
            arguments,
            active_clients=active_clients,
        )
        return {
            "plugin_id": plugin_id,
            "tool": tool_name,
            "duration_ms": int((time.monotonic() - started) * 1000),
            "result": result,
        }

    @staticmethod
    def build_step_trace(
        step_id: str,
        title: str,
        *,
        status: str = "done",
        tool: Optional[str] = None,
        duration_ms: Optional[int] = None,
        args: Any = None,
        result: Any = None,
        approval_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        step: Dict[str, Any] = {
            "id": step_id,
            "title": title,
            "status": status,
        }
        if tool:
            step["tool"] = tool
        if duration_ms is not None:
            step["duration_ms"] = int(duration_ms)
        if args is not None:
            step["args_preview"] = _truncate_preview(args, 500)
        if result is not None:
            step["result_preview"] = _truncate_preview(result, 800)
        if approval_id:
            step["approval_id"] = approval_id
        return step
