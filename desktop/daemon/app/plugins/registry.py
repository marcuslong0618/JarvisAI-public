"""Local plugin registry and built-in curated marketplace catalog.

Storage layout under ``~/.jarvis-desktop/plugins/``:
- ``registry.json``: installed plugin manifests and enabled states
- ``<plugin_id>/``: plugin payload directory (e.g. ``jarvis-plugin.json``, ``SKILL.md``)

Uninstall ONLY removes ``<plugins_root>/<validated_plugin_id>`` after strict
``safe_resolve_within`` verification — never deletes arbitrary user paths.
"""
from __future__ import annotations

import json
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import atomic_write_private
from ..errors import BadRequest, NotFound
from .codex_import import scan_codex_config
from .env_guard import mask_plugin_secrets, safe_resolve_within, validate_plugin_id
from .manifest import validate_plugin_manifest
from .mcp_client import test_mcp_plugin

CATALOG_PATH = Path(__file__).resolve().parent / "catalog.json"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class PluginRegistry:
    """Thread-safe local plugin registry backed by ``~/.jarvis-desktop/plugins``."""

    def __init__(self, store_home: Path, *, catalog_path: Optional[Path] = None) -> None:
        self.store_home = Path(store_home)
        self.plugins_root = self.store_home / "plugins"
        self.registry_path = self.plugins_root / "registry.json"
        self.catalog_path = Path(catalog_path) if catalog_path else CATALOG_PATH
        self._lock = threading.RLock()
        self._installed: Dict[str, Dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        with self._lock:
            if not self.registry_path.is_file():
                self._installed = {}
                return
            try:
                raw = json.loads(self.registry_path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._installed = {}
                return
            items = raw.get("plugins") if isinstance(raw, dict) else None
            if isinstance(items, dict):
                self._installed = {str(k): v for k, v in items.items() if isinstance(v, dict)}
            elif isinstance(items, list):
                self._installed = {
                    str(item["id"]): item
                    for item in items
                    if isinstance(item, dict) and item.get("id")
                }

    def _persist(self) -> None:
        self.plugins_root.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": 1,
            "updated_at": _now(),
            "plugins": list(self._installed.values()),
        }
        atomic_write_private(
            self.registry_path,
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        )

    def _load_catalog(self) -> List[Dict[str, Any]]:
        if not self.catalog_path.is_file():
            return []
        try:
            data = json.loads(self.catalog_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        return [item for item in data if isinstance(item, dict)] if isinstance(data, list) else []

    def list_marketplace(self) -> List[Dict[str, Any]]:
        with self._lock:
            installed_ids = set(self._installed.keys())
        out: List[Dict[str, Any]] = []
        for entry in self._load_catalog():
            row = {k: v for k, v in entry.items() if k != "skill_content"}
            row["installed"] = str(entry.get("id") or "") in installed_ids
            out.append(row)
        return out

    def list_installed(self, *, masked: bool = False) -> List[Dict[str, Any]]:
        with self._lock:
            items = sorted(
                [json.loads(json.dumps(item)) for item in self._installed.values()],
                key=lambda x: str(x.get("id") or ""),
            )
        if masked:
            return [mask_plugin_secrets(item) for item in items]
        return items

    def get_plugin(self, plugin_id: str, *, masked: bool = False) -> Dict[str, Any]:
        pid = validate_plugin_id(plugin_id)
        with self._lock:
            item = self._installed.get(pid)
            if item is None:
                raise NotFound("plugin_not_found", f"未找到已安装插件: {pid}")
            copied = json.loads(json.dumps(item))
        return mask_plugin_secrets(copied) if masked else copied

    def install(
        self,
        manifest: Dict[str, Any],
        *,
        skill_content: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Install or update a validated plugin under ``~/.jarvis-desktop/plugins/<id>``."""
        if not isinstance(manifest, dict):
            raise BadRequest("invalid_manifest", "插件清单必须是对象")

        # Allow marketplace install by id alone.
        raw_manifest = dict(manifest)
        if not raw_manifest.get("kind") and raw_manifest.get("id"):
            for entry in self._load_catalog():
                if entry.get("id") == raw_manifest["id"]:
                    merged = dict(entry)
                    merged.update(raw_manifest)
                    raw_manifest = merged
                    if skill_content is None and entry.get("skill_content"):
                        skill_content = str(entry["skill_content"])
                    break
        elif skill_content is None and raw_manifest.get("skill_content"):
            skill_content = str(raw_manifest["skill_content"])

        normalized = validate_plugin_manifest(raw_manifest)
        pid = normalized["id"]
        now = _now()
        normalized["installed_at"] = now
        normalized["updated_at"] = now

        self.plugins_root.mkdir(parents=True, exist_ok=True)
        plugin_dir = safe_resolve_within(
            self.plugins_root,
            self.plugins_root / pid,
            allow_missing=True,
            reject_symlinks=True,
        )
        plugin_dir.mkdir(parents=True, exist_ok=True)

        manifest_path = safe_resolve_within(
            plugin_dir,
            plugin_dir / "jarvis-plugin.json",
            allow_missing=True,
            reject_symlinks=True,
        )
        atomic_write_private(
            manifest_path,
            json.dumps(normalized, indent=2, ensure_ascii=False) + "\n",
        )

        if normalized["kind"] == "skill":
            entry_rel = str(normalized["config"].get("entry") or "SKILL.md")
            skill_path = safe_resolve_within(
                plugin_dir,
                plugin_dir / entry_rel,
                allow_missing=True,
                reject_symlinks=True,
            )
            skill_path.parent.mkdir(parents=True, exist_ok=True)
            content = skill_content or (
                f"---\nname: {pid}\ndescription: {normalized['description'] or normalized['name']}\n"
                f"permission: {normalized['permission']}\n---\n\n# {normalized['name']}\n\n{normalized['description']}\n"
            )
            atomic_write_private(skill_path, content)

        with self._lock:
            self._installed[pid] = normalized
            self._persist()
        return json.loads(json.dumps(normalized))

    def toggle(self, plugin_id: str, enabled: Optional[bool] = None) -> Dict[str, Any]:
        pid = validate_plugin_id(plugin_id)
        with self._lock:
            item = self._installed.get(pid)
            if item is None:
                raise NotFound("plugin_not_found", f"未找到已安装插件: {pid}")
            new_state = (not bool(item.get("enabled", True))) if enabled is None else bool(enabled)
            item["enabled"] = new_state
            item["updated_at"] = _now()
            self._persist()
            return json.loads(json.dumps(item))

    async def test_plugin(
        self,
        plugin_id: str,
        *,
        timeout: float = 10.0,
        http_transport: Any = None,
    ) -> Dict[str, Any]:
        plugin = self.get_plugin(plugin_id)
        result = await test_mcp_plugin(plugin, timeout=timeout, http_transport=http_transport)
        with self._lock:
            stored = self._installed.get(plugin["id"])
            if stored is not None:
                stored["last_test"] = {
                    "ok": bool(result.get("ok")),
                    "latency_ms": int(result.get("latency_ms") or 0),
                    "tool_count": len(result.get("tools") or []),
                    "error": result.get("error"),
                    "tested_at": _now(),
                }
                self._persist()
        return result

    def uninstall(self, plugin_id: str) -> Dict[str, Any]:
        """Remove a plugin strictly within ``~/.jarvis-desktop/plugins/<plugin_id>``."""
        pid = validate_plugin_id(plugin_id)
        with self._lock:
            existed = pid in self._installed
            self._installed.pop(pid, None)
            if existed:
                self._persist()

        if self.plugins_root.is_dir():
            target = safe_resolve_within(
                self.plugins_root,
                self.plugins_root / pid,
                allow_missing=True,
                reject_symlinks=True,
            )
            if target.exists() and target.parent == self.plugins_root.resolve():
                shutil.rmtree(target)

        if not existed:
            raise NotFound("plugin_not_found", f"未找到已安装插件: {pid}")
        return {"deleted": True, "id": pid}

    def import_codex(
        self,
        *,
        config_path: Optional[str] = None,
        selected_ids: Optional[List[str]] = None,
        dry_run: bool = False,
        home: Optional[Path] = None,
    ) -> Dict[str, Any]:
        """Preview or import ``[mcp_servers.*]`` from ``~/.codex/config.toml`` (read-only).

        HTTP header secrets are masked in all returned views, and imported entries
        always start with ``enabled = False`` (M11).
        """
        scan_masked = scan_codex_config(Path(config_path) if config_path else None, home=home, mask_headers=True)
        if dry_run or selected_ids is None:
            return {
                **scan_masked,
                "dry_run": True,
                "imported": [],
            }

        scan_raw = scan_codex_config(Path(config_path) if config_path else None, home=home, mask_headers=False)
        candidates = scan_raw.get("candidates") or []
        wanted = {str(x).strip() for x in selected_ids if str(x).strip()}
        imported: List[Dict[str, Any]] = []
        errors: List[Dict[str, str]] = []
        for cand in candidates:
            cid = str(cand.get("id") or "")
            if cid not in wanted and str(cand.get("original_name") or "") not in wanted:
                continue
            try:
                manifest = {k: v for k, v in cand.items() if k not in ("original_name", "warnings")}
                manifest["enabled"] = False
                installed = self.install(manifest)
                imported.append(mask_plugin_secrets(installed))
            except Exception as exc:
                errors.append({"id": cid, "error": str(exc)})

        return {
            **scan_masked,
            "dry_run": False,
            "imported": imported,
            "errors": errors,
        }
