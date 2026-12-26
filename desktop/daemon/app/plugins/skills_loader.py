"""Progressive-disclosure ``SKILL.md`` loader compatible with Codex & Agent Skills.

At session start, only lightweight metadata (name, description, source) is injected
within an explicit 8KB budget (``SKILLS_CATALOG_BUDGET_BYTES = 8192``). Full skill
bodies and companion ``scripts/`` / ``references/`` paths are loaded strictly on demand
via ``$skill-name`` triggers or explicit requests.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .env_guard import is_within_dir, safe_resolve_within
from .manifest import parse_skill_frontmatter

SKILLS_CATALOG_BUDGET_BYTES = 8192
MAX_SKILL_BODY_CHARS = 24_000
_SKILL_TRIGGER_RE = re.compile(r"(?:^|[\s,(])\$([a-zA-Z0-9][a-zA-Z0-9-_]{1,63})\b")


def extract_skill_triggers(message: str) -> List[str]:
    """Extract unique ``$skill-name`` triggers from a user message."""
    seen: set = set()
    out: List[str] = []
    for match in _SKILL_TRIGGER_RE.finditer(str(message or "")):
        name = match.group(1).strip().lower()
        if name not in seen:
            seen.add(name)
            out.append(name)
    return out


def is_skills_command(message: str) -> bool:
    """Return True when the user invokes ``/skills``."""
    stripped = str(message or "").strip()
    return stripped == "/skills" or stripped.startswith("/skills ")


class SkillsLoader:
    """Scans builtin, user, workspace, and installed-plugin skill directories."""

    def __init__(
        self,
        plugins_root: Path,
        *,
        home: Optional[Path] = None,
        builtin_dir: Optional[Path] = None,
        registry: Any = None,
    ) -> None:
        self.plugins_root = Path(plugins_root)
        self.home = Path(home) if home is not None else Path.home()
        self.builtin_dir = (
            Path(builtin_dir)
            if builtin_dir is not None
            else Path(__file__).resolve().parent / "builtin_skills"
        )
        self.registry = registry

    def _enabled_plugin_dirs(self) -> List[Tuple[str, Path]]:
        if not self.plugins_root.is_dir():
            return []
        enabled_ids: Optional[set] = None
        if self.registry is not None:
            try:
                enabled_ids = {
                    p["id"]
                    for p in self.registry.list_installed()
                    if p.get("enabled", True) and p.get("kind") == "skill"
                }
            except Exception:
                enabled_ids = None
        out: List[Tuple[str, Path]] = []
        try:
            for entry in sorted(self.plugins_root.iterdir()):
                if not entry.is_dir() or entry.is_symlink():
                    continue
                if enabled_ids is not None and entry.name not in enabled_ids:
                    continue
                if not is_within_dir(self.plugins_root, entry):
                    continue
                out.append((f"plugin:{entry.name}", entry))
        except OSError:
            return []
        return out

    def _scan_roots(self, workspace: Optional[Path] = None) -> List[Tuple[str, Path]]:
        roots: List[Tuple[str, Path]] = []
        if self.builtin_dir.is_dir():
            roots.append(("builtin", self.builtin_dir))
        user_agents = self.home / ".agents" / "skills"
        if user_agents.is_dir():
            roots.append(("user", user_agents))
        if workspace is not None:
            ws_agents = Path(workspace) / ".agents" / "skills"
            if ws_agents.is_dir():
                roots.append(("workspace", ws_agents))
        roots.extend(self._enabled_plugin_dirs())
        return roots

    def _iter_skill_files(self, source: str, root: Path) -> List[Tuple[str, Path, Path]]:
        found: List[Tuple[str, Path, Path]] = []
        root_resolved = root.resolve()
        # Direct SKILL.md inside plugin directory
        direct = root / "SKILL.md"
        if direct.is_file() and not direct.is_symlink() and is_within_dir(root_resolved, direct):
            found.append((source, root_resolved, direct.resolve()))
        # Subdirectory skills: <root>/<name>/SKILL.md or <root>/skills/<name>/SKILL.md
        for container in (root, root / "skills"):
            if not container.is_dir() or container.is_symlink():
                continue
            try:
                for child in sorted(container.iterdir()):
                    if not child.is_dir() or child.is_symlink():
                        continue
                    candidate = child / "SKILL.md"
                    if candidate.is_file() and not candidate.is_symlink() and is_within_dir(root_resolved, candidate):
                        found.append((source, root_resolved, candidate.resolve()))
            except OSError:
                continue
        return found

    def discover(self, workspace: Optional[Path] = None) -> List[Dict[str, Any]]:
        """Discover all available skills as lightweight metadata dictionaries."""
        by_name: Dict[str, Dict[str, Any]] = {}
        seen_paths: set = set()
        for source, root in self._scan_roots(workspace=workspace):
            for src_label, root_resolved, skill_file in self._iter_skill_files(source, root):
                if skill_file in seen_paths:
                    continue
                seen_paths.add(skill_file)
                try:
                    raw = skill_file.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    continue
                meta, _body = parse_skill_frontmatter(raw)
                fallback_name = skill_file.parent.name
                raw_name = str(meta.get("name") or fallback_name).strip()
                key = raw_name.lower()
                if not key:
                    continue
                desc = str(meta.get("description") or "").strip()[:240]
                perm = str(meta.get("permission") or "L0").strip().upper()
                if perm not in ("L0", "L1", "L2", "L3"):
                    perm = "L0"
                # Later roots (workspace / plugin) override earlier roots with the same name.
                by_name[key] = {
                    "name": raw_name,
                    "slug": key,
                    "description": desc,
                    "permission": perm,
                    "source": src_label,
                    "path": str(skill_file),
                    "root": str(root_resolved),
                    "dir": str(skill_file.parent),
                    "bytes": len(raw.encode("utf-8")),
                }
        return sorted(by_name.values(), key=lambda s: s["slug"])

    def build_metadata_prompt(
        self,
        workspace: Optional[Path] = None,
        budget_bytes: int = SKILLS_CATALOG_BUDGET_BYTES,
    ) -> Dict[str, Any]:
        """Serialize skill metadata strictly within ``budget_bytes`` (default 8KB)."""
        skills = self.discover(workspace=workspace)
        header = "可用 Agent Skills（使用 $<name> 按需加载正文）：\n"
        lines: List[str] = []
        used = len(header.encode("utf-8"))
        included = 0
        truncated = False

        for sk in skills:
            desc = (sk.get("description") or "无简介").replace("\n", " ")[:140]
            line = f"- ${sk['slug']} ({sk['source']}, {sk['permission']}): {desc}\n"
            line_bytes = len(line.encode("utf-8"))
            if used + line_bytes > budget_bytes:
                truncated = True
                break
            lines.append(line)
            used += line_bytes
            included += 1

        prompt = (header + "".join(lines)).strip() if lines else ""
        used_bytes = len(prompt.encode("utf-8")) if prompt else 0
        return {
            "prompt": prompt,
            "total_skills": len(skills),
            "included_skills": included,
            "used_bytes": used_bytes,
            "budget_bytes": budget_bytes,
            "truncated": truncated,
            "skills": [
                {
                    "name": s["name"],
                    "slug": s["slug"],
                    "description": s["description"],
                    "permission": s["permission"],
                    "source": s["source"],
                }
                for s in skills
            ],
        }

    def load_skill_body(
        self,
        name: str,
        workspace: Optional[Path] = None,
    ) -> Optional[Dict[str, Any]]:
        """Read full ``SKILL.md`` body and list safe companion scripts/references."""
        target = str(name or "").strip().lstrip("$").lower()
        if not target:
            return None
        match: Optional[Dict[str, Any]] = None
        for sk in self.discover(workspace=workspace):
            if sk["slug"] == target or sk["name"].lower() == target:
                match = sk
                break
        if match is None:
            return None

        root_dir = Path(match["root"])
        skill_path = safe_resolve_within(root_dir, Path(match["path"]), allow_missing=False, reject_symlinks=True)
        raw = skill_path.read_text(encoding="utf-8", errors="replace")
        meta, body = parse_skill_frontmatter(raw)
        if len(body) > MAX_SKILL_BODY_CHARS:
            body = body[:MAX_SKILL_BODY_CHARS] + "\n…[SKILL.md 正文已截断]"

        skill_dir = skill_path.parent
        scripts = self._list_companions(root_dir, skill_dir / "scripts")
        references = self._list_companions(root_dir, skill_dir / "references")
        return {
            "name": match["name"],
            "slug": match["slug"],
            "description": match["description"],
            "permission": match["permission"],
            "source": match["source"],
            "meta": meta,
            "body": body,
            "scripts": scripts,
            "references": references,
        }

    @staticmethod
    def _list_companions(root_dir: Path, subdir: Path) -> List[str]:
        if not subdir.is_dir() or subdir.is_symlink():
            return []
        if not is_within_dir(root_dir, subdir):
            return []
        items: List[str] = []
        try:
            for p in sorted(subdir.rglob("*")):
                if p.is_file() and not p.is_symlink() and is_within_dir(root_dir, p):
                    items.append(str(p.relative_to(subdir)))
                if len(items) >= 32:
                    break
        except OSError:
            return items
        return items
