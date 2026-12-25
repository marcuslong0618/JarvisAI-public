"""Offline unit tests for JarvisAI v3.2.1 Fast File Search V2."""
from __future__ import annotations

import asyncio
import html
import os
import shutil
import sqlite3
import time
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Dict, List

import pytest
from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.main import create_app
from app.services.fast_search_index import (
    FastSearchEngineV2,
    INDEXABLE_EXTENSIONS,
    parse_natural_query,
    pinyin_initials,
)


def _write_docx(target: Path, paragraphs: List[str]) -> None:
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    body = "".join(f"<w:p><w:r><w:t>{html.escape(p)}</w:t></w:r></w:p>" for p in paragraphs)
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)


def _write_xlsx(target: Path, strings: List[str]) -> None:
    shared_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + "".join(f"<si><t>{html.escape(s)}</t></si>" for s in strings)
        + "</sst>"
    )
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData>'
        "</worksheet>"
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/sharedStrings.xml", shared_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


def test_whitelist_blacklist_and_stale_purge(tmp_path: Path) -> None:
    root = tmp_path / "WXWork"
    cache_file_dir = root / "Cache" / "File" / "2026-12"
    cache_file_dir.mkdir(parents=True)

    # Real received documents under WXWork\Cache\File\ must be indexed
    doc = cache_file_dir / "华东区报价单.docx"
    _write_docx(doc, ["华东区单价 1980 元"])
    xlsx = cache_file_dir / "季度预算.xlsx"
    _write_xlsx(xlsx, ["市场部预算 50000"])

    # Code / logs / binaries must be excluded
    (cache_file_dir / "script.py").write_text("print(1980)", encoding="utf-8")
    (cache_file_dir / "app.log").write_text("1980 error", encoding="utf-8")
    (cache_file_dir / "config.json").write_text('{"price": 1980}', encoding="utf-8")
    (cache_file_dir / "tool.exe").write_bytes(b"MZ")

    # Blacklisted internal runtime directories must be skipped
    for bad_dir in ("WeComAgent", "qtCef", "leveldb", "Local Storage", "Code Cache", ".ssh"):
        d = root / bad_dir
        d.mkdir(parents=True, exist_ok=True)
        (d / "internal.txt").write_text("1980 secret", encoding="utf-8")

    db_path = tmp_path / "fast_search.db"
    # Seed stale junk rows in DB before engine init to verify auto-purge
    raw_conn = sqlite3.connect(str(db_path))
    raw_conn.executescript(
        """
        CREATE TABLE files_meta (
            path TEXT PRIMARY KEY, name TEXT, name_py TEXT, source TEXT, ext TEXT,
            size_bytes INTEGER, mtime REAL, sha256 TEXT DEFAULT '',
            version_stem TEXT, content_status TEXT DEFAULT 'ok', raw_content TEXT DEFAULT ''
        );
        CREATE VIRTUAL TABLE files_fts USING fts5(path UNINDEXED, name_tokens, content_tokens, source_tag, tokenize='unicode61');
        """
    )
    stale_py = str(cache_file_dir / "old_code.py")
    stale_qt = str(root / "qtCef" / "old.txt")
    raw_conn.execute(
        "INSERT INTO files_meta (path, name, name_py, source, ext, size_bytes, mtime, version_stem) VALUES (?, 'old_code.py', 'oc', '企微', '.py', 10, 1.0, 'old_code')",
        (stale_py,),
    )
    raw_conn.execute(
        "INSERT INTO files_meta (path, name, name_py, source, ext, size_bytes, mtime, version_stem) VALUES (?, 'old.txt', 'o', '企微', '.txt', 10, 1.0, 'old')",
        (stale_qt,),
    )
    raw_conn.commit()
    raw_conn.close()

    engine = FastSearchEngineV2(db_path)
    try:
        # Stale junk rows were purged on init
        assert engine.stats()["total_files"] == 0

        res = engine.phase1_scan_names([root])
        assert res["discovered"] == 2
        engine.phase2_extract_contents(workers=2)

        names = {
            r["name"]
            for r in engine.conn.execute("SELECT name FROM files_meta").fetchall()
        }
        assert names == {"华东区报价单.docx", "季度预算.xlsx"}
        assert ".py" not in INDEXABLE_EXTENSIONS
        assert ".log" not in INDEXABLE_EXTENSIONS
    finally:
        engine.close()


def test_chinese_2gram_fts_pinyin_dedupe_and_versions(tmp_path: Path) -> None:
    wxwork = tmp_path / "WXWork" / "2026-12"
    wechat = tmp_path / "WeChat Files" / "FileStorage"
    desktop = tmp_path / "Desktop"
    for d in (wxwork, wechat, desktop):
        d.mkdir(parents=True)

    now = time.time()
    v2_wx = wxwork / "2026Q4华东区报价单_v2_最终版.docx"
    _write_docx(v2_wx, ["2026Q4华东区报价单", "单价下调至 1980 元/年。"])
    os.utime(v2_wx, (now - 3600, now - 3600))

    # Exact duplicate in WeChat (same size & SHA-256)
    v2_wc = wechat / "2026Q4华东区报价单_v2_最终版(1).docx"
    shutil.copy2(v2_wx, v2_wc)
    os.utime(v2_wc, (now - 7200, now - 7200))

    # Older v1 on Desktop (different size & content)
    v1_dt = desktop / "2026Q4华东区报价单_v1_初稿.docx"
    _write_docx(v1_dt, ["2026Q4华东区报价单初稿", "单价暂定 2400 元/年。"])
    os.utime(v1_dt, (now - 86400 * 3, now - 86400 * 3))

    assert "bjd" in pinyin_initials("华东区报价单")
    assert "hdq" in pinyin_initials("华东区报价单")

    engine = FastSearchEngineV2(tmp_path / "fast_search.db")
    try:
        engine.register_initial_roots([wxwork.parent, wechat.parent, desktop])
        engine.phase1_scan_names([wxwork.parent, wechat.parent, desktop])
        engine.phase2_extract_contents(workers=2, commit_every=25)

        # Verify independent read-only reader connection
        assert engine._reader().execute("PRAGMA query_only").fetchone()[0] == 1

        # Chinese 2-gram body penetration
        r_body = engine.search("1980", dedupe=True, cluster_versions=True)
        assert len(r_body["hits"]) == 1
        hit = r_body["hits"][0]
        assert hit["match_via"] == "正文穿透"
        assert set(hit["duplicate_sources"]) == {"企微", "微信"}
        assert len(hit["duplicate_paths"]) == 2

        # Pinyin initials
        r_py = engine.search("bjd", dedupe=True, cluster_versions=True)
        assert len(r_py["hits"]) == 1
        assert r_py["hits"][0]["match_via"] == "拼音首字母"

        # Version clustering
        r_ver = engine.search("华东区", dedupe=True, cluster_versions=True)
        assert len(r_ver["hits"]) == 1
        assert len(r_ver["hits"][0]["other_versions"]) == 1
        assert "v1_初稿" in r_ver["hits"][0]["other_versions"][0]["name"]

        # Diff between v1 and v2
        diff = engine.diff_files(str(v1_dt), str(v2_wx))
        assert "-单价暂定 2400 元/年。" in diff["diff"]
        assert "+单价下调至 1980 元/年。" in diff["diff"]

        # Lone UTF-16 surrogate in file content does not crash SQLite phase2 flush
        bad_txt = desktop / "surrogate_test.txt"
        bad_txt.write_bytes(b"hello \xed\xa0\xbd world")  # raw UTF-8 encoded lone surrogate bytes
        engine.phase1_scan_names([desktop])
        p2_sur = engine.phase2_extract_contents(workers=1)
        assert p2_sur["processed"] >= 1
    finally:
        engine.close()


def test_natural_query_parser() -> None:
    anchor = datetime(2026, 12, 25, 14, 0, 0).timestamp()
    pq1 = parse_natural_query("今天 企微 报价单 excel", now_ts=anchor)
    assert pq1.sources == ["企微"]
    assert pq1.exts == [".xlsx", ".xls", ".csv"]
    assert pq1.keywords == ["报价单"]
    assert pq1.since_ts is not None
    assert "今天" in pq1.labels

    pq2 = parse_natural_query("近7天 微信 pdf", now_ts=anchor)
    assert pq2.sources == ["微信"]
    assert pq2.exts == [".pdf"]
    assert pq2.since_ts is not None
    assert "近7天" in pq2.labels


def test_files_api_roots_actions_diff_and_security(tmp_path: Path) -> None:
    home = tmp_path / "home"
    media_root = tmp_path / "WXWork" / "Cache" / "File"
    extra_root = tmp_path / "extra_docs"
    outside = tmp_path / "outside"
    media_root.mkdir(parents=True)
    extra_root.mkdir(parents=True)
    outside.mkdir(parents=True)

    f1 = media_root / "项目方案_v1_初稿.docx"
    f2 = media_root / "项目方案_v2_最终版.docx"
    _write_docx(f1, ["旧版目标 100"])
    _write_docx(f2, ["新版目标 200"])
    os.utime(f1, (time.time() - 3600, time.time() - 3600))

    extra_doc = extra_root / "外接合同.md"
    extra_doc.write_text("# 外接合同\n金额 8899\n", encoding="utf-8")

    secret = outside / "secret.txt"
    secret.write_text("TOP_SECRET", encoding="utf-8")

    store = ConfigStore(home)
    store.update({"allowed_media_roots": [str(media_root)]})
    app = create_app(store)
    auth = {"Authorization": f"Bearer {store.config.api_token}"}

    with TestClient(app) as client:
        # Search returns V2 fields + backward-compatible fields
        sr = client.get("/api/v1/files/search", headers=auth, params={"q": "项目方案"})
        assert sr.status_code == 200
        body = sr.json()
        assert body["count"] == 1
        assert "elapsed_ms" in body
        assert body["hits"][0]["source"] == "企微"
        assert len(body["hits"][0]["other_versions"]) == 1

        # Add custom root, search it, then remove it and confirm cleanup
        add_res = client.post("/api/v1/files/roots/add", headers=auth, json={"path": str(extra_root)})
        assert add_res.status_code == 200
        sr2 = client.get("/api/v1/files/search", headers=auth, params={"q": "外接合同"})
        assert sr2.status_code == 200
        assert sr2.json()["count"] == 1

        rm_res = client.post("/api/v1/files/roots/remove", headers=auth, json={"path": str(extra_root)})
        assert rm_res.status_code == 200
        assert "清理 1 条独占索引" in rm_res.json()["message"]

        # Index status & rescan
        st_res = client.get("/api/v1/files/index-status", headers=auth)
        assert st_res.status_code == 200
        assert "total_files" in st_res.json()

        rs_res = client.post("/api/v1/files/roots/rescan", headers=auth)
        assert rs_res.status_code == 200
        assert rs_res.json()["ok"] is True

        # Diff authorized versions
        diff_res = client.get(
            "/api/v1/files/diff",
            headers=auth,
            params={"a": str(f1), "b": str(f2)},
        )
        assert diff_res.status_code == 200
        assert "+新版目标 200" in diff_res.json()["diff"]

        # Sensitive & out-of-bounds paths rejected with 403
        for endpoint, payload in (
            ("/api/v1/files/roots/add", {"path": "~/.ssh"}),
            ("/api/v1/files/roots/add", {"path": f"{media_root}/../outside"}),
            ("/api/v1/files/locate", {"path": str(secret)}),
            ("/api/v1/files/open", {"path": "~/.ssh/id_rsa"}),
            ("/api/v1/files/copy", {"path": f"{media_root}/../../outside/secret.txt"}),
        ):
            r = client.post(endpoint, headers=auth, json=payload)
            assert r.status_code == 403

        r_diff_bad = client.get(
            "/api/v1/files/diff",
            headers=auth,
            params={"a": str(f1), "b": str(secret)},
        )
        assert r_diff_bad.status_code == 403

        # JAI chat file_search tool passes through V2 fields
        jai_res: Dict = asyncio.run(
            app.state.desktop.jai_chat.execute_tool(
                "file_search",
                {"query": "项目方案", "kind": "doc", "limit": 5},
            )
        )
        assert jai_res["count"] == 1
        assert jai_res["items"][0]["source"] == "企微"
        assert "match_via" in jai_res["items"][0]
        assert "snippet" in jai_res["items"][0]
        assert len(jai_res["items"][0]["other_versions"]) == 1
