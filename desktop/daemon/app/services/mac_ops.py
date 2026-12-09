"""Controlled Mac system operations: trash cleanup, SSRF-guarded downloads, and safe brew."""
from __future__ import annotations

import asyncio
import ctypes
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import unquote, urlparse

import httpx

from ..audit import AuditLog
from ..config import ConfigStore
from ..errors import BadRequest, Forbidden, Gone, NotFound
from ..security import redact_text
from .media_files import is_sensitive_path, resolve_authorized_file

BREW_PKG_RE = re.compile(r"^[a-z0-9][a-z0-9@._+-]{0,63}$")
WINGET_PKG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,99}$")
CLEANUP_TOKEN_TTL_SECONDS = 15 * 60
CLEANUP_EXTENSIONS = frozenset({".dmg", ".pkg", ".zip", ".tar", ".gz", ".tmp", ".part"})

FO_DELETE = 3
FOF_SILENT = 0x0004
FOF_NOCONFIRMATION = 0x0010
FOF_ALLOWUNDO = 0x0040
FOF_NOERRORUI = 0x0400


class _SHFILEOPSTRUCTW(ctypes.Structure):
    _fields_ = [
        ("hwnd", ctypes.c_void_p),
        ("wFunc", ctypes.c_uint),
        ("pFrom", ctypes.c_wchar_p),
        ("pTo", ctypes.c_wchar_p),
        ("fFlags", ctypes.c_uint16),
        ("fAnyOperationsAborted", ctypes.c_int),
        ("hNameMappings", ctypes.c_void_p),
        ("lpszProgressTitle", ctypes.c_wchar_p),
    ]


def _move_to_windows_recycle_bin(path: Path) -> None:
    """Move *path* to the Windows Recycle Bin via SHFileOperationW (never hard-delete)."""
    double_null_path = str(path) + "\x00\x00"
    op = _SHFILEOPSTRUCTW()
    op.hwnd = None
    op.wFunc = FO_DELETE
    op.pFrom = double_null_path
    op.pTo = None
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI
    op.fAnyOperationsAborted = 0
    op.hNameMappings = None
    op.lpszProgressTitle = None

    ret = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if ret != 0 or op.fAnyOperationsAborted:
        raise OSError(f"SHFileOperationW failed (code={ret}, aborted={op.fAnyOperationsAborted})")


def _now_iso(ts: Optional[float] = None) -> str:
    dt = datetime.fromtimestamp(ts if ts is not None else time.time(), tz=timezone.utc)
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z")


def validate_brew_package(package: str) -> str:
    pkg = str(package or "").strip()
    if not BREW_PKG_RE.fullmatch(pkg):
        raise BadRequest(
            "invalid_package",
            "软件包名格式不合法，仅允许小写字母、数字及 @._+-",
        )
    return pkg


def validate_winget_package(package: str) -> str:
    pkg = str(package or "").strip()
    if not WINGET_PKG_RE.fullmatch(pkg):
        raise BadRequest(
            "invalid_package",
            "软件包 ID 格式不合法，仅允许字母、数字及 ._-+",
        )
    return pkg


def _sanitize_filename(raw_name: str) -> str:
    name = unquote(str(raw_name or "").strip())
    if not name or "/" in name or "\\" in name or ".." in name or "\x00" in name:
        raise BadRequest("invalid_filename", "文件名包含非法路径字符")
    if name in (".", ".."):
        raise BadRequest("invalid_filename", "文件名不合法")
    return name[:180]


@dataclass
class CleanupCandidate:
    item_id: str
    path: Path
    name: str
    size_bytes: int
    category: str
    age_days: int

    def to_public_dict(self) -> Dict[str, Any]:
        return {
            "item_id": self.item_id,
            "name": self.name,
            "size_bytes": self.size_bytes,
            "category": self.category,
            "age_days": self.age_days,
        }


@dataclass
class CleanupPlan:
    token: str
    expires_at: float
    items: Dict[str, CleanupCandidate] = field(default_factory=dict)


@dataclass
class DownloadJob:
    download_id: str
    url: str
    filename: str
    dest_path: Path
    status: str = "running"
    downloaded_bytes: int = 0
    total_bytes: Optional[int] = None
    error: Optional[str] = None
    created_at: str = field(default_factory=_now_iso)
    task: Optional[asyncio.Task[None]] = None

    def to_public_dict(self) -> Dict[str, Any]:
        pct: Optional[float] = None
        if self.total_bytes and self.total_bytes > 0:
            pct = round(min(100.0, (self.downloaded_bytes / self.total_bytes) * 100.0), 1)
        return {
            "download_id": self.download_id,
            "filename": self.filename,
            "status": self.status,
            "downloaded_bytes": self.downloaded_bytes,
            "total_bytes": self.total_bytes,
            "percent": pct,
            "error": self.error,
            "created_at": self.created_at,
        }


class MacOpsService:
    """Controlled cleanup (Trash only), downloads (SSRF guarded), and brew ops."""

    def __init__(self, store: ConfigStore, *, audit: Optional[AuditLog] = None) -> None:
        self.store = store
        self.audit = audit
        self._lock = threading.RLock()
        self._cleanup_plans: Dict[str, CleanupPlan] = {}
        self._downloads: Dict[str, DownloadJob] = {}

    def _allowed_roots(self) -> List[Path]:
        out: List[Path] = []
        for raw in self.store.config.allowed_media_roots:
            p = Path(os.path.expanduser(str(raw)))
            try:
                resolved = p.resolve(strict=False)
            except OSError:
                continue
            if not is_sensitive_path(resolved) and resolved.is_dir():
                out.append(resolved)
        return out

    def capabilities(self) -> Dict[str, Any]:
        recent_audit: List[Dict[str, Any]] = []
        if self.audit is not None:
            recent_audit = [
                row
                for row in self.audit.tail(60)
                if str(row.get("action") or "").startswith("ops.")
            ][:20]
        if sys.platform == "win32":
            plat = "windows"
        elif sys.platform == "darwin":
            plat = "macos"
        else:
            plat = "linux"
        has_winget = shutil.which("winget") is not None
        has_brew = shutil.which("brew") is not None
        pkg_mgr: Optional[str]
        if plat == "windows":
            pkg_mgr = "winget" if has_winget else None
        else:
            pkg_mgr = "brew" if has_brew else None
        return {
            "platform": plat,
            "tools": {
                "mdfind": shutil.which("mdfind") is not None,
                "ffmpeg": shutil.which("ffmpeg") is not None,
                "brew": has_brew,
                "winget": has_winget,
                "package_manager": pkg_mgr,
                "trash_backend": "recycle_bin" if plat == "windows" else "trash",
            },
            "allowed_media_roots": list(self.store.config.allowed_media_roots),
            "recent_audit": recent_audit,
        }

    # ------------------------------------------------------------------ cleanup
    def scan_cleanup(self, *, min_age_days: int = 30) -> Dict[str, Any]:
        """Read-only scan for old installers/archives in authorized roots."""
        age_threshold = max(0, int(min_age_days))
        now = time.time()
        roots = self._allowed_roots()
        candidates: Dict[str, CleanupCandidate] = {}
        total_bytes = 0

        for root in roots:
            # Scan Downloads-like roots or explicitly configured sandboxes
            for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
                dirnames[:] = [d for d in dirnames if not d.startswith(".")]
                for fname in filenames:
                    if fname.startswith("."):
                        continue
                    fpath = Path(dirpath) / fname
                    ext = fpath.suffix.lower()
                    if ext not in CLEANUP_EXTENSIONS:
                        continue
                    try:
                        resolved = resolve_authorized_file(fpath, [root])
                        st = resolved.stat()
                    except (Forbidden, OSError):
                        continue
                    age_days = int((now - st.st_mtime) // 86400)
                    if age_days < age_threshold:
                        continue
                    item_id = uuid.uuid4().hex[:12]
                    cand = CleanupCandidate(
                        item_id=item_id,
                        path=resolved,
                        name=resolved.name,
                        size_bytes=int(st.st_size),
                        category="archive_or_installer",
                        age_days=age_days,
                    )
                    candidates[item_id] = cand
                    total_bytes += cand.size_bytes
                    if len(candidates) >= 100:
                        break
                if len(candidates) >= 100:
                    break

        token = secrets.token_urlsafe(20)
        plan = CleanupPlan(
            token=token,
            expires_at=now + CLEANUP_TOKEN_TTL_SECONDS,
            items=candidates,
        )
        with self._lock:
            self._prune_cleanup_plans_locked()
            self._cleanup_plans[token] = plan

        return {
            "confirm_token": token,
            "count": len(candidates),
            "total_bytes": total_bytes,
            "min_age_days": age_threshold,
            "items": [c.to_public_dict() for c in candidates.values()],
        }

    def execute_cleanup(
        self,
        confirm_token: str,
        item_ids: List[str],
        *,
        trash_dir: Optional[Path] = None,
    ) -> Dict[str, Any]:
        """Move selected items to macOS Trash (never permanent rm/unlink)."""
        clean_token = str(confirm_token or "").strip()
        if not clean_token:
            raise BadRequest("invalid_request", "缺少 confirm_token")
        if not isinstance(item_ids, list) or not item_ids:
            raise BadRequest("invalid_request", "item_ids 不能为空")

        with self._lock:
            plan = self._cleanup_plans.get(clean_token)
        if plan is None:
            raise NotFound("cleanup_plan_not_found", "清理确认令牌无效或不存在")
        if time.time() > plan.expires_at:
            with self._lock:
                self._cleanup_plans.pop(clean_token, None)
            raise Gone("cleanup_plan_expired", "清理确认令牌已过期，请重新扫描")

        roots = [str(r) for r in self._allowed_roots()]
        use_recycle_bin = trash_dir is None and sys.platform == "win32"
        target_trash: Optional[Path] = None
        if not use_recycle_bin:
            target_trash = Path(trash_dir) if trash_dir is not None else (Path.home() / ".Trash")
            target_trash.mkdir(parents=True, exist_ok=True)

        moved_count = 0
        freed_bytes = 0
        failed_items: List[Dict[str, str]] = []

        for raw_id in item_ids:
            item_id = str(raw_id or "").strip()
            cand = plan.items.get(item_id)
            if cand is None:
                failed_items.append({"item_id": item_id, "reason": "条目不在本次扫描清单中"})
                continue
            try:
                resolved = resolve_authorized_file(cand.path, roots)
                if not resolved.is_file():
                    failed_items.append({"item_id": item_id, "reason": "文件不存在"})
                    continue
                if use_recycle_bin:
                    _move_to_windows_recycle_bin(resolved)
                else:
                    assert target_trash is not None
                    dest = target_trash / resolved.name
                    if dest.exists():
                        dest = target_trash / f"{resolved.stem}_{int(time.time())}_{secrets.token_hex(3)}{resolved.suffix}"
                    shutil.move(str(resolved), str(dest))
                moved_count += 1
                freed_bytes += cand.size_bytes
            except Exception as exc:
                failed_items.append({"item_id": item_id, "reason": redact_text(str(exc))})

        with self._lock:
            self._cleanup_plans.pop(clean_token, None)

        if self.audit is not None:
            self.audit.append(
                "ops.cleanup.execute",
                moved_count=moved_count,
                freed_bytes=freed_bytes,
                failed_count=len(failed_items),
            )
        return {
            "moved_count": moved_count,
            "freed_bytes": freed_bytes,
            "failed_items": failed_items,
            "trash_mode": True,
        }

    def _prune_cleanup_plans_locked(self) -> None:
        now = time.time()
        expired = [k for k, v in self._cleanup_plans.items() if now > v.expires_at]
        for k in expired:
            self._cleanup_plans.pop(k, None)

    # ------------------------------------------------------------------ downloads
    def _default_download_dir(self) -> Path:
        roots = self._allowed_roots()
        if not roots:
            raise Forbidden("path_forbidden", "未配置授权媒体/下载目录")
        for r in roots:
            if r.name.lower() == "downloads":
                return r
        return roots[0]

    async def start_download(
        self,
        url: str,
        *,
        filename: Optional[str] = None,
        target_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        from .jai_chat import is_safe_public_url

        clean_url = str(url or "").strip()
        safe, reason = is_safe_public_url(clean_url)
        if not safe:
            raise BadRequest("ssrf_blocked", f"下载链接被安全策略拦截：{reason}")

        roots = [str(r) for r in self._allowed_roots()]
        if target_dir:
            dest_dir = resolve_authorized_file(target_dir, roots)
            if not dest_dir.is_dir():
                raise BadRequest("invalid_request", "目标下载目录不存在")
        else:
            dest_dir = self._default_download_dir()

        if filename:
            clean_name = _sanitize_filename(filename)
        else:
            parsed = urlparse(clean_url)
            base = Path(unquote(parsed.path or "")).name
            clean_name = _sanitize_filename(base or f"download_{int(time.time())}.bin")

        dest_path = resolve_authorized_file(dest_dir / clean_name, roots)
        download_id = uuid.uuid4().hex[:12]
        job = DownloadJob(
            download_id=download_id,
            url=clean_url,
            filename=clean_name,
            dest_path=dest_path,
        )
        with self._lock:
            self._downloads[download_id] = job

        job.task = asyncio.create_task(self._run_download(job))
        if self.audit is not None:
            self.audit.append("ops.download.start", download_id=download_id, filename=clean_name)
        return job.to_public_dict()

    async def _run_download(self, job: DownloadJob) -> None:
        from .jai_chat import is_safe_public_url

        part_path = job.dest_path.with_name(job.dest_path.name + ".part")
        try:
            async with httpx.AsyncClient(timeout=60.0, follow_redirects=False) as client:
                current_url = job.url
                for _ in range(4):
                    safe, reason = is_safe_public_url(current_url)
                    if not safe:
                        raise BadRequest("ssrf_blocked", f"重定向地址被拦截：{reason}")
                    async with client.stream("GET", current_url) as resp:
                        if resp.status_code in (301, 302, 303, 307, 308):
                            loc = resp.headers.get("location")
                            if not loc:
                                raise BadRequest("download_failed", "重定向缺少 Location")
                            current_url = loc
                            continue
                        resp.raise_for_status()
                        cl = resp.headers.get("content-length")
                        if cl and cl.isdigit():
                            job.total_bytes = int(cl)
                        with open(part_path, "wb") as handle:
                            async for chunk in resp.aiter_bytes(64 * 1024):
                                handle.write(chunk)
                                job.downloaded_bytes += len(chunk)
                        os.replace(part_path, job.dest_path)
                        job.status = "completed"
                        return
                raise BadRequest("download_failed", "重定向次数过多")
        except asyncio.CancelledError:
            job.status = "cancelled"
            if part_path.exists():
                try:
                    os.unlink(part_path)
                except OSError:
                    pass
        except Exception as exc:
            job.status = "failed"
            job.error = redact_text(str(exc))
            if part_path.exists():
                try:
                    os.unlink(part_path)
                except OSError:
                    pass

    def list_downloads(self) -> Dict[str, Any]:
        with self._lock:
            items = [j.to_public_dict() for j in self._downloads.values()]
        items.reverse()
        return {"count": len(items), "downloads": items}

    def cancel_download(self, download_id: str) -> Dict[str, Any]:
        with self._lock:
            job = self._downloads.get(str(download_id or "").strip())
        if job is None:
            raise NotFound("download_not_found", "下载任务不存在")
        if job.task is not None and not job.task.done():
            job.task.cancel()
        job.status = "cancelled"
        return job.to_public_dict()

    # ------------------------------------------------------------------ brew / winget install
    def plan_install(self, package: str) -> Dict[str, Any]:
        if sys.platform == "win32":
            return self._plan_winget_install(package)
        pkg = validate_brew_package(package)
        brew_bin = shutil.which("brew")
        command = f"brew install {pkg}"
        if not brew_bin:
            return {
                "package": pkg,
                "brew_available": False,
                "command": command,
                "version": None,
                "description": "本机未安装 Homebrew，暂无法自动执行安装",
            }
        try:
            proc = subprocess.run(
                [brew_bin, "info", "--json=v2", pkg],
                shell=False,
                capture_output=True,
                text=True,
                timeout=12,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            return {
                "package": pkg,
                "brew_available": True,
                "command": command,
                "version": None,
                "description": f"查询包信息失败：{redact_text(str(exc))}",
            }
        if proc.returncode != 0:
            return {
                "package": pkg,
                "brew_available": True,
                "command": command,
                "version": None,
                "description": "未在 Homebrew 仓库找到该软件包或查询失败",
            }
        version = None
        desc = ""
        try:
            parsed = json.loads(proc.stdout)
            formulae = parsed.get("formulae") or []
            if formulae:
                f0 = formulae[0]
                desc = str(f0.get("desc") or "")
                version = str((f0.get("versions") or {}).get("stable") or "")
        except ValueError:
            pass
        return {
            "package": pkg,
            "brew_available": True,
            "command": command,
            "version": version or None,
            "description": desc or f"将通过 Homebrew 安装 {pkg}",
        }

    def _plan_winget_install(self, package: str) -> Dict[str, Any]:
        pkg = validate_winget_package(package)
        winget_bin = shutil.which("winget")
        command = f"winget install --id {pkg} --exact --silent --accept-source-agreements --accept-package-agreements"
        if not winget_bin:
            return {
                "package": pkg,
                "winget_available": False,
                "brew_available": False,
                "package_manager": "winget",
                "command": command,
                "version": None,
                "description": "本机未安装 winget（Windows 应用安装程序），暂无法自动执行安装",
            }
        try:
            proc = subprocess.run(
                [winget_bin, "show", "--id", pkg, "--exact", "--accept-source-agreements"],
                shell=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=15,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            return {
                "package": pkg,
                "winget_available": True,
                "brew_available": False,
                "package_manager": "winget",
                "command": command,
                "version": None,
                "description": f"查询包信息失败：{redact_text(str(exc))}",
            }
        if proc.returncode != 0:
            return {
                "package": pkg,
                "winget_available": True,
                "brew_available": False,
                "package_manager": "winget",
                "command": command,
                "version": None,
                "description": "未在 winget 仓库找到该软件包或查询失败",
            }
        version = None
        desc = ""
        for line in (proc.stdout or "").splitlines():
            stripped = line.strip()
            if stripped.startswith(("Version:", "版本:")):
                version = stripped.split(":", 1)[1].strip() or None
            elif stripped.startswith(("Description:", "描述:")):
                desc = stripped.split(":", 1)[1].strip()
        return {
            "package": pkg,
            "winget_available": True,
            "brew_available": False,
            "package_manager": "winget",
            "command": command,
            "version": version,
            "description": desc or f"将通过 winget 安装 {pkg}",
        }

    def execute_install(self, package: str) -> Dict[str, Any]:
        if sys.platform == "win32":
            return self._execute_winget_install(package)
        pkg = validate_brew_package(package)
        brew_bin = shutil.which("brew")
        if not brew_bin:
            raise BadRequest("brew_unavailable", "本机未安装 Homebrew，无法执行安装")
        proc = subprocess.run(
            [brew_bin, "install", pkg],
            shell=False,
            capture_output=True,
            text=True,
            timeout=300,
        )
        ok = proc.returncode == 0
        output = redact_text((proc.stdout or "")[-2000:] + "\n" + (proc.stderr or "")[-1000:]).strip()
        if self.audit is not None:
            self.audit.append(
                "ops.install.execute",
                package=pkg,
                ok=ok,
                exit_code=proc.returncode,
            )
        return {
            "package": pkg,
            "ok": ok,
            "exit_code": proc.returncode,
            "output": output,
        }

    def _execute_winget_install(self, package: str) -> Dict[str, Any]:
        pkg = validate_winget_package(package)
        winget_bin = shutil.which("winget")
        if not winget_bin:
            raise BadRequest("winget_unavailable", "本机未安装 winget，无法执行安装")
        proc = subprocess.run(
            [
                winget_bin,
                "install",
                "--id",
                pkg,
                "--exact",
                "--silent",
                "--accept-source-agreements",
                "--accept-package-agreements",
            ],
            shell=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=300,
        )
        ok = proc.returncode == 0
        output = redact_text((proc.stdout or "")[-2000:] + "\n" + (proc.stderr or "")[-1000:]).strip()
        if self.audit is not None:
            self.audit.append(
                "ops.install.execute",
                package=pkg,
                package_manager="winget",
                ok=ok,
                exit_code=proc.returncode,
            )
        return {
            "package": pkg,
            "package_manager": "winget",
            "ok": ok,
            "exit_code": proc.returncode,
            "output": output,
        }

    def shutdown(self) -> None:
        with self._lock:
            for job in self._downloads.values():
                if job.task is not None and not job.task.done():
                    job.task.cancel()
