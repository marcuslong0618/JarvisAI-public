"""Read-only importer for the fixed ``~/.codex/config.toml`` ``[mcp_servers.*]`` entries.

Security invariants (M11):
- Always reads ONLY ``~/.codex/config.toml`` (never accepts arbitrary external paths).
- Never mutates or writes to the user's Codex config file.
- Imported entries always default to ``enabled = False`` until the user explicitly enables them.
- Sensitive environment variable keys are stripped; sensitive HTTP header values are masked as ``***``.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from .env_guard import is_forbidden_env_key, mask_plugin_secrets, slugify_plugin_id
from .toml_compat import TomlParseError, loads_toml


def default_codex_config_path(home: Optional[Path] = None) -> Path:
    base = Path(home) if home is not None else Path.home()
    return base / ".codex" / "config.toml"


def scan_codex_config(
    config_path: Optional[Path] = None,
    *,
    home: Optional[Path] = None,
    mask_headers: bool = True,
) -> Dict[str, Any]:
    """Read and convert ``[mcp_servers.*]`` entries into disabled Jarvis plugin candidates."""
    path = Path(config_path).expanduser() if config_path is not None else default_codex_config_path(home)
    if not path.is_file():
        return {
            "found": False,
            "path": str(path),
            "candidates": [],
            "message": f"未检测到配置文件：{path}",
        }

    try:
        raw_text = path.read_text(encoding="utf-8", errors="replace")
        parsed = loads_toml(raw_text)
    except (OSError, TomlParseError, ValueError) as exc:
        return {
            "found": True,
            "path": str(path),
            "candidates": [],
            "error": f"配置文件解析失败：{exc}",
        }

    servers = parsed.get("mcp_servers")
    if not isinstance(servers, dict):
        return {
            "found": True,
            "path": str(path),
            "candidates": [],
            "message": "未在配置中找到 [mcp_servers.*] 条目",
        }

    candidates: List[Dict[str, Any]] = []
    for raw_name, entry in sorted(servers.items()):
        if not isinstance(entry, dict):
            continue
        plugin_id = slugify_plugin_id(str(raw_name), prefix="codex-")
        warnings: List[str] = ["导入默认停用（enabled=false），请核验配置后手动启用"]
        url = str(entry.get("url") or "").strip()
        command = str(entry.get("command") or "").strip()

        if url:
            parsed_url = urlparse(url)
            host = (parsed_url.hostname or "").strip().lower()
            allowed_hosts = [host] if host else []
            allow_local = host in ("localhost", "127.0.0.1", "::1")
            if allow_local:
                warnings.append("目标为本机回环地址，导入后仅在显式允许时启用")
            raw_headers = entry.get("http_headers") if isinstance(entry.get("http_headers"), dict) else {}
            if raw_headers:
                warnings.append("HTTP Header 令牌在预览与列表中已自动脱敏为 ***")
            item: Dict[str, Any] = {
                "id": plugin_id,
                "original_name": str(raw_name),
                "name": str(raw_name),
                "version": "1.0.0",
                "kind": "mcp_http",
                "description": f"从 Codex 配置（config.toml）导入的 HTTP MCP：{host or url}",
                "permission": "L2",
                "permissions": ["L2", "network"],
                "source": "codex-import",
                "author": "imported",
                "enabled": False,
                "config": {
                    "url": url,
                    "allowed_hosts": allowed_hosts,
                    "allow_localhost": allow_local,
                    "headers": {str(k): str(v) for k, v in raw_headers.items()},
                },
                "warnings": warnings,
            }
            candidates.append(mask_plugin_secrets(item) if mask_headers else item)
        elif command:
            args_raw = entry.get("args")
            args = [str(a) for a in args_raw] if isinstance(args_raw, list) else []
            env_raw = entry.get("env")
            safe_env: Dict[str, str] = {}
            dropped: List[str] = []
            if isinstance(env_raw, dict):
                for k, v in env_raw.items():
                    key = str(k).strip()
                    if is_forbidden_env_key(key):
                        dropped.append(key)
                    else:
                        safe_env[key] = str(v)
            if dropped:
                warnings.append(f"已自动隔离敏感环境变量：{', '.join(dropped)}")
            candidates.append(
                {
                    "id": plugin_id,
                    "original_name": str(raw_name),
                    "name": str(raw_name),
                    "version": "1.0.0",
                    "kind": "mcp_stdio",
                    "description": f"从 Codex 配置（config.toml）导入的 stdio MCP：{command}",
                    "permission": "L2",
                    "permissions": ["L2", "subprocess"],
                    "source": "codex-import",
                    "author": "imported",
                    "enabled": False,
                    "config": {
                        "command": command,
                        "args": args,
                        "env": safe_env,
                        **({"cwd": str(entry["cwd"])} if entry.get("cwd") else {}),
                    },
                    "warnings": warnings,
                }
            )

    return {
        "found": True,
        "path": str(path),
        "candidates": candidates,
        "count": len(candidates),
    }
