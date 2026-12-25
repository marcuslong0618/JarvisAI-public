"""JarvisAI v3.2.1 Fast File Search V2 (pure Python stdlib + SQLite FTS5 WAL).

Two-phase indexing:
- Phase 1: fast filename / metadata / pinyin-initial / version-stem scan.
- Phase 2: background ThreadPoolExecutor body extraction (DOCX/XLSX/PPTX/TXT/MD/CSV/PDF)
  with size-grouped SHA-256 deduplication and batched commits every 25 files.
"""
from __future__ import annotations

import difflib
import hashlib
import logging
import os
import platform
import re
import shutil
import sqlite3
import subprocess
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

MAX_EXTRACT_BYTES = 2 * 1024 * 1024
MAX_PDF_BYTES = 5 * 1024 * 1024
MAX_HASH_BYTES = 20 * 1024 * 1024
MAX_CONTENT_CHARS = 30_000

TEXT_EXTENSIONS = frozenset({".txt", ".md", ".markdown", ".csv", ".tsv"})
OFFICE_ZIP_EXTENSIONS = frozenset({".docx", ".xlsx", ".pptx"})
LEGACY_OFFICE_EXTENSIONS = frozenset({".doc", ".xls", ".ppt"})
INDEXABLE_EXTENSIONS = (
    TEXT_EXTENSIONS | OFFICE_ZIP_EXTENSIONS | LEGACY_OFFICE_EXTENSIONS | frozenset({".pdf"})
)

EXT_ALIASES: Dict[str, List[str]] = {
    "pdf": [".pdf"],
    "word": [".docx", ".doc"],
    "docx": [".docx"],
    "doc": [".doc"],
    "excel": [".xlsx", ".xls", ".csv"],
    "xlsx": [".xlsx"],
    "xls": [".xls"],
    "csv": [".csv"],
    "ppt": [".pptx", ".ppt"],
    "pptx": [".pptx"],
    "txt": [".txt", ".md"],
    "md": [".md", ".markdown"],
}

SOURCE_ALIASES: Dict[str, str] = {
    "企微": "企微",
    "企业微信": "企微",
    "wecom": "企微",
    "wxwork": "企微",
    "微信": "微信",
    "wechat": "微信",
    "xwechat": "微信",
    "qq": "QQ",
    "钉钉": "钉钉",
    "dingtalk": "钉钉",
    "桌面": "桌面",
    "desktop": "桌面",
    "下载": "下载",
    "downloads": "下载",
    "文档": "文档",
    "documents": "文档",
}

SKIP_DIR_NAMES = frozenset(
    {
        ".git",
        "node_modules",
        ".venv",
        "venv",
        "__pycache__",
        ".Trash",
        "Library",
        "AppData",
        ".cache",
        "target",
        "dist",
        "build",
        "Thumb",
        "Image",
        "Video",
        "Msg",
        "db_storage",
        "Applet",
        "Backup",
        "Fav",
        "Emotion",
        "Sns",
        "Avatar",
        "WeComAgent",
        "qtCef",
        "leveldb",
        "Local Storage",
        "Session Storage",
        "IndexedDB",
        "Code Cache",
        "GPUCache",
        "DawnCache",
        "Crashpad",
        "Service Worker",
        "blob_storage",
        "Network",
        "Logs",
        "Log",
        "Temp",
        "Global",
        "Configs",
        "Profiles",
        "WebCache",
        "BrowserMetrics",
        ".ssh",
        ".aws",
        ".gnupg",
        ".kube",
        ".jarvis-desktop",
        ".cc-switch",
        "$RECYCLE.BIN",
        "System Volume Information",
    }
)
SKIP_DIR_LOWER = frozenset(d.lower() for d in SKIP_DIR_NAMES)
SKIP_FILE_LOWER = frozenset({".env", "ntuser.dat", "desktop.ini", ".ds_store"})

_BLACKLISTED_SUBPATH_SEGMENTS = (
    "/wecomagent/",
    "/qtcef/",
    "/leveldb/",
    "/local storage/",
    "/session storage/",
    "/indexeddb/",
    "/code cache/",
    "/gpucache/",
    "/dawncache/",
    "/crashpad/",
    "/service worker/",
    "/blob_storage/",
    "/webcache/",
    "/browsermetrics/",
    "/.ssh/",
    "/.aws/",
    "/.gnupg/",
    "/.kube/",
    "/.jarvis-desktop/",
    "/.cc-switch/",
)

# GB2312 level-1 Chinese character pinyin initial boundaries (pure stdlib)
_PINYIN_BOUNDARIES: List[Tuple[int, str]] = [
    (0xB0A1, "a"), (0xB0C5, "b"), (0xB2C1, "c"), (0xB4EE, "d"),
    (0xB6EA, "e"), (0xB7A2, "f"), (0xB8C1, "g"), (0xB9FE, "h"),
    (0xBBF7, "j"), (0xBFA6, "k"), (0xC0AC, "l"), (0xC2E8, "m"),
    (0xC4C3, "n"), (0xC5B6, "o"), (0xC5BE, "p"), (0xC6DA, "q"),
    (0xC8BB, "r"), (0xC8F6, "s"), (0xCBFA, "t"), (0xCDDA, "w"),
    (0xCEF4, "x"), (0xD1B9, "y"), (0xD4D1, "z"),
]


def char_to_pinyin_initial(ch: str) -> str:
    if "a" <= ch.lower() <= "z" or "0" <= ch <= "9":
        return ch.lower()
    if not ("\u4e00" <= ch <= "\u9fff"):
        return ""
    try:
        raw = ch.encode("gb2312")
    except UnicodeEncodeError:
        return ""
    if len(raw) != 2:
        return ""
    code = (raw[0] << 8) + raw[1]
    if code < 0xB0A1 or code > 0xD7F9:
        return ""
    letter = "a"
    for bound, alpha in _PINYIN_BOUNDARIES:
        if code >= bound:
            letter = alpha
        else:
            break
    return letter


def pinyin_initials(text: str) -> str:
    return "".join(char_to_pinyin_initial(ch) for ch in text)


def tokenize_for_fts(text: str) -> str:
    if not text:
        return ""
    tokens: List[str] = []
    for seg in re.findall(r"[A-Za-z0-9_.\-]+|[\u4e00-\u9fff]+", text):
        if re.match(r"^[A-Za-z0-9_.\-]+$", seg):
            tokens.append(seg.lower())
        else:
            if len(seg) <= 8:
                tokens.append(seg)
            for i in range(len(seg)):
                tokens.append(seg[i])
                if i + 1 < len(seg):
                    tokens.append(seg[i : i + 2])
    return " ".join(tokens)


def normalize_version_stem(filename: str) -> str:
    """Normalize '2026Q4报价单_v2_最终版(1).docx' -> '2026q4报价单' for version clustering."""
    stem = Path(filename).stem.lower()
    stem = re.sub(r"[\s_\-]*\(\d+\)$", "", stem)
    for _ in range(3):
        next_stem = re.sub(
            r"[\s_\-]*(v\d+(?:\.\d+)?|最终版?|终版|修订版?|定稿|草稿|初稿|修改版?|备份|副本|copy|final|draft|rev\d*)$",
            "",
            stem,
            flags=re.IGNORECASE,
        )
        if next_stem == stem:
            break
        stem = next_stem
    stem = re.sub(r"[\s_\-]+", "", stem)
    return stem or Path(filename).stem.lower()


def detect_source_tag(path_str: str) -> str:
    low = path_str.replace("\\", "/").lower()
    if any(k in low for k in ("wxwork", "wecom", "企业微信", "企微")):
        return "企微"
    if any(k in low for k in ("wechat", "xwechat", "微信")):
        return "微信"
    if any(k in low for k in ("tencent files", "/qq/", "qqfile")):
        return "QQ"
    if any(k in low for k in ("dingtalk", "钉钉")):
        return "钉钉"
    if "/desktop" in low or "/桌面" in low:
        return "桌面"
    if "/downloads" in low or "/下载" in low:
        return "下载"
    if "/documents" in low or "/文档" in low:
        return "文档"
    return "本地磁盘"


def default_scan_roots() -> List[Path]:
    home = Path.home()
    candidates: List[Path] = [
        home / "Desktop",
        home / "Downloads",
        home / "Documents",
    ]
    system = platform.system()
    if system == "Darwin":
        candidates.extend(
            [
                home
                / "Library/Containers/com.tencent.xinWeChat/Data/Library/Application Support/com.tencent.xinWeChat",
                home / "Library/Containers/com.tencent.WeWorkMac/Data/Documents/Profiles",
            ]
        )
    elif system == "Windows":
        try:
            import winreg  # type: ignore

            for subkey, val_name in (
                (r"Software\Tencent\WeChat", "FileSavePath"),
                (r"Software\Tencent\Weixin", "FileSavePath"),
                (r"Software\Tencent\WXWork", "DataLocationPath"),
            ):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, subkey) as k:
                        val, _ = winreg.QueryValueEx(k, val_name)
                        if isinstance(val, str) and val and val != "MyDocument:":
                            candidates.append(Path(val))
                except OSError:
                    pass
        except Exception:
            pass
        candidates.extend(
            [
                home / "Documents/WeChat Files",
                home / "Documents/xwechat_files",
                home / "Documents/WXWork",
                home / "Documents/Tencent Files",
                Path(r"D:\WXWork"),
                Path(r"E:\WXWork"),
                Path(r"E:\xwechat_files"),
                Path(r"D:\xwechat_files"),
                Path(r"D:\WeChat Files"),
                Path(r"E:\WeChat Files"),
            ]
        )

    unique: List[Path] = []
    seen = set()
    for p in candidates:
        try:
            resolved = str(p.resolve()) if p.exists() else ""
        except OSError:
            resolved = ""
        if resolved and p.is_dir() and resolved not in seen:
            seen.add(resolved)
            unique.append(p)
    return unique


def file_sha256_fast(path: Path, size_bytes: int) -> str:
    h = hashlib.sha256()
    try:
        with path.open("rb") as f:
            if size_bytes <= MAX_HASH_BYTES:
                for chunk in iter(lambda: f.read(256 * 1024), b""):
                    h.update(chunk)
            else:
                h.update(str(size_bytes).encode("utf-8"))
                h.update(f.read(1024 * 1024))
                f.seek(max(0, size_bytes - 1024 * 1024))
                h.update(f.read(1024 * 1024))
        return h.hexdigest()
    except OSError:
        return ""


def _clean_utf8(text: str) -> str:
    """Strip lone UTF-16 surrogates so SQLite UTF-8 binding never raises UnicodeEncodeError."""
    if not text:
        return ""
    return text.encode("utf-8", errors="ignore").decode("utf-8")


def extract_text_from_file(path: Path) -> Tuple[str, str]:
    ext = path.suffix.lower()
    try:
        if ext in LEGACY_OFFICE_EXTENSIONS:
            return "", "legacy_name_only"
        if ext in TEXT_EXTENSIONS:
            if path.stat().st_size > MAX_EXTRACT_BYTES:
                with path.open("r", encoding="utf-8", errors="ignore") as f:
                    return f.read(MAX_CONTENT_CHARS), "partial"
            for enc in ("utf-8", "gb18030", "utf-16"):
                try:
                    return path.read_text(encoding=enc)[:MAX_CONTENT_CHARS], "ok"
                except UnicodeDecodeError:
                    continue
            return path.read_text(encoding="utf-8", errors="ignore")[:MAX_CONTENT_CHARS], "ok"
        if ext == ".docx":
            return _extract_docx(path)[:MAX_CONTENT_CHARS], "ok"
        if ext == ".xlsx":
            return _extract_xlsx(path)[:MAX_CONTENT_CHARS], "ok"
        if ext == ".pptx":
            return _extract_pptx(path)[:MAX_CONTENT_CHARS], "ok"
        if ext == ".pdf":
            return _extract_pdf(path)
    except Exception:
        return "", "error"
    return "", "skipped"


def _extract_docx(path: Path) -> str:
    with zipfile.ZipFile(path) as zf:
        if "word/document.xml" not in zf.namelist():
            return ""
        root = ET.fromstring(zf.read("word/document.xml"))
        lines: List[str] = []
        for elem in root.iter():
            if elem.tag.endswith("}p"):
                txt = "".join(t.text for t in elem.iter() if t.tag.endswith("}t") and t.text)
                if txt:
                    lines.append(txt)
        return "\n".join(lines)


def _extract_xlsx(path: Path) -> str:
    parts: List[str] = []
    total_chars = 0
    with zipfile.ZipFile(path) as zf:
        if "xl/sharedStrings.xml" in zf.namelist():
            info = zf.getinfo("xl/sharedStrings.xml")
            if info.file_size <= 2 * 1024 * 1024:
                root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for el in root.iter():
                    if el.tag.endswith("}t") and el.text:
                        parts.append(el.text)
                        total_chars += len(el.text)
                        if total_chars >= MAX_CONTENT_CHARS:
                            return " ".join(parts)
        sheets = sorted(
            n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
        )[:8]
        for name in sheets:
            info = zf.getinfo(name)
            if info.file_size > 1024 * 1024:
                continue
            root = ET.fromstring(zf.read(name))
            for el in root.iter():
                if el.tag.endswith("}v") and el.text:
                    parts.append(el.text)
                    total_chars += len(el.text)
                    if total_chars >= MAX_CONTENT_CHARS:
                        return " ".join(parts)
    return " ".join(parts)


def _extract_pptx(path: Path) -> str:
    parts: List[str] = []
    with zipfile.ZipFile(path) as zf:
        slides = sorted(
            n for n in zf.namelist() if n.startswith("ppt/slides/slide") and n.endswith(".xml")
        )
        for name in slides:
            root = ET.fromstring(zf.read(name))
            parts.extend(el.text for el in root.iter() if el.tag.endswith("}t") and el.text)
    return "\n".join(parts)


def _extract_pdf(path: Path) -> Tuple[str, str]:
    try:
        if path.stat().st_size > MAX_PDF_BYTES:
            return "", "pdf_too_large"
        import pypdf  # type: ignore

        logging.getLogger("pypdf").setLevel(logging.ERROR)
        reader = pypdf.PdfReader(str(path), strict=False)
        text = "\n".join((page.extract_text() or "") for page in reader.pages[:15])
        return text[:MAX_CONTENT_CHARS], ("ok" if text.strip() else "no_text")
    except Exception:
        return "", "pdf_parser_missing"


def _dedupe_nested_roots(roots: List[Path]) -> List[Path]:
    """Remove redundant nested sub-roots when an ancestor root is already present."""
    resolved_list: List[Path] = []
    for r in roots:
        try:
            rr = r.expanduser().resolve(strict=False)
        except OSError:
            continue
        if rr.is_dir():
            resolved_list.append(rr)
    resolved_list.sort(key=lambda p: (len(p.parts), str(p).lower()))
    kept: List[Path] = []
    for cand in resolved_list:
        if any(cand == prev or cand.is_relative_to(prev) for prev in kept):
            continue
        kept.append(cand)
    return kept


@dataclass
class ParsedQuery:
    raw: str
    keywords: List[str] = field(default_factory=list)
    sources: List[str] = field(default_factory=list)
    exts: List[str] = field(default_factory=list)
    since_ts: Optional[float] = None
    until_ts: Optional[float] = None
    labels: List[str] = field(default_factory=list)


def parse_natural_query(raw: str, now_ts: Optional[float] = None) -> ParsedQuery:
    now_dt = datetime.fromtimestamp(now_ts if now_ts is not None else time.time())
    start_of_today = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
    pq = ParsedQuery(raw=raw.strip())
    if not pq.raw:
        return pq

    tokens = re.split(r"\s+", pq.raw)
    for tok in tokens:
        t = tok.strip()
        if not t:
            continue
        low = t.lower()

        if t in ("今天", "today"):
            pq.since_ts = start_of_today.timestamp()
            pq.labels.append("今天")
            continue
        if t in ("昨天", "yesterday"):
            pq.since_ts = (start_of_today - timedelta(days=1)).timestamp()
            pq.until_ts = start_of_today.timestamp()
            pq.labels.append("昨天")
            continue
        if t in ("本周", "这周"):
            monday = start_of_today - timedelta(days=start_of_today.weekday())
            pq.since_ts = monday.timestamp()
            pq.labels.append("本周")
            continue
        if t in ("上周",):
            this_monday = start_of_today - timedelta(days=start_of_today.weekday())
            pq.since_ts = (this_monday - timedelta(days=7)).timestamp()
            pq.until_ts = this_monday.timestamp()
            pq.labels.append("上周")
            continue
        if t in ("本月", "这个月"):
            pq.since_ts = start_of_today.replace(day=1).timestamp()
            pq.labels.append("本月")
            continue
        m_days = re.fullmatch(r"(?:最近|近)(\d+)天", t)
        if m_days:
            days = max(1, min(365, int(m_days.group(1))))
            pq.since_ts = (now_dt - timedelta(days=days)).timestamp()
            pq.labels.append(f"近{days}天")
            continue

        if low in SOURCE_ALIASES:
            src = SOURCE_ALIASES[low]
            if src not in pq.sources:
                pq.sources.append(src)
                pq.labels.append(f"来源:{src}")
            continue

        if low in EXT_ALIASES:
            for e in EXT_ALIASES[low]:
                if e not in pq.exts:
                    pq.exts.append(e)
            pq.labels.append(f"格式:{low}")
            continue

        pq.keywords.append(t)

    return pq


@dataclass
class FileRecord:
    path: str
    name: str
    source: str
    ext: str
    size_bytes: int
    mtime: float
    mtime_str: str
    snippet: str
    match_via: str
    score: float
    sha256: str
    version_stem: str
    duplicate_paths: List[str] = field(default_factory=list)
    duplicate_sources: List[str] = field(default_factory=list)
    content_status: str = ""
    other_versions: List[Dict[str, Any]] = field(default_factory=list)


class FastSearchEngineV2:
    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False, timeout=10.0)
        self.conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        self._tls = threading.local()
        self._reader_conns: List[sqlite3.Connection] = []
        self._readers_lock = threading.Lock()
        self._phase1_lock = threading.Lock()
        self._phase1_running = False
        self._phase1_thread: Optional[threading.Thread] = None
        self._bg_thread: Optional[threading.Thread] = None
        self._phase_status: Dict[str, Any] = {
            "phase": "idle",
            "phase1_ms": 0.0,
            "total_discovered": 0,
            "content_done": 0,
            "content_pending": 0,
        }
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self.conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS files_meta (
                    path TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    name_py TEXT NOT NULL,
                    source TEXT NOT NULL,
                    ext TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    mtime REAL NOT NULL,
                    sha256 TEXT NOT NULL DEFAULT '',
                    version_stem TEXT NOT NULL,
                    content_status TEXT NOT NULL DEFAULT 'pending',
                    raw_content TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX IF NOT EXISTS ix_files_mtime ON files_meta (mtime DESC);
                CREATE INDEX IF NOT EXISTS ix_files_sha ON files_meta (sha256);
                CREATE INDEX IF NOT EXISTS ix_files_vstem ON files_meta (version_stem);
                CREATE TABLE IF NOT EXISTS scan_roots (
                    path TEXT PRIMARY KEY,
                    added_at REAL NOT NULL
                );
                CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
                    path UNINDEXED,
                    name_tokens,
                    content_tokens,
                    source_tag,
                    tokenize = 'unicode61'
                );
                """
            )
            junk_rows = self.conn.execute("SELECT path, ext FROM files_meta").fetchall()
            to_purge = []
            for jr in junk_rows:
                jp = str(jr["path"]).replace("\\", "/").lower()
                je = str(jr["ext"]).lower()
                if je not in INDEXABLE_EXTENSIONS or any(
                    seg in jp for seg in _BLACKLISTED_SUBPATH_SEGMENTS
                ):
                    to_purge.append((jr["path"],))
            if to_purge:
                self.conn.executemany("DELETE FROM files_meta WHERE path = ?", to_purge)
                self.conn.executemany("DELETE FROM files_fts WHERE path = ?", to_purge)
            self.conn.commit()

    def phase1_scan_names(self, roots: List[Path], max_files: int = 20_000) -> Dict[str, Any]:
        t0 = time.perf_counter()
        self._phase_status["phase"] = "phase1_scanning"
        scan_roots = _dedupe_nested_roots(roots)
        existing: Dict[str, float] = {}
        reader = self._reader()
        for row in reader.execute("SELECT path, mtime FROM files_meta"):
            existing[row["path"]] = float(row["mtime"])

        discovered = 0
        updated = 0
        rows_to_upsert: List[Tuple[Any, ...]] = []
        fts_to_del: List[Tuple[str]] = []
        fts_to_ins: List[Tuple[str, str, str, str]] = []

        for root in scan_roots:
            root_resolved_str = str(root)
            for dirpath, dirnames, filenames in os.walk(
                root_resolved_str, followlinks=False, onerror=lambda _e: None
            ):
                dirnames[:] = [
                    d
                    for d in dirnames
                    if d.lower() not in SKIP_DIR_LOWER and not d.startswith(".")
                ]
                for fname in filenames:
                    if (
                        fname.startswith(".")
                        or fname.startswith("~$")
                        or fname.lower() in SKIP_FILE_LOWER
                    ):
                        continue
                    if discovered >= max_files:
                        break
                    ext = os.path.splitext(fname)[1].lower()
                    if ext not in INDEXABLE_EXTENSIONS:
                        continue
                    p_str = os.path.join(dirpath, fname)
                    try:
                        st = os.stat(p_str)
                    except OSError:
                        continue
                    discovered += 1
                    if p_str in existing and abs(existing[p_str] - st.st_mtime) < 1e-3:
                        continue
                    source = detect_source_tag(p_str)
                    stem = os.path.splitext(fname)[0]
                    vstem = normalize_version_stem(fname)
                    name_py = pinyin_initials(stem)
                    rows_to_upsert.append(
                        (p_str, fname, name_py, source, ext, st.st_size, st.st_mtime, vstem)
                    )
                    fts_to_del.append((p_str,))
                    fts_to_ins.append((p_str, tokenize_for_fts(fname), "", source))
                    updated += 1
                if discovered >= max_files:
                    break

        with self._lock:
            if rows_to_upsert:
                self.conn.executemany(
                    """
                    INSERT INTO files_meta (path, name, name_py, source, ext, size_bytes, mtime, version_stem, content_status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
                    ON CONFLICT(path) DO UPDATE SET
                        name=excluded.name,
                        name_py=excluded.name_py,
                        source=excluded.source,
                        ext=excluded.ext,
                        size_bytes=excluded.size_bytes,
                        mtime=excluded.mtime,
                        version_stem=excluded.version_stem,
                        content_status='pending'
                    """,
                    rows_to_upsert,
                )
                self.conn.executemany("DELETE FROM files_fts WHERE path = ?", fts_to_del)
                self.conn.executemany(
                    "INSERT INTO files_fts (path, name_tokens, content_tokens, source_tag) VALUES (?, ?, ?, ?)",
                    fts_to_ins,
                )
                self.conn.commit()
            pending = self.conn.execute(
                "SELECT COUNT(*) FROM files_meta WHERE content_status = 'pending'"
            ).fetchone()[0]
            done = self.conn.execute(
                "SELECT COUNT(*) FROM files_meta WHERE content_status != 'pending'"
            ).fetchone()[0]

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        self._phase_status.update(
            {
                "phase": "phase1_ready" if pending > 0 else "done",
                "phase1_ms": elapsed_ms,
                "total_discovered": discovered,
                "content_done": done,
                "content_pending": pending,
            }
        )
        return {
            "discovered": discovered,
            "updated": updated,
            "pending": pending,
            "elapsed_ms": elapsed_ms,
        }

    def start_phase1_background(
        self, roots: List[Path], *, then_phase2: bool = True
    ) -> bool:
        with self._phase1_lock:
            if self._phase1_running:
                return False
            self._phase1_running = True

        def _run() -> None:
            try:
                self.phase1_scan_names(roots)
                if then_phase2:
                    self.start_phase2_background()
            finally:
                with self._phase1_lock:
                    self._phase1_running = False

        self._phase1_thread = threading.Thread(target=_run, daemon=True)
        self._phase1_thread.start()
        return True

    def phase2_extract_contents(
        self,
        batch_limit: int = 20_000,
        commit_every: int = 25,
        workers: int = 0,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        self._phase_status["phase"] = "phase2_extracting"
        with self._lock:
            dup_sizes = {
                int(r["size_bytes"])
                for r in self.conn.execute(
                    "SELECT size_bytes FROM files_meta GROUP BY size_bytes HAVING COUNT(*) > 1"
                ).fetchall()
            }
            pending_rows = [
                (r["path"], r["name"], r["source"], int(r["size_bytes"]))
                for r in self.conn.execute(
                    """
                    SELECT path, name, source, size_bytes
                    FROM files_meta
                    WHERE content_status = 'pending'
                    ORDER BY mtime DESC
                    LIMIT ?
                    """,
                    (batch_limit,),
                ).fetchall()
            ]

        if not pending_rows:
            self._phase_status["phase"] = "done"
            return {"processed": 0, "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1)}

        def _worker(
            item: Tuple[str, str, str, int],
        ) -> Tuple[str, str, str, str, str, str, str, bool]:
            p_str, fname, source, sz = item
            fp = Path(p_str)
            if not fp.is_file():
                return (p_str, "", "", "", "", "", source, False)
            sha = file_sha256_fast(fp, sz) if sz in dup_sizes else f"sz:{sz}"
            raw_text, status = extract_text_from_file(fp)
            raw_text = _clean_utf8(raw_text)
            name_tok = _clean_utf8(tokenize_for_fts(fname))
            content_tok = _clean_utf8(tokenize_for_fts(raw_text))
            return (p_str, sha, raw_text, status, name_tok, content_tok, source, True)

        n_workers = workers if workers > 0 else 2
        processed = 0
        pending_meta: List[Tuple[str, str, str, str]] = []
        pending_fts_del: List[Tuple[str]] = []
        pending_fts_ins: List[Tuple[str, str, str, str]] = []
        pending_del: List[Tuple[str]] = []

        def _flush() -> None:
            if not (pending_meta or pending_del):
                return
            with self._lock:
                if pending_del:
                    self.conn.executemany("DELETE FROM files_meta WHERE path = ?", pending_del)
                    self.conn.executemany("DELETE FROM files_fts WHERE path = ?", pending_del)
                if pending_meta:
                    self.conn.executemany(
                        "UPDATE files_meta SET sha256 = ?, raw_content = ?, content_status = ? WHERE path = ?",
                        pending_meta,
                    )
                    self.conn.executemany("DELETE FROM files_fts WHERE path = ?", pending_fts_del)
                    self.conn.executemany(
                        "INSERT INTO files_fts (path, name_tokens, content_tokens, source_tag) VALUES (?, ?, ?, ?)",
                        pending_fts_ins,
                    )
                self.conn.commit()
            pending_meta.clear()
            pending_fts_del.clear()
            pending_fts_ins.clear()
            pending_del.clear()
            # Yield GIL briefly every 25-file batch so Uvicorn HTTP handlers stay responsive
            time.sleep(0.01)

        with ThreadPoolExecutor(max_workers=n_workers) as pool:
            chunk_size = 64
            for offset in range(0, len(pending_rows), chunk_size):
                batch = pending_rows[offset : offset + chunk_size]
                futures = [pool.submit(_worker, item) for item in batch]
                for fut in as_completed(futures):
                    (
                        p_str,
                        sha,
                        raw_text,
                        status,
                        name_tok,
                        content_tok,
                        source,
                        exists,
                    ) = fut.result()
                    if not exists:
                        pending_del.append((p_str,))
                    else:
                        pending_meta.append((sha, raw_text, status, p_str))
                        pending_fts_del.append((p_str,))
                        pending_fts_ins.append((p_str, name_tok, content_tok, source))
                    processed += 1
                    self._phase_status["content_done"] += 1
                    self._phase_status["content_pending"] = max(
                        0, self._phase_status["content_pending"] - 1
                    )
                    if (len(pending_meta) + len(pending_del)) >= commit_every:
                        _flush()

        _flush()
        self._phase_status["phase"] = "done"
        return {
            "processed": processed,
            "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
        }

    def start_phase2_background(self) -> None:
        if self._bg_thread and self._bg_thread.is_alive():
            return
        self._bg_thread = threading.Thread(
            target=self.phase2_extract_contents,
            kwargs={"batch_limit": 20_000, "commit_every": 25},
            daemon=True,
        )
        self._bg_thread.start()

    def list_roots(self) -> List[Dict[str, Any]]:
        rows = self._reader().execute(
            "SELECT path, added_at FROM scan_roots ORDER BY added_at ASC"
        ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            rp = r["path"]
            out.append({"path": rp, "exists": Path(rp).is_dir(), "source": detect_source_tag(rp)})
        return out

    def register_initial_roots(self, roots: List[Path]) -> List[Path]:
        now = time.time()
        with self._lock:
            for r in roots:
                try:
                    resolved = str(r.resolve())
                except OSError:
                    continue
                if Path(resolved).is_dir():
                    self.conn.execute(
                        "INSERT OR IGNORE INTO scan_roots (path, added_at) VALUES (?, ?)",
                        (resolved, now),
                    )
            self.conn.commit()
        return [Path(item["path"]) for item in self.list_roots() if item["exists"]]

    def add_root(self, raw_path: str) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
        clean = raw_path.strip().strip('"').strip("'")
        if not clean:
            return False, "请输入文件夹路径", None
        target = Path(clean).expanduser()
        if not target.exists() or not target.is_dir():
            return False, f"文件夹不存在或无法访问：{clean}", None
        resolved = str(target.resolve())
        with self._lock:
            self.conn.execute(
                "INSERT OR IGNORE INTO scan_roots (path, added_at) VALUES (?, ?)",
                (resolved, time.time()),
            )
            self.conn.commit()
        p1 = self.phase1_scan_names([Path(resolved)])
        self.start_phase2_background()
        return True, f"已添加并扫描：发现 {p1['discovered']} 个文件（后台提取正文中）", p1

    def remove_root(self, raw_path: str) -> Tuple[bool, str]:
        clean = raw_path.strip()
        if not clean:
            return False, "路径为空"
        try:
            target = str(Path(clean).expanduser().resolve(strict=False))
        except OSError:
            target = clean
        prefix = target.rstrip("/\\") + os.sep
        with self._lock:
            self.conn.execute("DELETE FROM scan_roots WHERE path = ? OR path = ?", (target, clean))
            remaining = [
                r["path"] for r in self.conn.execute("SELECT path FROM scan_roots").fetchall()
            ]
            rows = self.conn.execute(
                "SELECT path FROM files_meta WHERE path LIKE ? OR path = ?",
                (prefix + "%", target),
            ).fetchall()
            removed = 0
            for r in rows:
                fp = r["path"]
                still_covered = any(
                    fp == rr or fp.startswith(rr.rstrip("/\\") + os.sep) for rr in remaining
                )
                if not still_covered:
                    self.conn.execute("DELETE FROM files_meta WHERE path = ?", (fp,))
                    self.conn.execute("DELETE FROM files_fts WHERE path = ?", (fp,))
                    removed += 1
            self.conn.commit()
        return True, f"已移除目录并清理 {removed} 条独占索引"

    def rescan_all_roots(
        self, extra_roots: Optional[List[Path]] = None, *, background: bool = False
    ) -> Dict[str, Any]:
        roots = [Path(item["path"]) for item in self.list_roots() if item["exists"]]
        if extra_roots:
            seen = {str(r.resolve()) for r in roots}
            for r in extra_roots:
                try:
                    rr = r.resolve()
                except OSError:
                    continue
                if rr.is_dir() and str(rr) not in seen:
                    seen.add(str(rr))
                    roots.append(rr)
        if background:
            started = self.start_phase1_background(roots, then_phase2=True)
            return {
                "started": started,
                "discovered": self._phase_status.get("total_discovered", 0),
                "updated": 0,
                "pending": self._phase_status.get("content_pending", 0),
                "elapsed_ms": 0.0,
            }
        p1 = self.phase1_scan_names(roots)
        self.start_phase2_background()
        return p1

    def _reader(self) -> sqlite3.Connection:
        rc = getattr(self._tls, "conn", None)
        if rc is None:
            rc = sqlite3.connect(str(self.db_path), timeout=5.0)
            rc.row_factory = sqlite3.Row
            rc.execute("PRAGMA query_only = ON;")
            self._tls.conn = rc
            with self._readers_lock:
                self._reader_conns.append(rc)
        return rc

    def stats(self) -> Dict[str, Any]:
        reader = self._reader()
        total = reader.execute("SELECT COUNT(*) FROM files_meta").fetchone()[0]
        unique_hashes = reader.execute(
            "SELECT COUNT(DISTINCT sha256) FROM files_meta WHERE sha256 != ''"
        ).fetchone()[0]
        by_source = {
            r["source"]: r["cnt"]
            for r in reader.execute(
                "SELECT source, COUNT(*) AS cnt FROM files_meta GROUP BY source"
            )
        }
        return {
            "total_files": total,
            "unique_hashes": unique_hashes,
            "by_source": by_source,
            "platform": platform.system(),
            **self._phase_status,
        }

    def search(
        self,
        raw_query: str,
        source_filter: str = "",
        limit: int = 20,
        dedupe: bool = True,
        cluster_versions: bool = True,
        now_ts: Optional[float] = None,
        allowed_roots_guard: Optional[Callable[[Path], bool]] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        pq = parse_natural_query(raw_query, now_ts=now_ts)

        effective_sources = list(pq.sources)
        if source_filter and source_filter != "全部" and source_filter not in effective_sources:
            effective_sources = [source_filter]

        where_clauses: List[str] = ["1=1"]
        params: List[Any] = []
        if effective_sources:
            placeholders = ",".join("?" for _ in effective_sources)
            where_clauses.append(f"m.source IN ({placeholders})")
            params.extend(effective_sources)
        if pq.exts:
            placeholders = ",".join("?" for _ in pq.exts)
            where_clauses.append(f"m.ext IN ({placeholders})")
            params.extend(pq.exts)
        if pq.since_ts is not None:
            where_clauses.append("m.mtime >= ?")
            params.append(pq.since_ts)
        if pq.until_ts is not None:
            where_clauses.append("m.mtime < ?")
            params.append(pq.until_ts)

        where_sql = " AND ".join(where_clauses)
        hits_by_path: Dict[str, FileRecord] = {}
        reader = self._reader()

        if not pq.keywords:
            rows = reader.execute(
                f"SELECT * FROM files_meta m WHERE {where_sql} ORDER BY m.mtime DESC LIMIT ?",
                (*params, limit * 3),
            ).fetchall()
            for r in rows:
                hits_by_path[r["path"]] = _row_to_record(r, [], "筛选条件命中", 1.0)
        else:
            fts_parts: List[str] = []
            for kw in pq.keywords:
                for seg in re.findall(r"[A-Za-z0-9_.\-]+|[\u4e00-\u9fff]+", kw):
                    if re.match(r"^[A-Za-z0-9_.\-]+$", seg):
                        fts_parts.append(f'"{seg.lower()}"*')
                    elif len(seg) == 1:
                        fts_parts.append(f'"{seg}"')
                    else:
                        bigrams = [f'"{seg[i:i+2]}"' for i in range(len(seg) - 1)]
                        fts_parts.append("(" + " AND ".join(bigrams) + ")")
            if fts_parts:
                fts_q = " AND ".join(fts_parts)
                rows = reader.execute(
                    f"""
                    SELECT m.*, bm25(files_fts, 4.0, 1.0, 0.5) AS rank
                    FROM files_fts f
                    JOIN files_meta m ON m.path = f.path
                    WHERE files_fts MATCH ? AND {where_sql}
                    ORDER BY rank LIMIT ?
                    """,
                    (fts_q, *params, limit * 3),
                ).fetchall()
                for r in rows:
                    via = _determine_match_via(r["name"], r["raw_content"], pq.keywords)
                    hits_by_path[r["path"]] = _row_to_record(
                        r, pq.keywords, via, round(-float(r["rank"]), 3)
                    )

            ascii_kws = [k.lower() for k in pq.keywords if re.fullmatch(r"[A-Za-z]{2,12}", k)]
            if ascii_kws:
                py_clauses = ["m.name_py LIKE ?" for _ in ascii_kws]
                py_params = [f"%{k}%" for k in ascii_kws]
                rows = reader.execute(
                    f"""
                    SELECT m.* FROM files_meta m
                    WHERE ({' AND '.join(py_clauses)}) AND {where_sql}
                    ORDER BY m.mtime DESC LIMIT ?
                    """,
                    (*py_params, *params, limit * 2),
                ).fetchall()
                for r in rows:
                    if r["path"] not in hits_by_path:
                        hits_by_path[r["path"]] = _row_to_record(
                            r, pq.keywords, "拼音首字母", 1.8
                        )

            if not pq.exts and pq.since_ts is None:
                kw_join = " ".join(pq.keywords)
                for p in _native_filename_search(kw_join, limit=8):
                    fp = Path(p)
                    if p in hits_by_path or not fp.is_file():
                        continue
                    if fp.suffix.lower() not in INDEXABLE_EXTENSIONS:
                        continue
                    if allowed_roots_guard is not None and not allowed_roots_guard(fp):
                        continue
                    src = detect_source_tag(p)
                    if effective_sources and src not in effective_sources:
                        continue
                    try:
                        st = fp.stat()
                    except OSError:
                        continue
                    hits_by_path[p] = FileRecord(
                        path=p,
                        name=fp.name,
                        source=src,
                        ext=fp.suffix.lower(),
                        size_bytes=st.st_size,
                        mtime=st.st_mtime,
                        mtime_str=datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
                        snippet="(系统原生索引秒搜命中)",
                        match_via="系统原生索引",
                        score=0.9,
                        sha256="",
                        version_stem=normalize_version_stem(fp.name),
                        duplicate_paths=[p],
                        duplicate_sources=[src],
                    )

        ranked = sorted(hits_by_path.values(), key=lambda h: (h.score, h.mtime), reverse=True)

        if dedupe:
            deduped: List[FileRecord] = []
            by_sha: Dict[str, FileRecord] = {}
            for rec in ranked:
                if rec.sha256 and rec.sha256 in by_sha:
                    keeper = by_sha[rec.sha256]
                    if rec.path not in keeper.duplicate_paths:
                        keeper.duplicate_paths.append(rec.path)
                    if rec.source not in keeper.duplicate_sources:
                        keeper.duplicate_sources.append(rec.source)
                    continue
                if rec.sha256:
                    by_sha[rec.sha256] = rec
                deduped.append(rec)
            ranked = deduped

        if cluster_versions:
            clustered: List[FileRecord] = []
            by_vstem: Dict[str, List[FileRecord]] = {}
            for rec in ranked:
                by_vstem.setdefault(rec.version_stem, []).append(rec)
            for _vstem, group in by_vstem.items():
                group_sorted = sorted(group, key=lambda x: x.mtime, reverse=True)
                head = group_sorted[0]
                if len(group_sorted) > 1:
                    head.other_versions = [
                        {
                            "path": g.path,
                            "name": g.name,
                            "source": g.source,
                            "mtime_str": g.mtime_str,
                            "size_bytes": g.size_bytes,
                        }
                        for g in group_sorted[1:]
                    ]
                clustered.append(head)
            ranked = sorted(clustered, key=lambda h: (h.score, h.mtime), reverse=True)

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "hits": [asdict(h) for h in ranked[:limit]],
            "elapsed_ms": elapsed_ms,
            "parsed_labels": pq.labels,
            "keywords": pq.keywords,
        }

    def diff_files(self, path_a: str, path_b: str) -> Dict[str, Any]:
        text_a = self._read_content(path_a)
        text_b = self._read_content(path_b)
        diff_lines = list(
            difflib.unified_diff(
                text_a.splitlines(),
                text_b.splitlines(),
                fromfile=Path(path_a).name,
                tofile=Path(path_b).name,
                lineterm="",
            )
        )
        return {
            "file_a": Path(path_a).name,
            "file_b": Path(path_b).name,
            "diff": "\n".join(diff_lines[:120]) if diff_lines else "两份文件正文完全一致。",
        }

    def _read_content(self, file_path: str) -> str:
        with self._lock:
            row = self.conn.execute(
                "SELECT raw_content FROM files_meta WHERE path = ?", (file_path,)
            ).fetchone()
        if row and row["raw_content"]:
            return row["raw_content"]
        fp = Path(file_path)
        if fp.is_file():
            text, _ = extract_text_from_file(fp)
            return text
        return ""

    def close(self) -> None:
        with self._readers_lock:
            for rc in self._reader_conns:
                try:
                    rc.close()
                except Exception:
                    pass
            self._reader_conns.clear()
        with self._lock:
            try:
                self.conn.close()
            except Exception:
                pass


def _determine_match_via(name: str, content: str, keywords: List[str]) -> str:
    name_low = name.lower()
    in_name = any(k.lower() in name_low for k in keywords)
    in_body = bool(content) and any(k.lower() in content.lower() for k in keywords)
    if in_name and in_body:
        return "文件名 + 正文"
    if in_name:
        return "文件名"
    if in_body:
        return "正文穿透"
    return "模糊匹配"


def _row_to_record(
    row: sqlite3.Row,
    keywords: List[str],
    match_via: str,
    score: float,
) -> FileRecord:
    snippet = _make_snippet(row["raw_content"], keywords)
    if not snippet:
        snippet = (
            "(旧版二进制格式，仅索引文件名)"
            if row["content_status"] == "legacy_name_only"
            else (
                "(正文后台提取中...)"
                if row["content_status"] == "pending"
                else "(文件名直接命中)"
            )
        )
    return FileRecord(
        path=row["path"],
        name=row["name"],
        source=row["source"],
        ext=row["ext"],
        size_bytes=row["size_bytes"],
        mtime=row["mtime"],
        mtime_str=datetime.fromtimestamp(row["mtime"]).strftime("%Y-%m-%d %H:%M"),
        snippet=snippet,
        match_via=match_via,
        score=score,
        sha256=row["sha256"] or "",
        version_stem=row["version_stem"],
        duplicate_paths=[row["path"]],
        duplicate_sources=[row["source"]],
        content_status=row["content_status"],
    )


def _make_snippet(content: str, keywords: List[str], window: int = 85) -> str:
    if not content:
        return ""
    low = content.lower()
    pos = -1
    klen = 0
    for kw in keywords:
        idx = low.find(kw.lower())
        if idx != -1:
            pos = idx
            klen = len(kw)
            break
    if pos == -1:
        return content[:120].replace("\n", " ")
    start = max(0, pos - 30)
    end = min(len(content), pos + klen + window)
    snip = content[start:end].replace("\n", " ").strip()
    if start > 0:
        snip = "..." + snip
    if end < len(content):
        snip = snip + "..."
    return snip


def _native_filename_search(query: str, limit: int = 8) -> List[str]:
    system = platform.system()
    if system == "Darwin" and shutil.which("mdfind"):
        try:
            proc = subprocess.run(
                ["mdfind", "-name", query],
                capture_output=True,
                text=True,
                timeout=1.2,
            )
            if proc.returncode == 0:
                return [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()][:limit]
        except Exception:
            return []
    elif system == "Windows" and shutil.which("es.exe"):
        try:
            proc = subprocess.run(
                ["es.exe", "-n", str(limit), query],
                capture_output=True,
                text=True,
                timeout=1.2,
            )
            if proc.returncode == 0:
                return [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()][:limit]
        except Exception:
            return []
    return []


def locate_file(file_path: str) -> Tuple[bool, str]:
    fp = Path(file_path)
    if not fp.exists():
        return False, "文件不存在"
    system = platform.system()
    try:
        if system == "Darwin":
            subprocess.Popen(["open", "-R", str(fp)])
            return True, "已在 Finder 中定位并选中"
        if system == "Windows":
            subprocess.Popen(["explorer", f"/select,{fp}"])
            return True, "已在资源管理器中定位并选中"
        subprocess.Popen(["xdg-open", str(fp.parent)])
        return True, "已打开所在目录"
    except Exception as exc:
        return False, str(exc)


def open_file(file_path: str) -> Tuple[bool, str]:
    fp = Path(file_path)
    if not fp.exists():
        return False, "文件不存在"
    system = platform.system()
    try:
        if system == "Darwin":
            subprocess.Popen(["open", str(fp)])
            return True, "已打开文件"
        if system == "Windows":
            os.startfile(str(fp))  # type: ignore[attr-defined]
            return True, "已打开文件"
        subprocess.Popen(["xdg-open", str(fp)])
        return True, "已打开文件"
    except Exception as exc:
        return False, str(exc)


def copy_file_to_clipboard(file_path: str) -> Tuple[bool, str]:
    fp = Path(file_path)
    if not fp.exists():
        return False, "文件不存在"
    system = platform.system()
    try:
        if system == "Darwin":
            escaped = str(fp).replace('"', '\\"')
            subprocess.run(
                ["osascript", "-e", f'set the clipboard to (POSIX file "{escaped}")'],
                check=True,
                timeout=3,
            )
            return True, "已复制文件本体！切回微信/企微直接 Cmd+V 发送"
        if system == "Windows":
            escaped = str(fp).replace("'", "''")
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", f"Set-Clipboard -Path '{escaped}'"],
                check=True,
                timeout=4,
            )
            return True, "已复制文件本体！切回微信/企微直接 Ctrl+V 发送"
        return False, "当前 Linux 环境暂不支持文件对象剪贴板，已为你提供路径"
    except Exception as exc:
        return False, f"复制失败：{exc}"
