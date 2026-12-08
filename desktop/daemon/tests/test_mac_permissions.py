"""Unit tests for macOS permissions guide state machine and URI whitelist."""
from __future__ import annotations

from pathlib import Path
from typing import List

from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.container import DesktopApp
from app.main import create_app
from app.services.mac_permissions import ALLOWED_PANE_URIS, MacPermissionsService


def test_restart_resume_and_upgrade_retrigger(tmp_path: Path) -> None:
    store = ConfigStore(tmp_path / "home")
    launched: List[List[str]] = []

    svc = MacPermissionsService(
        store,
        platform_override="darwin",
        build_id_override="3.0.0-buildA",
        open_runner=lambda cmd: launched.append(cmd),
        accessibility_probe=lambda: False,
        disk_probe=lambda: "missing",
    )

    # 1. Fresh install with missing permissions triggers guide
    s1 = svc.status()
    assert s1["is_macos"] is True
    assert s1["should_show_guide"] is True
    assert s1["resumed_after_restart"] is False

    # 2. Opening a pane sets in_progress=True and runs ["open", uri]
    res_open = svc.open_pane(permission_id="full_disk")
    assert res_open["in_progress"] is True
    assert launched == [["open", ALLOWED_PANE_URIS["full_disk"]]]

    # 3. Simulated app restart with same store: resumed_after_restart=True & should_show_guide=True
    store_restarted = ConfigStore(tmp_path / "home")
    svc_restarted = MacPermissionsService(
        store_restarted,
        platform_override="darwin",
        build_id_override="3.0.0-buildA",
        accessibility_probe=lambda: True,
        disk_probe=lambda: "granted",
    )
    s2 = svc_restarted.status()
    assert s2["resumed_after_restart"] is True
    assert s2["should_show_guide"] is True

    # 4. Completing clears in_progress and records build_id
    s3 = svc_restarted.complete()
    assert s3["resumed_after_restart"] is False
    assert s3["should_show_guide"] is False

    # 5. Upgraded build_id with missing permission retriggers guide
    svc_upgraded = MacPermissionsService(
        store_restarted,
        platform_override="darwin",
        build_id_override="3.0.1-buildB",
        accessibility_probe=lambda: False,
        disk_probe=lambda: "granted",
    )
    s4 = svc_upgraded.status()
    assert s4["should_show_guide"] is True
    assert s4["resumed_after_restart"] is False


def test_non_macos_skips_guide(tmp_path: Path) -> None:
    store = ConfigStore(tmp_path / "home")
    svc = MacPermissionsService(store, platform_override="win32")
    st = svc.status()
    assert st["is_macos"] is False
    assert st["should_show_guide"] is False
    assert st["items"] == []


def test_api_uri_whitelist_and_tier3_console_only(tmp_path: Path) -> None:
    store = ConfigStore(tmp_path / "home")
    desktop = DesktopApp(store)
    desktop.mac_permissions = MacPermissionsService(
        store,
        platform_override="darwin",
        build_id_override="3.0.0-test",
        open_runner=lambda _: None,
        accessibility_probe=lambda: False,
        disk_probe=lambda: "granted",
    )
    app = create_app(store, desktop=desktop)
    console_auth = {"Authorization": f"Bearer {store.config.api_token}"}

    # Mint a Tier-2 phone device token
    device_token = desktop.devices.pair("phone-1", "test-phone", "ios")["token"]
    device_auth = {"Authorization": f"Bearer {device_token}"}

    with TestClient(app) as client:
        # Device token must be rejected with 403 (Tier 3 console-only)
        r_dev = client.get("/api/v1/permissions/status", headers=device_auth)
        assert r_dev.status_code == 403

        # Console token succeeds
        r_ok = client.get("/api/v1/permissions/status", headers=console_auth)
        assert r_ok.status_code == 200
        assert r_ok.json()["should_show_guide"] is True

        # Non-whitelisted URIs rejected with 400
        for bad_uri in (
            "file:///etc/passwd",
            "x-apple.systempreferences:evil;rm -rf /",
            "https://example.com",
        ):
            r_bad = client.post(
                "/api/v1/permissions/open-pane",
                headers=console_auth,
                json={"uri": bad_uri},
            )
            assert r_bad.status_code == 400
            assert r_bad.json()["error"]["code"] == "invalid_uri"
