"""Cascading ``AGENTS.md`` loader compatible with Codex & Claude Code ecosystems.

Lookup priority (later files appear after earlier files so the most specific
workspace/cwd rules apply last and take precedence in the system prompt):
  1. ``~/.jarvis/AGENTS.override.md``
  2. ``~/.jarvis/AGENTS.md``
  3. ``~/.codex/AGENTS.override.md``
  4. ``~/.codex/AGENTS.md``
  5. ``<workspace>/AGENTS.override.md``
  6. ``<workspace>/AGENTS.md``
  7. ``<cwd>/AGENTS.md``
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

DEFAULT_MAX_CHARS = 12_000


def _candidate_paths(
    *,
    home: Path,
    workspace: Optional[Path] = None,
    cwd: Optional[Path] = None,
) -> List[Path]:
    candidates: List[Path] = [
        home / ".jarvis" / "AGENTS.override.md",
        home / ".jarvis" / "AGENTS.md",
        home / ".codex" / "AGENTS.override.md",
        home / ".codex" / "AGENTS.md",
    ]
    if workspace is not None:
        ws = Path(workspace)
        candidates.append(ws / "AGENTS.override.md")
        candidates.append(ws / "AGENTS.md")
    if cwd is not None:
        c = Path(cwd)
        candidates.append(c / "AGENTS.override.md")
        candidates.append(c / "AGENTS.md")
    return candidates


def load_cascading_agents_md(
    workspace: Optional[Path] = None,
    cwd: Optional[Path] = None,
    home: Optional[Path] = None,
    max_chars: int = DEFAULT_MAX_CHARS,
) -> Dict[str, Any]:
    """Read and merge cascading ``AGENTS.md`` files without failing on missing files."""
    resolved_home = Path(home) if home is not None else Path.home()
    seen: set = set()
    sources: List[Dict[str, Any]] = []
    sections: List[str] = []
    total_chars = 0
    truncated = False

    for path in _candidate_paths(home=resolved_home, workspace=workspace, cwd=cwd):
        try:
            if not path.is_file():
                continue
            canonical = path.resolve()
        except OSError:
            continue
        if canonical in seen:
            continue
        seen.add(canonical)
        try:
            text = canonical.read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            continue
        if not text:
            continue
        sources.append(
            {
                "path": str(canonical),
                "name": canonical.name,
                "chars": len(text),
            }
        )
        block = f"<!-- source: {canonical} -->\n{text}"
        if total_chars + len(block) > max_chars:
            remaining = max(0, max_chars - total_chars)
            if remaining > 0:
                sections.append(block[:remaining] + "\n…[AGENTS.md 已截断]")
                total_chars += remaining
            truncated = True
            break
        sections.append(block)
        total_chars += len(block)

    return {
        "sources": sources,
        "combined": "\n\n".join(sections),
        "truncated": truncated,
        "total_chars": total_chars,
        "max_chars": max_chars,
    }
