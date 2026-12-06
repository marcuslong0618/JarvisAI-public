"""Tests for project pinning, hiding, visibility filtering, and git diff summary."""
from __future__ import annotations

import subprocess
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.main import create_app


def test_project_pin_hide_and_git_diff(tmp_path: Path) -> None:
    home = tmp_path / "home"
    ws1 = tmp_path / "alpha"
    ws2 = tmp_path / "beta"
    ws1.mkdir()
    ws2.mkdir()
    (ws1 / "README.md").write_text("# alpha\n", encoding="utf-8")
    (ws2 / "README.md").write_text("# beta\n", encoding="utf-8")

    # 初始化 ws1 为 git 仓库并制造工作区变更
    subprocess.run(["git", "init"], cwd=str(ws1), check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=str(ws1), check=True)
    subprocess.run(["git", "config", "user.name", "Tester"], cwd=str(ws1), check=True)
    subprocess.run(["git", "add", "README.md"], cwd=str(ws1), check=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=str(ws1), check=True, capture_output=True)
    (ws1 / "README.md").write_text("# alpha modified\n", encoding="utf-8")

    store = ConfigStore(home)
    store.update(
        {
            "allowed_workspaces": [
                {"id": "alpha", "name": "Alpha", "path": str(ws1), "default_agent": "opencode"},
                {"id": "beta", "name": "Beta", "path": str(ws2), "default_agent": "opencode"},
            ]
        }
    )
    app = create_app(store)
    headers = {"Authorization": f"Bearer {store.config.api_token}"}

    with TestClient(app) as client:
        # 1. 置顶 beta
        r_pin = client.put("/api/v1/bridge/projects/beta/visibility", headers=headers, json={"pinned": True})
        assert r_pin.status_code == 200
        assert r_pin.json()["pinned"] is True

        listed = client.get("/api/v1/bridge/projects", headers=headers).json()
        ids = [p["project_id"] for p in listed["projects"]]
        assert ids[0] == "beta"

        # 2. 隐藏 beta，默认列表过滤掉
        r_hide = client.put("/api/v1/bridge/projects/beta/visibility", headers=headers, json={"hidden": True})
        assert r_hide.status_code == 200
        listed_filtered = client.get("/api/v1/bridge/projects", headers=headers).json()
        assert "beta" not in [p["project_id"] for p in listed_filtered["projects"]]
        assert listed_filtered["hidden_count"] >= 1

        # 3. include_hidden=true 可见
        listed_all = client.get("/api/v1/bridge/projects?include_hidden=true", headers=headers).json()
        assert "beta" in [p["project_id"] for p in listed_all["projects"]]

        # 4. git-diff 摘要（ws1 为 git 仓库，ws2 非 git 仓库）
        diff1 = client.get("/api/v1/bridge/projects/alpha/git-diff", headers=headers).json()
        assert diff1["is_git_repo"] is True
        assert "README.md" in diff1["diff_stat"]

        diff2 = client.get("/api/v1/bridge/projects/beta/git-diff", headers=headers).json()
        assert diff2["is_git_repo"] is False
