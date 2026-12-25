"""Mac file search, path whitelist guard, short-lived stream tokens, and optional HLS."""
from __future__ import annotations

import hashlib
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import quote

from ..audit import AuditLog
from ..config import ConfigStore
from ..errors import ApiError, BadRequest, Forbidden, Gone, NotFound
from .fast_search_index import (
    FastSearchEngineV2,
    copy_file_to_clipboard,
    default_scan_roots,
    detect_source_tag,
    locate_file,
    open_file,
)

VIDEO_EXTS = frozenset({".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"})
AUDIO_EXTS = frozenset({".mp3", ".m4a", ".wav", ".flac"})
IMAGE_EXTS = frozenset({".jpg", ".jpeg", ".png", ".webp", ".heic"})
DOC_EXTS = frozenset(
    {
        ".pdf",
        ".md",
        ".markdown",
        ".txt",
        ".json",
        ".csv",
        ".tsv",
        ".py",
        ".ts",
        ".tsx",
        ".js",
        ".docx",
        ".doc",
        ".xlsx",
        ".xls",
        ".pptx",
        ".ppt",
    }
)

DIRECT_PLAY_EXTS = frozenset({".mp4", ".mov", ".m4v", ".mp3", ".m4a"})
TRANSCODE_EXTS = frozenset({".mkv", ".avi", ".webm"})
TEXT_PREVIEW_EXTS = frozenset({".md", ".txt", ".json", ".csv", ".py", ".ts", ".tsx", ".js"})

STREAM_TOKEN_TTL_SECONDS = 4 * 60 * 60
HLS_IDLE_TIMEOUT_SECONDS = 120
MAX_WALK_ENTRIES = 5000
SKIP_DIRS = frozenset(
    {
        ".git",
        "node_modules",
        ".venv",
        "__pycache__",
        ".Trash",
        "$RECYCLE.BIN",
        "System Volume Information",
        "AppData",
        "ProgramData",
        "Windows",
    }
)
_SKIP_DIRS_LOWER = frozenset(d.lower() for d in SKIP_DIRS)

_FORBIDDEN_SYSTEM_PREFIXES = (
    "/System",
    "/etc",
    "/usr",
    "/var",
    "/bin",
    "/sbin",
    "/private/etc",
    "/private/var",
    "/private/System",
    "/Library/Keychains",
)
_SENSITIVE_DIR_NAMES = frozenset(
    {".ssh", ".aws", ".gnupg", ".kube", ".jarvis-desktop", ".cc-switch"}
)
_SENSITIVE_DIR_NAMES_LOWER = frozenset(s.lower() for s in _SENSITIVE_DIR_NAMES)
_WINDOWS_SENSITIVE_DIR_NAMES_LOWER = frozenset(
    {"$recycle.bin", "system volume information"}
)
_WINDOWS_SENSITIVE_SUBPATHS = (
    "/appdata/roaming/microsoft/protect",
    "/appdata/local/microsoft/credentials",
)
_SENSITIVE_FILE_NAMES_LOWER = frozenset({".env", "ntuser.dat"})

_ROOT_LABELS = {
    "Movies": "影片",
    "Videos": "视频",
    "Documents": "文稿",
    "Downloads": "下载",
    "Desktop": "桌面",
    "Pictures": "图片",
    "Music": "音乐",
}

_MIME_OVERRIDES = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".pdf": "application/pdf",
    ".md": "text/markdown; charset=utf-8",
    ".markdown": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".tsv": "text/tab-separated-values; charset=utf-8",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ppt": "application/vnd.ms-powerpoint",
    ".py": "text/plain; charset=utf-8",
    ".ts": "text/plain; charset=utf-8",
    ".tsx": "text/plain; charset=utf-8",
    ".js": "text/plain; charset=utf-8",
}


def _now_iso(ts: Optional[float] = None) -> str:
    dt = datetime.fromtimestamp(ts if ts is not None else time.time(), tz=timezone.utc)
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z")


def is_sensitive_path(path: Path) -> bool:
    """Return True if *path* points into a sensitive system or credential directory."""
    try:
        resolved = path.expanduser().resolve(strict=False)
    except OSError:
        return True
    resolved_str = str(resolved)
    if resolved_str == "/private":
        return True

    # Allow OS temporary directories (e.g. /tmp -> /private/tmp, macOS /private/var/folders)
    # while still requiring explicit allowed_roots membership later.
    temp_root = Path(tempfile.gettempdir()).resolve(strict=False)
    in_temp_dir = (
        resolved == temp_root
        or resolved.is_relative_to(temp_root)
        or resolved_str == "/private/tmp"
        or resolved_str.startswith("/private/tmp/")
    )

    if not in_temp_dir:
        for prefix in _FORBIDDEN_SYSTEM_PREFIXES:
            if resolved_str == prefix or resolved_str.startswith(prefix + "/"):
                return True

    norm_lower = resolved_str.replace("\\", "/").lower()
    if not in_temp_dir:
        win_root = os.environ.get("SystemRoot", "C:\\Windows").replace("\\", "/").lower().rstrip("/")
        if norm_lower == win_root or norm_lower.startswith(win_root + "/"):
            return True
        if norm_lower == "c:/windows" or norm_lower.startswith("c:/windows/"):
            return True

    for sub in _WINDOWS_SENSITIVE_SUBPATHS:
        if norm_lower.endswith(sub) or (sub + "/") in norm_lower:
            return True

    name_lower = resolved.name.lower()
    if name_lower in _SENSITIVE_FILE_NAMES_LOWER or name_lower.startswith("ntuser.dat."):
        return True

    for part in resolved.parts:
        part_lower = part.lower()
        if part_lower in _SENSITIVE_DIR_NAMES_LOWER or part_lower in _WINDOWS_SENSITIVE_DIR_NAMES_LOWER:
            return True

    home = Path(os.path.expanduser("~")).resolve(strict=False)
    for name in _SENSITIVE_DIR_NAMES:
        sens = home / name
        if resolved == sens or resolved.is_relative_to(sens):
            return True
    return False


def resolve_authorized_file(
    raw_path: str | Path,
    allowed_roots: Sequence[str | Path],
) -> Path:
    """Resolve *raw_path*, reject traversal / symlink escape / sensitive dirs."""
    raw_str = str(raw_path or "").strip()
    if not raw_str or "\x00" in raw_str:
        raise Forbidden("path_forbidden", "路径为空或包含非法字符")
    candidate = Path(os.path.expanduser(raw_str))
    if ".." in candidate.parts:
        raise Forbidden("path_forbidden", "禁止路径穿越访问")
    try:
        resolved = candidate.resolve(strict=False)
    except OSError as exc:
        raise Forbidden("path_forbidden", f"无法解析路径: {exc}") from exc

    if is_sensitive_path(resolved):
        raise Forbidden("path_forbidden", "禁止访问系统或凭据敏感目录")

    for root in allowed_roots:
        root_str = str(root or "").strip()
        if not root_str:
            continue
        try:
            root_resolved = Path(os.path.expanduser(root_str)).resolve(strict=False)
        except OSError:
            continue
        if is_sensitive_path(root_resolved):
            continue
        if resolved == root_resolved or resolved.is_relative_to(root_resolved):
            return resolved

    raise Forbidden("path_forbidden", "目标路径不在授权媒体目录白名单内")


def classify_extension(ext: str) -> Optional[str]:
    lower = ext.lower()
    if lower in VIDEO_EXTS:
        return "video"
    if lower in AUDIO_EXTS:
        return "audio"
    if lower in IMAGE_EXTS:
        return "image"
    if lower in DOC_EXTS:
        return "doc"
    return None


def guess_mime_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in _MIME_OVERRIDES:
        return _MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _root_label_for(root_resolved: Path) -> str:
    if root_resolved.name:
        return _ROOT_LABELS.get(root_resolved.name, root_resolved.name)
    if root_resolved.drive:
        return root_resolved.drive.rstrip("\\/")
    return "目录"


@dataclass
class IndexedFile:
    file_id: str
    path: Path
    name: str
    kind: str
    mime_type: str
    size_bytes: int
    modified_at: str
    root_label: str
    can_direct_play: bool
    needs_transcode: bool
    readable: bool = True

    def to_public_dict(self) -> Dict[str, Any]:
        return {
            "file_id": self.file_id,
            "name": self.name,
            "kind": self.kind,
            "mime_type": self.mime_type,
            "size_bytes": self.size_bytes,
            "modified_at": self.modified_at,
            "root_label": self.root_label,
            "can_direct_play": self.can_direct_play,
            "needs_transcode": self.needs_transcode,
            "readable": self.readable,
        }


@dataclass
class StreamTokenRecord:
    token: str
    file_id: str
    path: Path
    name: str
    kind: str
    mime_type: str
    size_bytes: int
    can_direct_play: bool
    needs_transcode: bool
    expires_at: float


class HlsTranscodeManager:
    """Optional on-demand ffmpeg HLS transcoder with idle cleanup."""

    def __init__(self, base_dir: Optional[Path] = None) -> None:
        self.base_dir = Path(base_dir or "/tmp/jarvis_hls")
        self._lock = threading.Lock()
        self._procs: Dict[str, Tuple[subprocess.Popen[bytes], float]] = {}

    @property
    def ffmpeg_available(self) -> bool:
        return shutil.which("ffmpeg") is not None

    def ensure_hls_segment(self, record: StreamTokenRecord, segment: str) -> Path:
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", segment):
            raise BadRequest("invalid_segment", "非法切片文件名")
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            raise ApiError(
                501,
                "ffmpeg_unavailable",
                "本机未安装 ffmpeg，暂不支持实时转码播放",
            )
        out_dir = self.base_dir / record.token
        out_dir.mkdir(parents=True, exist_ok=True)
        playlist = out_dir / "index.m3u8"
        with self._lock:
            self._cleanup_idle_locked()
            if record.token not in self._procs and not playlist.exists():
                cmd = [
                    ffmpeg_bin,
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-i",
                    str(record.path),
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-c:a",
                    "aac",
                    "-f",
                    "hls",
                    "-hls_time",
                    "4",
                    "-hls_list_size",
                    "0",
                    "-hls_segment_filename",
                    str(out_dir / "seg_%04d.ts"),
                    str(playlist),
                ]
                proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    shell=False,
                )
                self._procs[record.token] = (proc, time.time())
            elif record.token in self._procs:
                proc, _ = self._procs[record.token]
                self._procs[record.token] = (proc, time.time())

        target = (out_dir / segment).resolve(strict=False)
        if not target.is_relative_to(out_dir.resolve(strict=False)):
            raise Forbidden("path_forbidden", "禁止路径穿越")
        deadline = time.time() + 8.0
        while not target.exists() and time.time() < deadline:
            time.sleep(0.15)
        if not target.is_file():
            raise NotFound("segment_not_ready", "转码切片尚未就绪，请稍后重试")
        return target

    def _cleanup_idle_locked(self) -> None:
        now = time.time()
        expired: List[str] = []
        for token, (proc, last_seen) in self._procs.items():
            if now - last_seen > HLS_IDLE_TIMEOUT_SECONDS or proc.poll() is not None:
                if proc.poll() is None:
                    proc.terminate()
                expired.append(token)
        for token in expired:
            self._procs.pop(token, None)
            if now - (0 if not (self.base_dir / token).exists() else 0) > 0:
                shutil.rmtree(self.base_dir / token, ignore_errors=True)

    def shutdown(self) -> None:
        with self._lock:
            for token, (proc, _) in list(self._procs.items()):
                try:
                    if proc.poll() is None:
                        proc.terminate()
                except OSError:
                    pass
                shutil.rmtree(self.base_dir / token, ignore_errors=True)
            self._procs.clear()


class MediaFilesService:
    """Authorized media/document search + 30-minute single-file stream tokens."""

    def __init__(self, store: ConfigStore, *, audit: Optional[AuditLog] = None) -> None:
        self.store = store
        self.audit = audit
        self._lock = threading.RLock()
        self._index: Dict[str, IndexedFile] = {}
        self._tokens: Dict[str, StreamTokenRecord] = {}
        self.hls = HlsTranscodeManager()
        self.fast_index = FastSearchEngineV2(self.store.home / "fast_search.db")
        self._fast_warmed = False

    def allowed_roots(self) -> List[Path]:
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

    def effective_search_roots(self) -> List[Path]:
        out: List[Path] = []
        seen = set()
        for r in self.allowed_roots():
            key = str(r)
            if key not in seen:
                seen.add(key)
                out.append(r)
        for item in self.fast_index.list_roots():
            if not item.get("exists"):
                continue
            p = Path(str(item["path"]))
            try:
                resolved = p.resolve(strict=False)
            except OSError:
                continue
            if is_sensitive_path(resolved) or not resolved.is_dir():
                continue
            key = str(resolved)
            if key not in seen:
                seen.add(key)
                out.append(resolved)
        return out

    def _doc_allowed_roots(self) -> List[Path]:
        media_only = {"videos", "pictures", "music", "movies"}
        return [r for r in self.allowed_roots() if r.name.lower() not in media_only]

    def warmup_fast_index(self) -> None:
        if self._fast_warmed:
            return
        self._fast_warmed = True
        existing_roots = self.fast_index.list_roots()
        roots = list(self._doc_allowed_roots())
        if not existing_roots:
            for d in default_scan_roots():
                if not is_sensitive_path(d):
                    roots.append(d)
        registered = self.fast_index.register_initial_roots(roots)
        if registered:
            st = self.fast_index.stats()
            if int(st.get("total_files") or 0) == 0:
                self.fast_index.start_phase1_background(registered, then_phase2=True)
            else:
                self.fast_index.start_phase2_background()

    def _is_authorized_candidate(self, candidate: Path) -> bool:
        try:
            resolve_authorized_file(candidate, self.effective_search_roots())
            return True
        except Forbidden:
            return False

    def _make_file_id(self, resolved: Path) -> str:
        node_id = self.store.config.node_id or "local"
        digest = hashlib.sha256(f"{node_id}:{resolved}".encode("utf-8")).hexdigest()
        return digest[:24]

    def _build_entry(self, resolved: Path, root_resolved: Path) -> Optional[IndexedFile]:
        try:
            st = resolved.stat()
        except OSError:
            return None
        if not resolved.is_file():
            return None
        ext = resolved.suffix.lower()
        kind = classify_extension(ext)
        if kind is None:
            return None
        file_id = self._make_file_id(resolved)
        entry = IndexedFile(
            file_id=file_id,
            path=resolved,
            name=resolved.name,
            kind=kind,
            mime_type=guess_mime_type(resolved),
            size_bytes=int(st.st_size),
            modified_at=_now_iso(st.st_mtime),
            root_label=_root_label_for(root_resolved),
            can_direct_play=ext in DIRECT_PLAY_EXTS,
            needs_transcode=ext in TRANSCODE_EXTS,
            readable=os.access(resolved, os.R_OK),
        )
        with self._lock:
            self._index[file_id] = entry
        return entry

    def _mdfind_candidates(self, root: Path, query: str, limit: int) -> List[Path]:
        if sys.platform != "darwin" or not shutil.which("mdfind") or not query:
            return []
        safe_q = re.sub(r"[\"\\'\n\r]", " ", query).strip()
        if not safe_q:
            return []
        expr = f'kMDItemFSName == "*{safe_q}*"cd'
        try:
            proc = subprocess.run(
                ["mdfind", "-onlyin", str(root), expr],
                shell=False,
                capture_output=True,
                text=True,
                timeout=4,
            )
        except (OSError, subprocess.SubprocessError):
            return []
        if proc.returncode != 0:
            return []
        out: List[Path] = []
        for line in proc.stdout.splitlines():
            p = line.strip()
            if p:
                out.append(Path(p))
                if len(out) >= limit * 3:
                    break
        return out

    def _walk_candidates(self, root: Path, query_lower: str, limit: int) -> List[Path]:
        out: List[Path] = []
        scanned = 0
        try:
            for dirpath, dirnames, filenames in os.walk(
                root,
                followlinks=False,
                onerror=lambda _err: None,
            ):
                dirnames[:] = [
                    d
                    for d in dirnames
                    if d.lower() not in _SKIP_DIRS_LOWER and not d.startswith(".")
                ]
                for fname in filenames:
                    scanned += 1
                    if scanned > MAX_WALK_ENTRIES:
                        return out
                    if fname.startswith("."):
                        continue
                    if query_lower and query_lower not in fname.lower():
                        continue
                    out.append(Path(dirpath) / fname)
                    if len(out) >= limit * 3:
                        return out
        except OSError:
            return out
        return out

    def search_files(
        self,
        query: str = "",
        *,
        kind: str = "all",
        limit: int = 30,
        source: str = "",
        dedupe: bool = True,
        cluster_versions: bool = True,
    ) -> Dict[str, Any]:
        clean_kind = str(kind or "all").strip().lower()
        if clean_kind not in ("all", "video", "audio", "image", "doc"):
            raise BadRequest("invalid_kind", "kind 必须是 all / video / audio / image / doc")
        clean_limit = max(1, min(int(limit or 30), 60))
        clean_query = str(query or "").strip()[:120]
        clean_source = str(source or "").strip()[:32]
        query_lower = clean_query.lower()

        roots = self.effective_search_roots()
        merged_items: List[Dict[str, Any]] = []
        seen_paths = set()
        seen_ids = set()
        elapsed_ms = 0.0
        parsed_labels: List[str] = []

        if clean_kind in ("all", "doc") and roots:
            if os.environ.get("PYTEST_CURRENT_TEST"):
                self.fast_index.register_initial_roots(roots)
                self.fast_index.phase1_scan_names(roots)
                self.fast_index.start_phase2_background()
            elif not self._fast_warmed:
                self.warmup_fast_index()
            v2 = self.fast_index.search(
                clean_query,
                source_filter=clean_source,
                limit=clean_limit,
                dedupe=dedupe,
                cluster_versions=cluster_versions,
                allowed_roots_guard=self._is_authorized_candidate,
            )
            elapsed_ms = float(v2.get("elapsed_ms") or 0.0)
            parsed_labels = list(v2.get("parsed_labels") or [])
            for hit in v2.get("hits") or []:
                raw_path = str(hit.get("path") or "")
                try:
                    resolved = resolve_authorized_file(raw_path, roots)
                except Forbidden:
                    continue
                matched_root = next(
                    (r for r in roots if resolved == r or resolved.is_relative_to(r)),
                    resolved.parent,
                )
                entry = self._build_entry(resolved, matched_root)
                if entry is None:
                    continue
                if clean_kind == "doc" and entry.kind != "doc":
                    continue
                row = entry.to_public_dict()
                row.update(
                    {
                        "path": str(resolved),
                        "source": hit.get("source") or detect_source_tag(str(resolved)),
                        "ext": hit.get("ext") or resolved.suffix.lower(),
                        "mtime": hit.get("mtime"),
                        "mtime_str": hit.get("mtime_str") or "",
                        "snippet": hit.get("snippet") or "",
                        "match_via": hit.get("match_via") or "",
                        "score": hit.get("score") or 0.0,
                        "sha256": hit.get("sha256") or "",
                        "version_stem": hit.get("version_stem") or "",
                        "duplicate_paths": hit.get("duplicate_paths") or [str(resolved)],
                        "duplicate_sources": hit.get("duplicate_sources")
                        or [hit.get("source") or detect_source_tag(str(resolved))],
                        "content_status": hit.get("content_status") or "",
                        "other_versions": hit.get("other_versions") or [],
                    }
                )
                seen_paths.add(str(resolved))
                seen_ids.add(entry.file_id)
                merged_items.append(row)
                if len(merged_items) >= clean_limit:
                    break

        has_doc_filter = any(
            lb.startswith("来源:") or lb.startswith("格式:") for lb in parsed_labels
        )
        if (
            clean_kind in ("video", "audio", "image")
            or (clean_kind == "all" and not has_doc_filter and not clean_source)
        ) and len(merged_items) < clean_limit:
            media_roots = self.allowed_roots()
            media_results: List[IndexedFile] = []
            for root in media_roots:
                candidates = self._mdfind_candidates(root, clean_query, clean_limit)
                if not candidates:
                    candidates = self._walk_candidates(root, query_lower, clean_limit)
                for cand in candidates:
                    try:
                        resolved = resolve_authorized_file(cand, [root])
                    except Forbidden:
                        continue
                    if str(resolved) in seen_paths:
                        continue
                    entry = self._build_entry(resolved, root)
                    if entry is None:
                        continue
                    if clean_kind == "all" and entry.kind == "doc":
                        continue
                    if clean_kind != "all" and entry.kind != clean_kind:
                        continue
                    if query_lower and query_lower not in entry.name.lower():
                        continue
                    if entry.file_id in seen_ids:
                        continue
                    seen_ids.add(entry.file_id)
                    seen_paths.add(str(resolved))
                    media_results.append(entry)
                    if len(media_results) >= clean_limit:
                        break
                if len(media_results) >= clean_limit:
                    break

            media_results.sort(key=lambda item: item.modified_at, reverse=True)
            for item in media_results:
                if len(merged_items) >= clean_limit:
                    break
                row = item.to_public_dict()
                src = detect_source_tag(str(item.path))
                row.update(
                    {
                        "path": str(item.path),
                        "source": src,
                        "ext": item.path.suffix.lower(),
                        "mtime_str": item.modified_at[:16].replace("T", " "),
                        "snippet": "(媒体/文件索引命中)",
                        "match_via": "文件名",
                        "score": 1.0,
                        "duplicate_paths": [str(item.path)],
                        "duplicate_sources": [src],
                        "other_versions": [],
                    }
                )
                merged_items.append(row)

        return {
            "query": clean_query,
            "kind": clean_kind,
            "count": len(merged_items),
            "items": merged_items[:clean_limit],
            "hits": merged_items[:clean_limit],
            "elapsed_ms": elapsed_ms,
            "parsed_labels": parsed_labels,
        }

    def list_fast_roots(self) -> Dict[str, Any]:
        roots = self.allowed_roots()
        if roots:
            self.fast_index.register_initial_roots(roots)
        filtered = [
            item
            for item in self.fast_index.list_roots()
            if not is_sensitive_path(Path(str(item["path"])))
        ]
        return {"roots": filtered}

    def add_fast_root(self, raw_path: str) -> Dict[str, Any]:
        clean = str(raw_path or "").strip().strip('"').strip("'")
        if not clean or "\x00" in clean:
            raise Forbidden("path_forbidden", "路径为空或包含非法字符")
        cand = Path(os.path.expanduser(clean))
        if ".." in cand.parts:
            raise Forbidden("path_forbidden", "禁止路径穿越访问")
        try:
            resolved = cand.resolve(strict=False)
        except OSError as exc:
            raise Forbidden("path_forbidden", f"无法解析路径: {exc}") from exc
        if is_sensitive_path(resolved):
            raise Forbidden("path_forbidden", "禁止将系统或凭据敏感目录加入搜索范围")
        if not resolved.exists() or not resolved.is_dir():
            raise BadRequest("dir_not_found", f"文件夹不存在或无法访问：{clean}")
        ok, msg, scan = self.fast_index.add_root(str(resolved))
        if not ok:
            raise BadRequest("add_root_failed", msg)
        return {"ok": True, "message": msg, "scan": scan, **self.list_fast_roots()}

    def remove_fast_root(self, raw_path: str) -> Dict[str, Any]:
        clean = str(raw_path or "").strip()
        if not clean or "\x00" in clean:
            raise Forbidden("path_forbidden", "路径为空或包含非法字符")
        cand = Path(os.path.expanduser(clean))
        if ".." in cand.parts:
            raise Forbidden("path_forbidden", "禁止路径穿越访问")
        ok, msg = self.fast_index.remove_root(clean)
        if not ok:
            raise BadRequest("remove_root_failed", msg)
        return {"ok": True, "message": msg, **self.list_fast_roots()}

    def rescan_fast_roots(self) -> Dict[str, Any]:
        is_test = bool(os.environ.get("PYTEST_CURRENT_TEST"))
        res = self.fast_index.rescan_all_roots(
            extra_roots=self._doc_allowed_roots(),
            background=not is_test,
        )
        return {"ok": True, **res}

    def fast_index_status(self) -> Dict[str, Any]:
        return self.fast_index.stats()

    def validate_action_path(self, raw_path: str) -> Path:
        resolved = resolve_authorized_file(raw_path, self.effective_search_roots())
        if not resolved.is_file():
            raise NotFound("file_not_found", "目标文件不存在")
        try:
            with open(resolved, "rb"):
                pass
        except PermissionError as exc:
            raise Forbidden("file_permission_denied", "该文件无读取权限") from exc
        return resolved

    def locate_authorized_file(self, raw_path: str) -> Dict[str, Any]:
        resolved = self.validate_action_path(raw_path)
        ok, msg = locate_file(str(resolved))
        if not ok:
            raise ApiError(500, "locate_failed", msg)
        return {"ok": True, "message": msg, "path": str(resolved)}

    def open_authorized_file(self, raw_path: str) -> Dict[str, Any]:
        resolved = self.validate_action_path(raw_path)
        ok, msg = open_file(str(resolved))
        if not ok:
            raise ApiError(500, "open_failed", msg)
        return {"ok": True, "message": msg, "path": str(resolved)}

    def copy_authorized_file(self, raw_path: str) -> Dict[str, Any]:
        resolved = self.validate_action_path(raw_path)
        ok, msg = copy_file_to_clipboard(str(resolved))
        if not ok:
            raise ApiError(500, "copy_failed", msg)
        return {"ok": True, "message": msg, "path": str(resolved)}

    def diff_authorized_files(self, path_a: str, path_b: str) -> Dict[str, Any]:
        ra = self.validate_action_path(path_a)
        rb = self.validate_action_path(path_b)
        return self.fast_index.diff_files(str(ra), str(rb))

    def _make_root_id(self, root_resolved: Path) -> str:
        node_id = self.store.config.node_id or "local"
        return hashlib.sha256(f"{node_id}:root:{root_resolved}".encode("utf-8")).hexdigest()[:16]

    def browse_directory(
        self,
        *,
        root_id: Optional[str] = None,
        rel_path: str = "",
        kind: str = "all",
        sort: str = "time",
    ) -> Dict[str, Any]:
        clean_kind = str(kind or "all").strip().lower()
        if clean_kind not in ("all", "video", "audio", "image", "doc"):
            raise BadRequest("invalid_kind", "kind 必须是 all / video / audio / image / doc")
        clean_sort = str(sort or "time").strip().lower()
        if clean_sort not in ("time", "name", "size"):
            raise BadRequest("invalid_sort", "sort 必须是 time / name / size")

        roots = self.allowed_roots()
        root_map = {self._make_root_id(r): r for r in roots}

        clean_root_id = str(root_id or "").strip()
        if not clean_root_id:
            root_entries: List[Dict[str, Any]] = []
            for rid, rpath in root_map.items():
                root_entries.append(
                    {
                        "root_id": rid,
                        "label": _root_label_for(rpath),
                        "readable": os.access(rpath, os.R_OK),
                    }
                )
            return {
                "mode": "roots",
                "roots": root_entries,
                "folders": [],
                "files": [],
            }

        target_root = root_map.get(clean_root_id)
        if target_root is None:
            raise NotFound("root_not_found", "未找到对应的授权根目录")

        clean_rel = str(rel_path or "").strip().lstrip("/\\")
        if "\x00" in clean_rel:
            raise Forbidden("path_forbidden", "路径包含非法字符")
        if clean_rel:
            rel_parts = Path(clean_rel).parts
            if any(p in ("..", "") for p in rel_parts) or Path(clean_rel).is_absolute():
                raise Forbidden("path_forbidden", "禁止路径穿越访问")
            target_dir = resolve_authorized_file(target_root / clean_rel, [target_root])
        else:
            target_dir = resolve_authorized_file(target_root, [target_root])

        if not target_dir.is_dir():
            raise NotFound("dir_not_found", "目标文件夹不存在")

        folders: List[Dict[str, Any]] = []
        files: List[IndexedFile] = []
        try:
            with os.scandir(target_dir) as it:
                for entry in it:
                    name = entry.name
                    if name.startswith(".") or name.lower() in _SKIP_DIRS_LOWER:
                        continue
                    cand_path = Path(entry.path)
                    try:
                        resolved = resolve_authorized_file(cand_path, [target_root])
                    except Forbidden:
                        continue
                    try:
                        if resolved.is_dir():
                            st = resolved.stat()
                            child_rel = f"{clean_rel}/{name}" if clean_rel else name
                            folders.append(
                                {
                                    "name": name,
                                    "path": child_rel,
                                    "modified_at": _now_iso(st.st_mtime),
                                }
                            )
                        elif resolved.is_file():
                            idx_file = self._build_entry(resolved, target_root)
                            if idx_file is None:
                                continue
                            if clean_kind != "all" and idx_file.kind != clean_kind:
                                continue
                            files.append(idx_file)
                    except OSError:
                        continue
        except PermissionError as exc:
            raise Forbidden("dir_permission_denied", "无权读取该目录") from exc
        except OSError:
            pass

        folders.sort(key=lambda item: item["name"].lower())
        if clean_sort == "name":
            files.sort(key=lambda item: item.name.lower())
        elif clean_sort == "size":
            files.sort(key=lambda item: item.size_bytes, reverse=True)
        else:
            files.sort(key=lambda item: item.modified_at, reverse=True)

        return {
            "mode": "directory",
            "root_id": clean_root_id,
            "root_label": _root_label_for(target_root),
            "path": clean_rel,
            "folders": folders,
            "files": [f.to_public_dict() for f in files],
        }

    def issue_stream_token(
        self,
        *,
        file_id: Optional[str] = None,
        path: Optional[str] = None,
        ttl_seconds: int = STREAM_TOKEN_TTL_SECONDS,
    ) -> Dict[str, Any]:
        roots = [str(r) for r in self.effective_search_roots()]
        entry: Optional[IndexedFile] = None
        if file_id:
            clean_fid = str(file_id).strip()
            with self._lock:
                entry = self._index.get(clean_fid)
            if entry is None:
                # Rebuild index once in case the daemon restarted since the file was listed
                self.search_files(query="", kind="all", limit=60)
                with self._lock:
                    entry = self._index.get(clean_fid)
            if entry is None:
                raise NotFound("file_not_found", "未找到该文件句柄，请先重新搜索文件")
            resolved = resolve_authorized_file(entry.path, roots)
        elif path:
            resolved = resolve_authorized_file(path, roots)
            matched_root = next(
                (r for r in self.effective_search_roots() if resolved == r or resolved.is_relative_to(r)),
                resolved.parent,
            )
            entry = self._build_entry(resolved, matched_root)
            if entry is None:
                raise NotFound("file_not_found", "目标文件不存在或类型不受支持")
        else:
            raise BadRequest("invalid_request", "必须提供 file_id 或 path")

        if not resolved.is_file():
            raise NotFound("file_not_found", "目标文件不存在")

        token = secrets.token_urlsafe(24)
        expires_at = time.time() + max(1, int(ttl_seconds))
        record = StreamTokenRecord(
            token=token,
            file_id=entry.file_id,
            path=resolved,
            name=entry.name,
            kind=entry.kind,
            mime_type=entry.mime_type,
            size_bytes=resolved.stat().st_size,
            can_direct_play=entry.can_direct_play,
            needs_transcode=entry.needs_transcode,
            expires_at=expires_at,
        )
        with self._lock:
            self._prune_expired_tokens_locked()
            self._tokens[token] = record

        hls_url = (
            f"/api/v1/files/hls/{token}/index.m3u8"
            if (record.needs_transcode and self.hls.ffmpeg_available)
            else None
        )
        return {
            "stream_token": token,
            "file_id": record.file_id,
            "name": record.name,
            "kind": record.kind,
            "mime_type": record.mime_type,
            "size_bytes": record.size_bytes,
            "can_direct_play": record.can_direct_play,
            "needs_transcode": record.needs_transcode,
            "stream_url": f"/api/v1/files/stream/{token}/{quote(record.name)}",
            "hls_url": hls_url,
            "preview_url": f"/api/v1/files/preview/{token}",
            "expires_at": _now_iso(expires_at),
        }

    def resolve_token(self, token: str) -> StreamTokenRecord:
        clean = str(token or "").strip()
        with self._lock:
            rec = self._tokens.get(clean)
        if rec is None:
            raise NotFound("stream_token_not_found", "流媒体令牌无效或不存在")
        if time.time() > rec.expires_at:
            with self._lock:
                self._tokens.pop(clean, None)
            raise Gone("stream_token_expired", "流媒体令牌已过期，请重新申请")
        if not rec.path.is_file():
            raise NotFound("file_not_found", "文件已被移除或不存在")
        return rec

    def _prune_expired_tokens_locked(self) -> None:
        now = time.time()
        expired = [k for k, v in self._tokens.items() if now > v.expires_at]
        for k in expired:
            self._tokens.pop(k, None)

    def shutdown(self) -> None:
        self.hls.shutdown()
        self.fast_index.close()
