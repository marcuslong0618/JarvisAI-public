"""Sidecar binary locator for the official Apache-2.0 ``openai/codex`` executable.

Search order:
  1. Explicit ``JARVIS_CODEX_BIN`` env override (used by packaging and tests).
  2. Tauri bundled sidecar next to the daemon executable.
  3. ``~/.jarvis-desktop/bin/codex`` (or ``codex.exe`` on Windows), fetched via
     ``node desktop/scripts/fetch-codex-bin.mjs``.
  4. ``codex`` on system ``PATH``.

Never fabricates availability or ``sandboxed: true`` when no binary is found.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

INSTALL_HINT = "node desktop/scripts/fetch-codex-bin.mjs"


def _exe_names() -> List[str]:
    if sys.platform == "win32":
        return ["codex.exe", "codex"]
    return ["codex"]


def _is_runnable_file(path: Path) -> bool:
    try:
        return path.is_file() and (sys.platform == "win32" or os.access(str(path), os.X_OK))
    except OSError:
        return False


def _probe_version(binary_path: Path) -> Optional[str]:
    try:
        proc = subprocess.run(
            [str(binary_path), "--version"],
            shell=False,
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode == 0:
            line = (proc.stdout or proc.stderr or "").strip().splitlines()
            return line[0][:120] if line else None
    except Exception:
        return None
    return None


def _sidecar_candidates() -> List[Path]:
    exe_dir = Path(sys.executable).resolve().parent
    names = _exe_names()
    dirs = [exe_dir, exe_dir / "binaries", exe_dir.parent / "MacOS"]
    out: List[Path] = []
    for d in dirs:
        for name in names:
            out.append(d / name)
        # Tauri externalBin target-triple suffixes
        try:
            if d.is_dir():
                for item in sorted(d.glob("codex-*")):
                    if item.is_file():
                        out.append(item)
        except OSError:
            pass
    return out


def locate_codex_binary(
    store_home: Optional[Path] = None,
    *,
    probe_version: bool = False,
) -> Dict[str, Any]:
    """Locate the ``codex`` binary and report honest availability status."""
    candidates: List[tuple] = []

    override = (os.environ.get("JARVIS_CODEX_BIN") or "").strip()
    if override:
        candidates.append(("env", Path(override).expanduser()))

    for sidecar in _sidecar_candidates():
        candidates.append(("tauri-sidecar", sidecar))

    if store_home is not None:
        bin_dir = Path(store_home) / "bin"
        for name in _exe_names():
            candidates.append(("jarvis-bin", bin_dir / name))

    which_path = shutil.which("codex")
    if which_path:
        candidates.append(("path", Path(which_path)))

    for source, path in candidates:
        if _is_runnable_file(path):
            resolved = str(path.resolve())
            result: Dict[str, Any] = {
                "available": True,
                "path": resolved,
                "source": source,
                "sandboxed": True,
                "install_hint": None,
            }
            if probe_version:
                result["version"] = _probe_version(Path(resolved))
            return result

    return {
        "available": False,
        "path": None,
        "source": None,
        "sandboxed": False,
        "version": None,
        "install_hint": INSTALL_HINT,
        "message": f"未检测到 OpenAI Codex 开源核心二进制。请运行 `{INSTALL_HINT}` 一键拉取预编译版本（约 30MB，免本地编译）。",
    }
