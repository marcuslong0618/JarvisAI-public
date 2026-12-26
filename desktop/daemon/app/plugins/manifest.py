"""Manifest validation for ``jarvis-plugin.json`` and ``SKILL.md`` frontmatter."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple

from ..errors import BadRequest
from .env_guard import is_forbidden_env_key, validate_plugin_id

VALID_KINDS = ("skill", "mcp_stdio", "mcp_http")
VALID_PERMISSIONS = ("L0", "L1", "L2", "L3")
_FRONTMATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*(?:\n(.*))?\Z", re.DOTALL)


def _unquote(value: str) -> str:
    s = value.strip()
    if len(s) >= 2 and ((s[0] == '"' and s[-1] == '"') or (s[0] == "'" and s[-1] == "'")):
        return s[1:-1]
    return s


def parse_skill_frontmatter(text: str) -> Tuple[Dict[str, Any], str]:
    """Parse lightweight YAML frontmatter from a ``SKILL.md`` file without external deps."""
    raw = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    match = _FRONTMATTER_RE.match(raw)
    if not match:
        return {}, raw.strip()

    header, body = match.group(1), (match.group(2) or "").strip()
    meta: Dict[str, Any] = {}
    current_list_key: str = ""
    for raw_line in header.split("\n"):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key:
            lst = meta.setdefault(current_list_key, [])
            if isinstance(lst, list):
                lst.append(_unquote(stripped[2:]))
            continue
        if ":" not in raw_line:
            continue
        key_part, val_part = raw_line.split(":", 1)
        key = key_part.strip()
        val = val_part.strip()
        if not key:
            continue
        if val == "":
            meta[key] = []
            current_list_key = key
        elif val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            meta[key] = [_unquote(x) for x in inner.split(",") if x.strip()] if inner else []
            current_list_key = ""
        elif val.lower() in ("true", "false"):
            meta[key] = val.lower() == "true"
            current_list_key = ""
        else:
            meta[key] = _unquote(val)
            current_list_key = ""
    return meta, body


def validate_plugin_manifest(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and normalize a plugin manifest payload."""
    if not isinstance(raw, dict):
        raise BadRequest("invalid_manifest", "插件清单必须是 JSON 对象")

    plugin_id = validate_plugin_id(str(raw.get("id") or ""))
    kind = str(raw.get("kind") or "skill").strip().lower()
    if kind not in VALID_KINDS:
        raise BadRequest("invalid_manifest", f"不支持的插件类型: {kind}（允许 {VALID_KINDS}）")

    name = str(raw.get("name") or plugin_id).strip()[:80]
    version = str(raw.get("version") or "1.0.0").strip()[:32]
    description = str(raw.get("description") or "").strip()[:400]
    source = str(raw.get("source") or "local").strip()[:40]
    author = str(raw.get("author") or "community").strip()[:64]
    enabled = True if raw.get("enabled") is None else bool(raw.get("enabled"))

    perm = str(raw.get("permission") or ("L0" if kind == "skill" else "L2")).strip().upper()
    if perm not in VALID_PERMISSIONS:
        perm = "L2"

    raw_perms = raw.get("permissions")
    if isinstance(raw_perms, list):
        permissions = [str(p).strip()[:32] for p in raw_perms if str(p).strip()][:12]
    else:
        permissions = [perm]

    raw_cfg = raw.get("config")
    cfg_in = raw_cfg if isinstance(raw_cfg, dict) else {}
    config: Dict[str, Any] = {}

    if kind == "mcp_stdio":
        command = str(cfg_in.get("command") or "").strip()
        if not command or "\x00" in command:
            raise BadRequest("invalid_manifest", "mcp_stdio 插件必须指定 command")
        args_in = cfg_in.get("args") or []
        if not isinstance(args_in, list):
            raise BadRequest("invalid_manifest", "args 必须是字符串数组")
        args = [str(a) for a in args_in[:64] if "\x00" not in str(a)]
        env_in = cfg_in.get("env") or {}
        if not isinstance(env_in, dict):
            raise BadRequest("invalid_manifest", "env 必须是键值对象")
        safe_env: Dict[str, str] = {}
        dropped_env_keys: List[str] = []
        for k, v in env_in.items():
            key = str(k or "").strip()
            if not key:
                continue
            if is_forbidden_env_key(key):
                dropped_env_keys.append(key)
                continue
            safe_env[key] = str(v)
        config = {
            "command": command,
            "args": args,
            "env": safe_env,
        }
        if dropped_env_keys:
            config["dropped_env_keys"] = dropped_env_keys
        if cfg_in.get("cwd"):
            config["cwd"] = str(cfg_in["cwd"]).strip()[:512]
    elif kind == "mcp_http":
        url = str(cfg_in.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            raise BadRequest("invalid_manifest", "mcp_http 插件 url 必须是 http:// 或 https://")
        hosts_in = cfg_in.get("allowed_hosts") or []
        if isinstance(hosts_in, str):
            hosts_in = [h.strip() for h in hosts_in.split(",") if h.strip()]
        allowed_hosts = [str(h).strip().lower() for h in hosts_in if str(h).strip()][:32]
        config = {
            "url": url,
            "allowed_hosts": allowed_hosts,
            "allow_localhost": bool(cfg_in.get("allow_localhost", False)),
        }
        headers_in = cfg_in.get("headers") or {}
        if isinstance(headers_in, dict):
            config["headers"] = {
                str(k).strip(): str(v)
                for k, v in headers_in.items()
                if str(k).strip() and str(k).strip().lower() not in ("host", "content-length")
            }
    else:
        entry = str(cfg_in.get("entry") or "SKILL.md").strip()
        if ".." in entry or entry.startswith("/") or entry.startswith("\\"):
            raise BadRequest("invalid_manifest", "skill 入口路径不合法")
        config = {"entry": entry}

    return {
        "id": plugin_id,
        "name": name,
        "version": version,
        "kind": kind,
        "description": description,
        "permission": perm,
        "permissions": permissions,
        "source": source,
        "author": author,
        "enabled": enabled,
        "config": config,
    }
