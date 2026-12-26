"""Jarvis Desktop v3.2.2 open Agent platform, plugins, and Codex compatibility."""
from __future__ import annotations

from .agents_md import load_cascading_agents_md
from .env_guard import (
    FORBIDDEN_ENV_PREFIXES,
    PLUGIN_ID_RE,
    SAFE_ENV_KEYS,
    build_safe_subprocess_env,
    is_forbidden_env_key,
    safe_resolve_within,
    validate_mcp_http_url,
    validate_plugin_id,
)
from .registry import PluginRegistry
from .skills_loader import SKILLS_CATALOG_BUDGET_BYTES, SkillsLoader

__all__ = [
    "FORBIDDEN_ENV_PREFIXES",
    "PLUGIN_ID_RE",
    "SAFE_ENV_KEYS",
    "SKILLS_CATALOG_BUDGET_BYTES",
    "PluginRegistry",
    "SkillsLoader",
    "build_safe_subprocess_env",
    "is_forbidden_env_key",
    "load_cascading_agents_md",
    "safe_resolve_within",
    "validate_mcp_http_url",
    "validate_plugin_id",
]
