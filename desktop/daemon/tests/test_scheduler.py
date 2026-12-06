"""Tests for background scheduler, morning briefing, and SQLite online JME backup."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.container import DesktopApp
from app.main import create_app


def test_scheduler_briefing_and_sqlite_backup_retention(tmp_path: Path) -> None:
    home = tmp_path / "home"
    store = ConfigStore(home)
    desktop = DesktopApp(store)

    # 写入一条 JME 记忆以便晨报汇总与热备验证
    desktop.jme_store.create(
        {
            "memory_type": "PROJECT",
            "content": "完成 Jarvis Desktop v3.0 验收",
            "summary": "v3.0 验收",
            "importance": 8.0,
        }
    )

    app = create_app(store, desktop=desktop)
    headers = {"Authorization": f"Bearer {store.config.api_token}"}

    with TestClient(app) as client:
        # 1. 默认存在两个内置模板
        scheds = client.get("/api/v1/schedules", headers=headers).json()["schedules"]
        ids = {s["id"] for s in scheds}
        assert {"daily_briefing", "daily_jme_backup"} <= ids

        # 2. 更新晨报时间
        upd = client.put(
            "/api/v1/schedules/daily_briefing",
            headers=headers,
            json={"time_hhmm": "09:15", "enabled": True},
        )
        assert upd.status_code == 200
        assert upd.json()["time_hhmm"] == "09:15"

        # 3. 立即试跑晨报并拉取最新晨报
        run_b = client.post("/api/v1/schedules/daily_briefing/run", headers=headers)
        assert run_b.status_code == 200
        assert run_b.json()["status"] == "completed"

        latest = client.get("/api/v1/schedules/briefings/latest", headers=headers).json()
        assert latest["available"] is True
        assert "Jarvis 每日晨报" in latest["briefing"]["markdown"]

        # 4. 连续跑 9 次热备，验证自动保留最近 7 份且备份库可读
        for _ in range(9):
            res = client.post("/api/v1/schedules/daily_jme_backup/run", headers=headers)
            assert res.status_code == 200
            assert res.json()["status"] == "completed"

        backups = client.get("/api/v1/schedules/backups", headers=headers).json()
        assert backups["count"] == 7
        first_backup = Path(backups["backups"][0]["path"])
        con = sqlite3.connect(str(first_backup))
        count = con.execute("SELECT COUNT(*) FROM memory_records").fetchone()[0]
        con.close()
        assert count >= 1

        # 5. 执行历史记录存在
        hist = client.get("/api/v1/schedules/history", headers=headers).json()
        assert hist["count"] >= 10
