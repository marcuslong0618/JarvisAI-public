"""Unit tests for Mac file search, HTTP 206 streaming, and controlled Mac ops."""
from __future__ import annotations

import builtins
import os
import sys
import time
from pathlib import Path
from typing import Dict

import pytest
from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.main import create_app
from app.services.jai_chat import TOOL_PERMISSIONS


@pytest.fixture()
def media_env(tmp_path: Path):
    home = tmp_path / "home"
    media_root = tmp_path / "media_root"
    outside_dir = tmp_path / "outside"
    trash_dir = tmp_path / "trash"
    media_root.mkdir(parents=True)
    outside_dir.mkdir(parents=True)
    trash_dir.mkdir(parents=True)

    # Create sample files inside authorized root
    video_file = media_root / "demo_clip.mp4"
    video_file.write_bytes(bytes(range(256)) * 16)  # 4096 bytes

    doc_file = media_root / "notes.md"
    doc_file.write_text("# Jarvis Notes\n" + ("hello " * 50), encoding="utf-8")

    old_dmg = media_root / "old_installer.dmg"
    old_dmg.write_bytes(b"dmg-payload-1234")
    old_ts = time.time() - 40 * 86400
    os.utime(old_dmg, (old_ts, old_ts))

    # Outside sentinel + symlink escape
    secret = outside_dir / "secret.txt"
    secret.write_text("TOP_SECRET", encoding="utf-8")
    escape_link = media_root / "escape.mp4"
    escape_link.symlink_to(secret)

    store = ConfigStore(home)
    store.update({"allowed_media_roots": [str(media_root)]})
    app = create_app(store)
    with TestClient(app) as client:
        yield {
            "client": client,
            "auth": {"Authorization": f"Bearer {store.config.api_token}"},
            "app": app,
            "media_root": media_root,
            "outside_dir": outside_dir,
            "trash_dir": trash_dir,
            "video_file": video_file,
            "doc_file": doc_file,
            "old_dmg": old_dmg,
            "escape_link": escape_link,
        }


def test_path_traversal_symlink_escape_and_sensitive_dirs_rejected(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]
    media_root: Path = media_env["media_root"]

    # 1. .. traversal
    r1 = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"path": f"{media_root}/../outside/secret.txt"},
    )
    assert r1.status_code == 403

    # 2. symlink escape
    r2 = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"path": str(media_env["escape_link"])},
    )
    assert r2.status_code == 403

    # 3. sensitive ~/.ssh
    r3 = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"path": "~/.ssh/id_rsa"},
    )
    assert r3.status_code == 403


def test_search_and_http_206_range_streaming_and_preview(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]

    sr = client.get("/api/v1/files/search", headers=auth, params={"q": "demo", "kind": "video"})
    assert sr.status_code == 200
    data = sr.json()
    assert data["count"] >= 1
    item = data["items"][0]
    assert item["name"] == "demo_clip.mp4"
    assert item["can_direct_play"] is True

    # Issue stream token
    tr = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"file_id": item["file_id"]},
    )
    assert tr.status_code == 200
    tok = tr.json()
    stream_url = tok["stream_url"]

    # Tier 1 public stream with Range: bytes=0-1023 -> 206 Partial Content
    r206 = client.get(stream_url, headers={"Range": "bytes=0-1023"})
    assert r206.status_code == 206
    assert r206.headers.get("accept-ranges") == "bytes"
    assert r206.headers.get("content-length") == "1024"
    assert r206.headers.get("content-range") == "bytes 0-1023/4096"
    assert len(r206.content) == 1024

    # Text preview
    doc_tok = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"path": str(media_env["doc_file"])},
    ).json()
    prev = client.get(doc_tok["preview_url"])
    assert prev.status_code == 200
    assert prev.json()["kind"] == "text"
    assert "Jarvis Notes" in prev.json()["content"]


def test_expired_stream_token_returns_410(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    desktop = media_env["app"].state.desktop
    tok = desktop.media_files.issue_stream_token(
        path=str(media_env["video_file"]),
        ttl_seconds=1,
    )
    # Expire it deterministically
    rec = desktop.media_files._tokens[tok["stream_token"]]
    rec.expires_at = time.time() - 5
    resp = client.get(tok["stream_url"])
    assert resp.status_code == 410


def test_hls_without_ffmpeg_gracefully_returns_501(media_env: Dict, monkeypatch: pytest.MonkeyPatch) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]
    tok = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"path": str(media_env["video_file"])},
    ).json()
    monkeypatch.setattr("app.services.media_files.shutil.which", lambda _: None)
    resp = client.get(f"/api/v1/files/hls/{tok['stream_token']}/index.m3u8")
    assert resp.status_code == 501
    assert resp.json()["error"]["code"] == "ffmpeg_unavailable"


def test_cleanup_scan_and_trash_move_without_hard_delete(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]
    desktop = media_env["app"].state.desktop

    scan_resp = client.post("/api/v1/ops/cleanup/scan", headers=auth, json={"min_age_days": 30})
    assert scan_resp.status_code == 200
    scan = scan_resp.json()
    assert scan["count"] == 1
    assert scan["items"][0]["name"] == "old_installer.dmg"

    # Execute into isolated test trash_dir
    exec_res = desktop.mac_ops.execute_cleanup(
        scan["confirm_token"],
        [scan["items"][0]["item_id"]],
        trash_dir=media_env["trash_dir"],
    )
    assert exec_res["moved_count"] == 1
    assert exec_res["trash_mode"] is True
    assert not media_env["old_dmg"].exists()
    assert (media_env["trash_dir"] / "old_installer.dmg").is_file()


def test_download_ssrf_and_malicious_brew_package_rejected(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]

    # SSRF loopback blocked
    dl = client.post(
        "/api/v1/ops/downloads",
        headers=auth,
        json={"url": "http://127.0.0.1:7890/api/v1/health"},
    )
    assert dl.status_code == 400
    assert dl.json()["error"]["code"] == "ssrf_blocked"

    # Malicious brew package names rejected
    for bad_pkg in ("wget; rm -rf /", "| cat /etc/passwd", "../evil"):
        p_resp = client.post("/api/v1/ops/install/plan", headers=auth, json={"package": bad_pkg})
        assert p_resp.status_code == 400
        e_resp = client.post("/api/v1/ops/install/execute", headers=auth, json={"package": bad_pkg})
        assert e_resp.status_code == 400


def test_desktop_jai_tool_permissions_hardcoded() -> None:
    assert TOOL_PERMISSIONS["file_search"] == "L0"
    assert TOOL_PERMISSIONS["cleanup_scan"] == "L0"
    assert TOOL_PERMISSIONS["download_file"] == "L2"
    assert TOOL_PERMISSIONS["cleanup_execute"] == "L3"
    assert TOOL_PERMISSIONS["install_software"] == "L3"


def test_unreadable_file_returns_clear_403_and_readable_false(
    media_env: Dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]
    locked = media_env["media_root"] / "locked_ntfs.mp4"
    locked.write_bytes(b"0123456789")
    locked.chmod(0o000)
    if sys.platform == "win32":
        real_access = os.access
        real_open = builtins.open
        locked_str = str(locked.resolve())

        def _fake_access(path, mode, *args, **kwargs):
            if str(Path(path).resolve(strict=False)) == locked_str:
                return False
            return real_access(path, mode, *args, **kwargs)

        def _fake_open(file, *args, **kwargs):
            if isinstance(file, (str, os.PathLike)) and str(Path(file).resolve(strict=False)) == locked_str:
                raise PermissionError("simulated NTFS ACL denial")
            return real_open(file, *args, **kwargs)

        monkeypatch.setattr(os, "access", _fake_access)
        monkeypatch.setattr(builtins, "open", _fake_open)
    try:
        sr = client.get("/api/v1/files/search", headers=auth, params={"q": "locked_ntfs", "kind": "video"})
        assert sr.status_code == 200
        item = sr.json()["items"][0]
        assert item["readable"] is False

        tok = client.post(
            "/api/v1/files/stream-token",
            headers=auth,
            json={"file_id": item["file_id"]},
        ).json()
        r_stream = client.get(tok["stream_url"], headers={"Range": "bytes=0-3"})
        assert r_stream.status_code == 403
        assert r_stream.json()["error"]["code"] == "file_permission_denied"
    finally:
        locked.chmod(0o644)


def test_browse_directory_and_filename_stream_url_and_4h_ttl(media_env: Dict) -> None:
    client: TestClient = media_env["client"]
    auth = media_env["auth"]
    media_root: Path = media_env["media_root"]

    sub_dir = media_root / "movies"
    sub_dir.mkdir()
    sub_vid = sub_dir / "ep01.mp4"
    sub_vid.write_bytes(b"ABCD" * 512)

    # Symlink dir escape inside media_root
    dir_escape = media_root / "bad_link_dir"
    dir_escape.symlink_to(media_env["outside_dir"])

    # 1. Roots list
    r_roots = client.get("/api/v1/files/browse", headers=auth)
    assert r_roots.status_code == 200
    assert r_roots.json()["mode"] == "roots"
    root_id = r_roots.json()["roots"][0]["root_id"]

    # 2. Browse root & subdirectory
    r_dir = client.get(
        "/api/v1/files/browse",
        headers=auth,
        params={"root_id": root_id, "path": "movies", "kind": "video", "sort": "name"},
    )
    assert r_dir.status_code == 200
    body = r_dir.json()
    assert body["mode"] == "directory"
    assert len(body["files"]) == 1
    assert body["files"][0]["name"] == "ep01.mp4"

    # 3. Path traversal in browse rejected with 403
    r_trav = client.get(
        "/api/v1/files/browse",
        headers=auth,
        params={"root_id": root_id, "path": "../outside"},
    )
    assert r_trav.status_code == 403

    # 4. Symlink escape directory rejected with 403
    r_sym_dir = client.get(
        "/api/v1/files/browse",
        headers=auth,
        params={"root_id": root_id, "path": "bad_link_dir"},
    )
    assert r_sym_dir.status_code == 403

    # 5. Stream token includes filename suffix and 206 works with /stream/{token}/{filename}
    tok = client.post(
        "/api/v1/files/stream-token",
        headers=auth,
        json={"file_id": body["files"][0]["file_id"]},
    ).json()
    assert tok["stream_url"].endswith("/ep01.mp4")
    r_206 = client.get(tok["stream_url"], headers={"Range": "bytes=0-127"})
    assert r_206.status_code == 206
    assert r_206.headers.get("content-length") == "128"

    # 6. TTL is ~4 hours
    rec = media_env["app"].state.desktop.media_files._tokens[tok["stream_token"]]
    assert rec.expires_at - time.time() > 3.5 * 3600
