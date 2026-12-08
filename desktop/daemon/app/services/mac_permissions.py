"""macOS TCC / system permission probe, pane launcher, and restart-resume state."""
from __future__ import annotations

import ctypes
import ctypes.util
import hashlib
import os
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from ..config import ConfigStore
from ..errors import BadRequest

ALLOWED_PANE_URIS: Dict[str, str] = {
    "full_disk": "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
    "accessibility": "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    "automation": "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation",
    "local_network": "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork",
    "microphone": "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
}

_URI_TO_ID: Dict[str, str] = {uri: pid for pid, uri in ALLOWED_PANE_URIS.items()}


def _check_accessibility_trusted() -> Optional[bool]:
    """Call macOS ApplicationServices.AXIsProcessTrusted() via ctypes."""
    if sys.platform != "darwin":
        return None
    try:
        lib_path = ctypes.util.find_library("ApplicationServices")
        if not lib_path:
            lib_path = "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices"
        lib = ctypes.cdll.LoadLibrary(lib_path)
        fn = lib.AXIsProcessTrusted
        fn.restype = ctypes.c_bool
        return bool(fn())
    except Exception:
        return None


def _check_dirs_readable(dirs: List[Path]) -> str:
    """Return 'granted' if existing candidate dirs are readable, 'missing' on PermissionError."""
    checked = 0
    for d in dirs:
        try:
            if not d.exists() or not d.is_dir():
                continue
            checked += 1
            os.listdir(d)
        except PermissionError:
            return "missing"
        except OSError:
            continue
    return "granted" if checked > 0 else "manual"


def _check_local_network_ready(listen_host: str) -> str:
    if listen_host in ("0.0.0.0", "::"):
        return "granted"
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect(("192.0.2.1", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return "granted"
        finally:
            sock.close()
    except OSError:
        pass
    return "manual"


class MacPermissionsService:
    """Detects macOS permissions and persists onboarding/upgrade resume state."""

    def __init__(
        self,
        store: ConfigStore,
        *,
        platform_override: Optional[str] = None,
        build_id_override: Optional[str] = None,
        open_runner: Optional[Callable[[List[str]], Any]] = None,
        accessibility_probe: Optional[Callable[[], Optional[bool]]] = None,
        disk_probe: Optional[Callable[[], str]] = None,
    ) -> None:
        self.store = store
        self._platform_override = platform_override
        self._build_id_override = build_id_override
        self._open_runner = open_runner
        self._accessibility_probe = accessibility_probe or _check_accessibility_trusted
        self._disk_probe = disk_probe

    @property
    def is_macos(self) -> bool:
        plat = self._platform_override or sys.platform
        return plat == "darwin"

    def current_build_id(self) -> str:
        if self._build_id_override:
            return str(self._build_id_override)
        from .. import __version__

        anchor = Path(__file__).resolve()
        try:
            mtime = int(anchor.stat().st_mtime)
        except OSError:
            mtime = 0
        raw = f"{__version__}:{anchor}:{mtime}"
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]
        return f"{__version__}-{digest}"

    def _probe_items(self) -> List[Dict[str, Any]]:
        if not self.is_macos:
            return []

        if self._disk_probe is not None:
            full_disk_status = self._disk_probe()
        else:
            candidates = [
                Path(os.path.expanduser(p))
                for p in ("~/Documents", "~/Downloads", "~/Movies", "~/Desktop")
            ]
            for extra in self.store.config.allowed_media_roots:
                candidates.append(Path(os.path.expanduser(str(extra))))
            full_disk_status = _check_dirs_readable(candidates)

        ax_trusted = self._accessibility_probe()
        ax_status = (
            "granted"
            if ax_trusted is True
            else "missing"
            if ax_trusted is False
            else "manual"
        )

        local_net_status = _check_local_network_ready(self.store.config.listen_host)

        return [
            {
                "id": "full_disk",
                "title": "完全磁盘访问权限",
                "description": "用于手机端免下载检索并播放电脑授权目录及外接硬盘文件。",
                "optional": False,
                "status": full_disk_status,
                "pane_uri": ALLOWED_PANE_URIS["full_disk"],
            },
            {
                "id": "accessibility",
                "title": "辅助功能",
                "description": "用于响应全局快捷键（⌥ + Space）快速呼出桌面中枢。",
                "optional": False,
                "status": ax_status,
                "pane_uri": ALLOWED_PANE_URIS["accessibility"],
            },
            {
                "id": "automation",
                "title": "自动化",
                "description": "用于安全将清理文件移入废纸篓或联动本地系统应用。",
                "optional": False,
                "status": "manual",
                "pane_uri": ALLOWED_PANE_URIS["automation"],
            },
            {
                "id": "local_network",
                "title": "本地网络",
                "description": "用于手机在同一 Wi-Fi 下自动发现并连接桌面守护进程。",
                "optional": False,
                "status": local_net_status,
                "pane_uri": ALLOWED_PANE_URIS["local_network"],
            },
            {
                "id": "microphone",
                "title": "麦克风（选填）",
                "description": "用于桌面端语音输入；不使用语音输入时可跳过。",
                "optional": True,
                "status": "manual",
                "pane_uri": ALLOWED_PANE_URIS["microphone"],
            },
        ]

    def status(self) -> Dict[str, Any]:
        build_id = self.current_build_id()
        guide = self.store.config.permissions_guide or {}
        in_progress = bool(guide.get("in_progress", False))
        completed_build_id = guide.get("completed_build_id")

        if not self.is_macos:
            return {
                "is_macos": False,
                "build_id": build_id,
                "should_show_guide": False,
                "resumed_after_restart": False,
                "items": [],
            }

        items = self._probe_items()
        has_missing = any(item["status"] == "missing" for item in items)
        build_changed = completed_build_id != build_id
        should_show_guide = in_progress or (build_changed and has_missing)

        return {
            "is_macos": True,
            "build_id": build_id,
            "should_show_guide": should_show_guide,
            "resumed_after_restart": in_progress,
            "items": items,
        }

    def open_pane(
        self,
        *,
        permission_id: Optional[str] = None,
        uri: Optional[str] = None,
    ) -> Dict[str, Any]:
        target_uri: Optional[str] = None
        if permission_id is not None and str(permission_id).strip():
            pid = str(permission_id).strip()
            target_uri = ALLOWED_PANE_URIS.get(pid)
        elif uri is not None and str(uri).strip():
            clean_uri = str(uri).strip()
            if clean_uri in _URI_TO_ID:
                target_uri = clean_uri

        if not target_uri:
            raise BadRequest("invalid_uri", "不支持或非白名单系统设置 URI")

        guide = dict(self.store.config.permissions_guide or {})
        guide["in_progress"] = True
        self.store.update({"permissions_guide": guide})

        if self.is_macos:
            cmd = ["open", target_uri]
            if self._open_runner is not None:
                self._open_runner(cmd)
            else:
                subprocess.Popen(
                    cmd,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    shell=False,
                )

        return {
            "opened": self.is_macos,
            "uri": target_uri,
            "in_progress": True,
        }

    def complete(self) -> Dict[str, Any]:
        build_id = self.current_build_id()
        self.store.update(
            {
                "permissions_guide": {
                    "in_progress": False,
                    "completed_build_id": build_id,
                }
            }
        )
        return self.status()
