"""Security primitives for plugins, MCP processes, Hooks, and patches.

Invariants enforced here:
- Plugin IDs strictly match ``^[a-z0-9][a-z0-9-_]{1,63}$``.
- Subprocess environments use an explicit allowlist and NEVER leak secrets
  (``JARVIS_*``, ``OPENAI_*``, ``ANTHROPIC_*``, ``AWS_*``, API keys, tokens, JWTs).
- Filesystem paths are resolved and verified via ``is_relative_to`` with symlink
  escape checks.
- MCP HTTP URLs are screened for SSRF and optional ``allowed_hosts`` restrictions.
"""
from __future__ import annotations

import ipaddress
import os
import re
import socket
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlparse

from ..errors import BadRequest

PLUGIN_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-_]{1,63}$")

#: Explicit environment variable allowlist inherited from the daemon process.
SAFE_ENV_KEYS = (
    "PATH",
    "HOME",
    "USERPROFILE",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TMPDIR",
    "TEMP",
    "TMP",
    "SYSTEMROOT",
    "COMSPEC",
    "WINDIR",
)

#: Key prefixes that must NEVER be passed into plugin/MCP/Hook subprocesses.
FORBIDDEN_ENV_PREFIXES = (
    "JARVIS_",
    "OPENAI_",
    "ANTHROPIC_",
    "AWS_",
    "GOOGLE_API_",
    "GEMINI_API_",
    "DEEPSEEK_",
    "QWEN_",
    "DASHSCOPE_",
    "AZURE_OPENAI_",
    "CLOUDFLARE_",
    "CF_",
    "HF_TOKEN",
    "GITHUB_TOKEN",
    "GH_TOKEN",
)

_FORBIDDEN_KEY_SUBSTRINGS = (
    "API_KEY",
    "SECRET",
    "TOKEN",
    "PASSWORD",
    "PASSWD",
    "PRIVATE_KEY",
    "CREDENTIAL",
    "JWT",
    "BEARER",
)

_LOCALHOST_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def validate_plugin_id(plugin_id: str) -> str:
    """Validate and return a canonical plugin identifier."""
    clean = str(plugin_id or "").strip()
    if not PLUGIN_ID_RE.match(clean):
        raise BadRequest(
            "invalid_plugin_id",
            "插件 ID 不合法：仅允许小写字母、数字、连字符和下划线，长度 2–64 且以字母或数字开头",
        )
    return clean


def slugify_plugin_id(raw: str, *, prefix: str = "codex-") -> str:
    """Convert an arbitrary server name into a valid plugin ID."""
    lowered = str(raw or "").strip().lower()
    cleaned = re.sub(r"[^a-z0-9-_]+", "-", lowered).strip("-_")
    candidate = f"{prefix}{cleaned}" if prefix and not cleaned.startswith(prefix) else cleaned
    candidate = re.sub(r"-{2,}", "-", candidate).strip("-_")
    if not candidate or not candidate[0].isalnum():
        candidate = f"plugin-{candidate}" if candidate else "plugin-item"
    candidate = candidate[:64].rstrip("-_")
    if len(candidate) < 2:
        candidate = (candidate + "-0")[:2]
    return candidate


def is_forbidden_env_key(key: str) -> bool:
    """Return True if an environment variable name could carry secrets."""
    upper = str(key or "").strip().upper()
    if not upper or "=" in upper or "\x00" in upper:
        return True
    if any(upper.startswith(prefix) for prefix in FORBIDDEN_ENV_PREFIXES):
        return True
    if any(sub in upper for sub in _FORBIDDEN_KEY_SUBSTRINGS):
        return True
    return False


def build_safe_subprocess_env(explicit_env: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    """Construct a minimal, secret-free environment dictionary for subprocesses.

    Only keys in ``SAFE_ENV_KEYS`` are inherited from ``os.environ``. Caller-supplied
    ``explicit_env`` entries are accepted only if their key passes ``is_forbidden_env_key``.
    """
    env: Dict[str, str] = {}
    for key in SAFE_ENV_KEYS:
        val = os.environ.get(key)
        if val is not None:
            env[key] = str(val)

    if explicit_env:
        for raw_key, raw_val in explicit_env.items():
            key = str(raw_key or "").strip()
            if not key or is_forbidden_env_key(key):
                continue
            val = str(raw_val if raw_val is not None else "")
            if "\x00" in val:
                continue
            env[key] = val

    return env


def _is_relative_to(path: Path, root: Path) -> bool:
    """Python 3.9+ safe ``Path.is_relative_to`` wrapper."""
    try:
        return path.is_relative_to(root)
    except AttributeError:  # pragma: no cover - Python < 3.9 fallback
        try:
            path.relative_to(root)
            return True
        except ValueError:
            return False


def safe_resolve_within(
    root: Path,
    target: Path,
    *,
    allow_missing: bool = False,
    reject_symlinks: bool = True,
) -> Path:
    """Resolve ``target`` and verify it stays strictly inside ``root``.

    When ``reject_symlinks`` is True, any symlink component between ``root`` and
    ``target`` (or ``target`` itself) that exists is rejected if it escapes or
    points through a symlink.
    """
    root_resolved = Path(root).resolve()
    raw_target = Path(target)
    if not raw_target.is_absolute():
        candidate = root_resolved / raw_target
    else:
        candidate = raw_target

    if reject_symlinks:
        # Check every existing segment inside candidate relative to raw root/root_resolved.
        raw_root_str = str(Path(root))
        cand_str = str(candidate)
        check_path = candidate
        while True:
            if check_path.is_symlink():
                # Reject symlinks pointing outside root_resolved (or any symlink in strict mode).
                link_target = check_path.resolve()
                if not _is_relative_to(link_target, root_resolved):
                    raise BadRequest("symlink_escape", f"禁止通过符号链接逃逸目录: {check_path.name}")
                raise BadRequest("symlink_blocked", f"禁止访问符号链接路径: {check_path.name}")
            if check_path == root_resolved or str(check_path) == raw_root_str:
                break
            parent = check_path.parent
            if parent == check_path:
                break
            check_path = parent
            if len(cand_str) < len(raw_root_str) and check_path == Path(check_path.anchor):
                break

    resolved = candidate.resolve()
    if not _is_relative_to(resolved, root_resolved):
        raise BadRequest("path_traversal", "路径越界，已拦截")

    if not allow_missing and not resolved.exists():
        raise BadRequest("path_not_found", "目标路径不存在")

    return resolved


def _is_forbidden_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_mcp_http_url(
    url: str,
    allowed_hosts: Optional[List[str]] = None,
    *,
    allow_localhost: bool = False,
) -> Tuple[bool, str]:
    """Validate an MCP Streamable HTTP endpoint against SSRF and host allowlists."""
    raw = str(url or "").strip()
    if not raw or len(raw) > 2048:
        return False, "URL 为空或过长"
    try:
        parsed = urlparse(raw)
    except ValueError:
        return False, "URL 解析失败"
    if parsed.scheme not in ("http", "https"):
        return False, "仅允许 http 或 https 协议"
    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False, "缺少主机名"

    if allowed_hosts:
        normalized = {str(h).strip().lower() for h in allowed_hosts if str(h).strip()}
        if normalized and host not in normalized:
            return False, f"目标主机 {host} 不在 allowed_hosts 白名单内"

    if allow_localhost and host in _LOCALHOST_HOSTS:
        return True, ""

    if host in ("localhost", "ip6-localhost", "metadata.google.internal") or host.endswith(
        (".local", ".internal", ".localhost")
    ):
        return False, "禁止访问本机或内网保留域名"

    try:
        ip_literal = ipaddress.ip_address(host)
        if _is_forbidden_ip(ip_literal):
            return False, "禁止访问环回、私网或链路本地 IP"
        return True, ""
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(
            host,
            parsed.port or (443 if parsed.scheme == "https" else 80),
            type=socket.SOCK_STREAM,
        )
    except socket.gaierror:
        return False, "域名解析失败"
    if not infos:
        return False, "未解析到有效 IP"
    for info in infos:
        addr_str = info[4][0].split("%")[0]
        try:
            ip_obj = ipaddress.ip_address(addr_str)
        except ValueError:
            return False, "解析结果包含非法 IP"
        if _is_forbidden_ip(ip_obj):
            return False, "目标域名解析到受限内网 IP"
    return True, ""


def is_within_dir(root: Path, target: Path) -> bool:
    """Boolean helper checking resolved containment without raising."""
    try:
        return _is_relative_to(Path(target).resolve(), Path(root).resolve())
    except OSError:
        return False


_SENSITIVE_HEADER_TOKENS = (
    "authorization",
    "proxy-authorization",
    "token",
    "api-key",
    "apikey",
    "x-api-key",
    "secret",
    "cookie",
    "set-cookie",
    "auth",
    "bearer",
    "key",
)


def is_sensitive_header_name(name: str) -> bool:
    """Return True if an HTTP header name could carry credentials or tokens."""
    low = str(name or "").strip().lower()
    if not low:
        return False
    return any(tok in low for tok in _SENSITIVE_HEADER_TOKENS)


def mask_sensitive_headers(headers: Optional[Dict[str, Any]]) -> Dict[str, str]:
    """Return a copy of HTTP headers with any sensitive values masked as ``***``."""
    if not isinstance(headers, dict):
        return {}
    out: Dict[str, str] = {}
    for k, v in headers.items():
        key = str(k or "").strip()
        if not key:
            continue
        if is_sensitive_header_name(key):
            out[key] = "***"
        else:
            out[key] = str(v)
    return out


def mask_plugin_secrets(plugin: Dict[str, Any]) -> Dict[str, Any]:
    """Return a shallow-copied plugin dictionary with HTTP header secrets masked."""
    out = dict(plugin)
    cfg = out.get("config")
    if isinstance(cfg, dict) and isinstance(cfg.get("headers"), dict):
        cfg_copy = dict(cfg)
        cfg_copy["headers"] = mask_sensitive_headers(cfg.get("headers"))
        out["config"] = cfg_copy
    return out
