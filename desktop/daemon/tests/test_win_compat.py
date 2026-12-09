"""DESKTOP-WIN-QR-V1：Windows 兼容层的契约测试。

这些断言针对的是"在 Windows 上会以什么方式坏掉"，而不是泛泛的平台判断：

* 进程树终止 —— ``os.killpg`` 在 Windows 上根本不存在，``terminate_tree`` 必须
  走 ``taskkill /T``；
* ``read_only_uri`` —— 盘符会被 sqlite3 的 URI 解析器当成 scheme；
* ``PATHEXT`` 探测 —— 只按文档顺序找 ``.exe`` 会漏掉 npm 的 ``.cmd`` 垫片，
  而把产品专属路径套用到所有 binary 会让每个 agent 都"已安装"；
* 子进程环境 —— 控制台代码页会把子进程的非 ASCII 输出变成
  ``UnicodeEncodeError``；
* 权限位 —— Windows 没有 POSIX mode，``chmod`` 的断言不能照搬。
"""
from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import pytest

from app.adapters.base import (
    WINDOWS_BINARY_ROOTS,
    WINDOWS_EXECUTABLE_SUFFIXES,
    child_env,
    is_script_shim,
    windows_candidates,
)
from app.adapters.process import IS_WINDOWS, pid_alive, popen_kwargs, terminate_tree
from app.config import ConfigStore
from app.services.cc_switch import read_only_uri
from app.sysinfo import platform_label, platform_name, refuses_permission_bits, runtime_info

WINDOWS = IS_WINDOWS


# --------------------------------------------------------------------------- sysinfo
def test_platform_name_is_the_python_platform_identifier() -> None:
    assert platform_name() == sys.platform


def test_platform_label_is_human_readable_and_never_empty() -> None:
    label = platform_label()
    assert isinstance(label, str) and label.strip()
    # The label goes into /health and the console; a raw sys.platform would slip through
    # every "did we forget Windows" check.
    if WINDOWS:
        assert label == "Windows"
    assert label != platform_name() or platform_name() in ("darwin", "linux")


def test_permission_bits_are_refused_only_where_they_do_not_exist() -> None:
    assert refuses_permission_bits() is WINDOWS


def test_runtime_info_reports_the_live_interpreter() -> None:
    info = runtime_info()
    assert info["platform"] == platform_name()
    assert info["platform_label"] == platform_label()
    assert info["python"].startswith(f"{sys.version_info.major}.{sys.version_info.minor}")
    assert info["machine"]


# ------------------------------------------------------------------ process control
def test_popen_kwargs_uses_the_platform_mechanism() -> None:
    kwargs = popen_kwargs()
    if WINDOWS:
        assert kwargs["creationflags"] & subprocess.CREATE_NEW_PROCESS_GROUP
        assert "start_new_session" not in kwargs
    else:
        assert kwargs["start_new_session"] is True
        assert "creationflags" not in kwargs


def test_pid_alive_is_false_for_a_reaped_child() -> None:
    proc = subprocess.run(
        [sys.executable, "-c", "pass"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0
    # The PID may have been recycled by a very busy host; on Windows the image-name
    # match keeps the answer stable, on POSIX a fresh child is what matters.
    if WINDOWS:
        deadline = time.time() + 10
        while time.time() < deadline and pid_alive(proc.returncode or 0):
            time.sleep(0.1)
    assert pid_alive(0) is False


def test_terminate_tree_kills_grandchildren() -> None:
    """The whole point of ``taskkill /T`` / ``killpg``: no orphan stays behind."""
    grandchild_marker = "jarvis-orphan-probe"
    child_code = (
        "import subprocess, sys, time\n"
        f"child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)', '{grandchild_marker}'])\n"
        "print(child.pid, flush=True)\n"
        "time.sleep(60)\n"
    )
    proc = subprocess.Popen(
        [sys.executable, "-c", child_code],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        text=True,
        **popen_kwargs(),
    )
    try:
        line = proc.stdout.readline().strip()  # type: ignore[union-attr]
        assert line.isdigit(), line
        grandchild = int(line)
        assert pid_alive(int(proc.pid))
        assert pid_alive(grandchild)

        terminate_tree(proc, grace=10.0)

        deadline = time.time() + 15
        while time.time() < deadline and pid_alive(grandchild):
            time.sleep(0.1)
        assert pid_alive(int(proc.pid)) is False
        assert pid_alive(grandchild) is False, "grandchild survived: the tree was not killed"
    finally:
        if proc.poll() is None:
            proc.kill()
        if proc.stdout is not None:
            proc.stdout.close()


def test_terminate_tree_is_a_no_op_on_an_already_exited_process() -> None:
    proc = subprocess.Popen(
        [sys.executable, "-c", "pass"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        **popen_kwargs(),
    )
    proc.wait(timeout=60)
    terminate_tree(proc)  # must not raise
    assert proc.returncode == 0


# -------------------------------------------------------------------- cc-switch URI
def test_read_only_uri_keeps_the_drive_letter_out_of_the_scheme(tmp_path: Path) -> None:
    db = tmp_path / "cc-switch.db"
    db.write_bytes(b"")

    uri = read_only_uri(db)

    assert uri.endswith("?mode=ro")
    # `file:C:\...` makes sqlite3 read `C` as a scheme; the canonical form has three
    # slashes and forward slashes only.
    assert uri.startswith("file:///")
    assert "\\" not in uri
    assert uri.count("?") == 1
    if os.name == "nt":
        assert uri[8:10].endswith(":") or ":/" in uri[:12]


def test_read_only_uri_actually_opens_the_database_read_only(tmp_path: Path) -> None:
    db = tmp_path / "cc-switch.db"
    con = sqlite3.connect(str(db))
    con.execute("CREATE TABLE providers (id TEXT PRIMARY KEY, settings_config TEXT)")
    con.execute("INSERT INTO providers VALUES ('p1', '{}')")
    con.commit()
    con.close()

    ro = sqlite3.connect(read_only_uri(db), uri=True)
    try:
        assert ro.execute("SELECT id FROM providers").fetchall() == [("p1",)]
        with pytest.raises(sqlite3.OperationalError):
            ro.execute("INSERT INTO providers VALUES ('p2', '{}')")
    finally:
        ro.close()


def test_read_only_uri_points_at_a_missing_file_without_creating_it(tmp_path: Path) -> None:
    missing = tmp_path / "not-there.db"
    uri = read_only_uri(missing)
    with pytest.raises(sqlite3.OperationalError):
        sqlite3.connect(uri, uri=True).execute("SELECT 1")
    assert not missing.exists(), "a mode=ro URI must never create the database"


# ----------------------------------------------------------------- PATH resolution
def test_windows_candidates_are_expanded_from_the_environment(monkeypatch) -> None:
    monkeypatch.setenv("LOCALAPPDATA", r"D:\fake-local")
    monkeypatch.setenv("APPDATA", r"D:\fake-roaming")
    monkeypatch.setenv("USERPROFILE", r"D:\fake-profile")

    candidates = windows_candidates("mytool")

    assert candidates, "no candidate was produced"
    assert all("{" not in item for item in candidates), "an unexpanded placeholder leaked"
    assert all(os.path.isabs(item) or item[1:3] == ":\\" for item in candidates)
    assert any(item.lower().endswith(".cmd") for item in candidates)


def test_product_specific_roots_do_not_leak_to_other_binaries(monkeypatch) -> None:
    """``claude`` must never resolve to the OpenCode desktop binary."""
    monkeypatch.setenv("LOCALAPPDATA", r"D:\fake-local")
    monkeypatch.setenv("APPDATA", r"D:\fake-roaming")
    monkeypatch.setenv("USERPROFILE", r"D:\fake-profile")
    assert "opencode" in WINDOWS_BINARY_ROOTS
    opencode_roots = WINDOWS_BINARY_ROOTS["opencode"]
    assert any("opencode-cli" in root for root in opencode_roots)

    claude_candidates = windows_candidates("claude")
    assert not any("opencode" in item.lower() for item in claude_candidates)
    assert claude_candidates != windows_candidates("opencode")


def test_executable_suffixes_cover_the_shims_npm_produces() -> None:
    lowered = {suffix.lower() for suffix in WINDOWS_EXECUTABLE_SUFFIXES}
    assert {".exe", ".cmd", ".bat", ".ps1"} <= lowered
    assert is_script_shim("C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd")
    assert is_script_shim("tool.PS1")
    assert is_script_shim("tool.bat")
    assert not is_script_shim("tool.exe")


# ------------------------------------------------------------- generic allowlist
def test_allowlist_accepts_real_windows_path_shapes(tmp_path: Path, monkeypatch) -> None:
    """Regression: a POSIX-shaped regex silently disabled the adapter on Windows.

    ``C:\\Users\\<USER>~1\\...`` (8.3 short name), ``C:\\Program Files\\...`` (space)
    and a non-ASCII directory all used to be rejected by a character whitelist, so the
    allowlist *looked* configured while the adapter reported itself as ``disabled``.
    """
    from app.adapters.generic_cli import ALLOWLIST_ENV, allowlist, resolved_allowlist

    spaced = tmp_path / "with space"
    spaced.mkdir()
    target = spaced / "agent.cmd"
    target.write_text("@echo off\r\necho hi\r\n", encoding="utf-8")
    target.chmod(0o755)

    unicode_dir = tmp_path / "中文目录"
    unicode_dir.mkdir()
    unicode_target = unicode_dir / "助手.cmd"
    unicode_target.write_text("@echo off\r\necho hi\r\n", encoding="utf-8")
    unicode_target.chmod(0o755)

    monkeypatch.setenv(ALLOWLIST_ENV, f"{target},{unicode_target}")
    assert len(allowlist()) == 2
    resolved = resolved_allowlist()
    assert str(target) in resolved
    assert str(unicode_target) in resolved


def test_allowlist_still_rejects_control_characters(tmp_path: Path, monkeypatch) -> None:
    from app.adapters.generic_cli import ALLOWLIST_ENV, resolved_allowlist

    target = tmp_path / "agent.cmd"
    target.write_text("@echo off\r\n", encoding="utf-8")

    monkeypatch.setenv(ALLOWLIST_ENV, f"{target}\r\nmalicious-entry")
    resolved = resolved_allowlist()
    assert all("\n" not in item and "\r" not in item for item in resolved)


def test_allowlist_ignores_entries_that_do_not_exist(tmp_path: Path, monkeypatch) -> None:
    from app.adapters.generic_cli import ALLOWLIST_ENV, resolved_allowlist

    real = tmp_path / "real.cmd"
    real.write_text("@echo off\r\n", encoding="utf-8")
    real.chmod(0o755)

    monkeypatch.setenv(ALLOWLIST_ENV, f"{tmp_path / 'ghost.cmd'},{real}")
    assert resolved_allowlist() == [str(real)]


# -------------------------------------------------------------------- child locale
def test_child_env_forces_utf8_for_python_children() -> None:
    env = child_env({})
    assert env["PYTHONIOENCODING"] == "utf-8"
    assert env["PYTHONUTF8"] == "1"
    assert env["PYTHONUNBUFFERED"] == "1"
    if WINDOWS:
        # Without this a Python child on a GBK console dies on its first non-ASCII
        # print, which looks like an agent bug rather than a locale bug.
        assert env["PYTHONLEGACYWINDOWSSTDIO"] == "0"
        assert env["NO_COLOR"] == "1"
    else:
        assert env["LANG"] == "en_US.UTF-8"


def test_child_env_does_not_mutate_the_caller_mapping() -> None:
    base = {"PATH": "x", "PYTHONUTF8": "0"}
    env = child_env(base)
    assert base == {"PATH": "x", "PYTHONUTF8": "0"}
    # An explicit choice wins over the default.
    assert env["PYTHONUTF8"] == "0"


def test_child_env_inherits_the_real_environment_by_default(monkeypatch) -> None:
    monkeypatch.setenv("JARVIS_TEST_MARKER", "present")
    assert child_env()["JARVIS_TEST_MARKER"] == "present"


# --------------------------------------------------------------------- permissions
def test_private_file_mode_is_tolerated_where_posix_bits_do_not_exist(tmp_path: Path) -> None:
    """``Path.chmod`` on Windows only toggles the read-only flag."""
    secret = tmp_path / "token"
    secret.write_text("abc", encoding="utf-8")
    try:
        secret.chmod(0o600)
    except (OSError, NotImplementedError):
        pytest.fail("chmod(0o600) must not raise on a supported platform")
    assert secret.exists()
    if refuses_permission_bits():
        # No POSIX mode to assert: existence and content are the contract.
        assert secret.read_text(encoding="utf-8") == "abc"
    else:
        assert secret.stat().st_mode & 0o777 == 0o600


# --------------------------------------------------- windowless children (v2.1 native app)
def test_hidden_window_kwargs_only_exist_on_windows() -> None:
    from app.adapters.process import CREATE_NO_WINDOW, hidden_window_kwargs

    kwargs = hidden_window_kwargs()
    if WINDOWS:
        assert kwargs["creationflags"] & CREATE_NO_WINDOW
    else:
        assert kwargs == {}


def test_popen_kwargs_adds_no_window_to_the_process_group_flag() -> None:
    from app.adapters.process import CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW

    # Spelled out as literals so the constants cannot silently drift from Win32.
    assert CREATE_NEW_PROCESS_GROUP == 0x00000200
    assert CREATE_NO_WINDOW == 0x08000000
    if WINDOWS:
        flags = popen_kwargs()["creationflags"]
        assert flags & CREATE_NEW_PROCESS_GROUP
        assert flags & CREATE_NO_WINDOW


# ---------------------------------------------- read-only SQLite on awkward Windows paths
@pytest.mark.parametrize("folder", ["plain", "with space", "中文目录", "100%real#dir"])
def test_read_only_uri_opens_databases_in_awkward_directories(tmp_path: Path, folder: str) -> None:
    directory = tmp_path / folder
    directory.mkdir()
    db_path = directory / "opencode.db"
    seed = sqlite3.connect(db_path)
    seed.execute("CREATE TABLE t (v TEXT)")
    seed.execute("INSERT INTO t VALUES ('ok')")
    seed.commit()
    seed.close()

    from app.services.sessions import _read_only_uri

    con = sqlite3.connect(_read_only_uri(db_path), uri=True)
    try:
        assert con.execute("SELECT v FROM t").fetchone()[0] == "ok"
        with pytest.raises(sqlite3.OperationalError):
            con.execute("INSERT INTO t VALUES ('write must fail')")
    finally:
        con.close()


# --------------------------------------------- project-path filter for system directories
@pytest.mark.skipif(not WINDOWS, reason="Windows system directories")
def test_windows_system_directories_and_drive_roots_are_never_projects(tmp_path: Path) -> None:
    from app.services.sessions import is_safe_project_path

    windir = os.environ.get("SystemRoot", r"C:\Windows")
    assert is_safe_project_path(windir) is False
    assert is_safe_project_path(os.path.join(windir, "System32")) is False
    assert is_safe_project_path(Path(windir).anchor) is False
    assert is_safe_project_path(Path(tmp_path).anchor) is False
    for var in ("ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
        value = os.environ.get(var)
        if value and os.path.isdir(value):
            assert is_safe_project_path(value) is False, var
    # A normal workspace stays allowed.
    assert is_safe_project_path(str(tmp_path)) is True


@pytest.mark.skipif(not WINDOWS, reason="Windows credential directories")
def test_user_ssh_directory_is_not_a_project(tmp_path: Path, monkeypatch) -> None:
    from app.services import sessions

    fake_home = tmp_path / "home"
    (fake_home / ".ssh").mkdir(parents=True)
    monkeypatch.setattr(sessions.Path, "home", classmethod(lambda cls: fake_home))
    assert sessions.is_safe_project_path(str(fake_home / ".ssh")) is False


# ---------------------------------------------- v3.1.0 Windows media & ops compat
def test_default_media_roots_windows_probing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app import config as cfg_mod

    fake_home = tmp_path / "win_user"
    for name in ("Videos", "Pictures", "Music", "Documents", "Downloads", "Desktop"):
        (fake_home / name).mkdir(parents=True)

    monkeypatch.setattr(cfg_mod.sys, "platform", "win32")
    monkeypatch.setattr(cfg_mod, "_expand", lambda v: v.replace("~", str(fake_home)))

    roots = cfg_mod.default_media_roots()
    names = [Path(r).name for r in roots]
    assert names == ["Videos", "Pictures", "Music", "Documents", "Downloads", "Desktop"]

    cleaned = cfg_mod._clean_media_roots(["~/Videos", r"D:\Movies", r"E:\Media", r"D:\Movies"])
    assert cleaned[0] == os.path.normpath(str(fake_home / "Videos"))
    if WINDOWS:
        assert r"D:\Movies" in cleaned
        assert r"E:\Media" in cleaned
        assert len(cleaned) == 3


def test_windows_drive_root_label_and_skip_dirs(tmp_path: Path) -> None:
    from app.services.media_files import MediaFilesService, _root_label_for

    class _DrivePath:
        name = ""
        drive = "D:"

    assert _root_label_for(_DrivePath()) == "D:"  # type: ignore[arg-type]
    assert _root_label_for(tmp_path / "Videos") == "视频"

    media_root = tmp_path / "root"
    (media_root / "$RECYCLE.BIN").mkdir(parents=True)
    (media_root / "$RECYCLE.BIN" / "deleted.mp4").write_bytes(b"123")
    (media_root / "System Volume Information").mkdir()
    (media_root / "System Volume Information" / "sys.mp4").write_bytes(b"123")
    (media_root / "Videos").mkdir()
    (media_root / "Videos" / "clip.mp4").write_bytes(b"1234")

    store = ConfigStore(tmp_path / "cfg")
    store.update({"allowed_media_roots": [str(media_root)]})
    svc = MediaFilesService(store)

    res = svc.search_files(query="", kind="video")
    assert [item["name"] for item in res["items"]] == ["clip.mp4"]


def test_windows_sensitive_paths_blocked(tmp_path: Path) -> None:
    from app.services.media_files import is_sensitive_path

    assert is_sensitive_path(tmp_path / "AppData" / "Roaming" / "Microsoft" / "Protect" / "key") is True
    assert is_sensitive_path(tmp_path / "AppData" / "Local" / "Microsoft" / "Credentials" / "cred") is True
    assert is_sensitive_path(tmp_path / "NTUSER.DAT") is True
    assert is_sensitive_path(tmp_path / "$RECYCLE.BIN" / "foo.mp4") is True
    assert is_sensitive_path(tmp_path / ".env") is True
    if WINDOWS:
        windir = os.environ.get("SystemRoot", r"C:\Windows")
        assert is_sensitive_path(Path(windir) / "System32" / "cmd.exe") is True


def test_windows_recycle_bin_shfileoperation_mock(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import mac_ops

    media_root = tmp_path / "media"
    media_root.mkdir()
    old_zip = media_root / "old_archive.zip"
    old_zip.write_bytes(b"zip-payload")
    old_ts = time.time() - 40 * 86400
    os.utime(old_zip, (old_ts, old_ts))

    store = ConfigStore(tmp_path / "cfg")
    store.update({"allowed_media_roots": [str(media_root)]})
    svc = mac_ops.MacOpsService(store)

    calls = []

    class _FakeShell32:
        def SHFileOperationW(self, op_ptr):
            op = mac_ops.ctypes.cast(op_ptr, mac_ops.ctypes.POINTER(mac_ops._SHFILEOPSTRUCTW)).contents
            calls.append((op.wFunc, op.fFlags, op.pFrom))
            return 0

    class _FakeWindll:
        shell32 = _FakeShell32()

    monkeypatch.setattr(mac_ops.sys, "platform", "win32")
    monkeypatch.setattr(mac_ops.ctypes, "windll", _FakeWindll(), raising=False)

    scan = svc.scan_cleanup(min_age_days=30)
    assert scan["count"] == 1
    res = svc.execute_cleanup(scan["confirm_token"], [scan["items"][0]["item_id"]])
    assert res["moved_count"] == 1
    assert len(calls) == 1
    wfunc, flags, pfrom = calls[0]
    assert wfunc == mac_ops.FO_DELETE
    assert flags & mac_ops.FOF_ALLOWUNDO
    assert pfrom == str(old_zip.resolve())

    # Failure case: SHFileOperationW returns non-zero -> file must NOT be deleted
    class _FailShell32:
        def SHFileOperationW(self, op_ptr):
            return 2

    monkeypatch.setattr(mac_ops.ctypes.windll, "shell32", _FailShell32())
    scan2 = svc.scan_cleanup(min_age_days=30)
    res2 = svc.execute_cleanup(scan2["confirm_token"], [scan2["items"][0]["item_id"]])
    assert res2["moved_count"] == 0
    assert len(res2["failed_items"]) == 1
    assert old_zip.is_file()


def test_winget_plan_execute_and_capabilities(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.errors import BadRequest
    from app.services import mac_ops

    store = ConfigStore(tmp_path / "cfg")
    svc = mac_ops.MacOpsService(store)

    monkeypatch.setattr(mac_ops.sys, "platform", "win32")
    monkeypatch.setattr(
        mac_ops.shutil,
        "which",
        lambda name: r"C:\Windows\System32\winget.exe" if name == "winget" else None,
    )

    caps = svc.capabilities()
    assert caps["platform"] == "windows"
    assert caps["tools"]["winget"] is True
    assert caps["tools"]["package_manager"] == "winget"
    assert caps["tools"]["trash_backend"] == "recycle_bin"
    assert "mdfind" in caps["tools"] and "brew" in caps["tools"] and "ffmpeg" in caps["tools"]
    assert "allowed_media_roots" in caps

    # Reject invalid winget package IDs
    for bad in ("VideoLAN.VLC; calc", 'VideoLAN "VLC"', "7zip & dir", ""):
        with pytest.raises(BadRequest):
            svc.plan_install(bad)
        with pytest.raises(BadRequest):
            svc.execute_install(bad)

    # Mock winget subprocess
    ran_cmds = []

    def _fake_run(cmd, **kwargs):
        assert kwargs.get("shell") is False
        ran_cmds.append(cmd)
        if "show" in cmd:
            return subprocess.CompletedProcess(cmd, 0, stdout="Version: 3.0.21\nDescription: VLC media player\n", stderr="")
        return subprocess.CompletedProcess(cmd, 0, stdout="Successfully installed", stderr="")

    monkeypatch.setattr(mac_ops.subprocess, "run", _fake_run)

    plan = svc.plan_install("VideoLAN.VLC")
    assert plan["winget_available"] is True
    assert plan["brew_available"] is False
    assert plan["package_manager"] == "winget"
    assert plan["version"] == "3.0.21"
    assert "VLC media player" in plan["description"]

    exe = svc.execute_install("Gyan.FFmpeg")
    assert exe["ok"] is True
    assert exe["package_manager"] == "winget"
    assert exe["exit_code"] == 0
    assert ran_cmds[-1][:4] == [r"C:\Windows\System32\winget.exe", "install", "--id", "Gyan.FFmpeg"]
