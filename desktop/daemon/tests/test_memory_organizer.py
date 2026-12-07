"""Tests for LLM-assisted memory organization (write-time, connect-time, and 2-hour schedule)."""
from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.container import DesktopApp
from app.main import create_app


def _seed_fake_model(desktop: DesktopApp) -> None:
    desktop.models.create_provider(
        {
            "id": "custom-ai",
            "name": "CustomAI",
            "api_type": "openai",
            "base_url": "https://api.example.com/v1",
            "api_key": "sk-test-1234567890",
        }
    )
    desktop.models.create_model(
        {
            "id": "m_test",
            "provider_id": "custom-ai",
            "model_id": "gpt-test",
            "display_name": "GPT Test",
        }
    )
    desktop.store.update({"jai_default_model_id": "m_test"})


def test_organize_incoming_cleans_skips_and_merges(tmp_path: Path) -> None:
    home = tmp_path / "home"
    store = ConfigStore(home)
    desktop = DesktopApp(store)
    _seed_fake_model(desktop)

    existing = desktop.jme_store.create(
        {
            "memory_type": "PROFILE",
            "content": "用户喜欢喝美式咖啡",
            "summary": "咖啡偏好",
            "importance": 7.0,
        }
    )

    calls: List[str] = []

    async def fake_llm(model: Dict[str, Any], messages: List[Dict[str, Any]], temp: float) -> str:
        calls.append(messages[-1]["content"])
        return json.dumps(
            {
                "action": "MERGE",
                "target_id": existing["id"],
                "memory_type": "PROFILE",
                "summary": "咖啡偏好",
                "content": "用户喜欢喝黑咖啡和美式咖啡",
                "importance": 8.0,
            },
            ensure_ascii=False,
        )

    desktop.memory_organizer.llm_caller = fake_llm

    # 1. Pure question is skipped deterministically without calling LLM
    q_res = asyncio.run(
        desktop.memory_organizer.organize_incoming(content="user: 我喜欢喝什么咖啡？")
    )
    assert q_res["action"] == "SKIP"
    assert q_res["saved"] is False
    assert len(calls) == 0

    # 2. Related incoming memory is merged into existing record via LLM
    m_res = asyncio.run(
        desktop.memory_organizer.organize_incoming(content="帮我记住我平时也喜欢喝黑咖啡")
    )
    assert m_res["action"] == "MERGE"
    assert m_res["saved"] is True
    assert m_res["id"] == existing["id"]
    assert len(calls) == 1

    updated = desktop.jme_store.get(existing["id"])
    assert updated["content"] == "用户喜欢喝黑咖啡和美式咖啡"
    assert desktop.jme_store.status()["active_count"] == 1


def test_organize_all_merges_updates_deletes_and_2h_schedule(tmp_path: Path) -> None:
    home = tmp_path / "home"
    store = ConfigStore(home)
    desktop = DesktopApp(store)
    _seed_fake_model(desktop)

    created_ids: Dict[str, str] = {}

    async def fake_llm(model: Dict[str, Any], messages: List[Dict[str, Any]], temp: float) -> str:
        return json.dumps(
            {
                "actions": [
                    {
                        "action": "merge",
                        "source_ids": [created_ids["r1"], created_ids["r2"]],
                        "memory_type": "PROJECT",
                        "summary": "开发环境与路径",
                        "content": "JarvisAI 根目录为 D:\\JarvisAI，开发环境为 Windows 11",
                        "importance": 8.5,
                    },
                    {
                        "action": "update",
                        "id": created_ids["r3"],
                        "memory_type": "PROFILE",
                        "summary": "语言偏好",
                        "content": "用户喜欢用中文沟通",
                    },
                    {
                        "action": "delete",
                        "id": created_ids["r4"],
                        "reason": "英文测试句",
                    },
                ]
            },
            ensure_ascii=False,
        )

    desktop.memory_organizer.llm_caller = fake_llm
    app = create_app(store, desktop=desktop)
    headers = {"Authorization": f"Bearer {store.config.api_token}"}

    with TestClient(app) as client:
        r1 = desktop.jme_store.create({"memory_type": "PROJECT", "content": "JarvisAI 根目录 D:\\JarvisAI", "summary": "路径"})
        r2 = desktop.jme_store.create({"memory_type": "PROJECT", "content": "开发环境为 Windows 11", "summary": "环境"})
        r3 = desktop.jme_store.create({"memory_type": "SEMANTIC", "content": "user: 喜欢用中文沟通", "summary": "语言"})
        r4 = desktop.jme_store.create({"memory_type": "PROJECT", "content": "the quick brown fox", "summary": "test"})
        created_ids.update({"r1": r1["id"], "r2": r2["id"], "r3": r3["id"], "r4": r4["id"]})
        # 1. Schedule template exists with 120-minute interval
        scheds = client.get("/api/v1/schedules", headers=headers).json()["schedules"]
        org_sched = next(s for s in scheds if s["id"] == "memory_llm_organize")
        assert org_sched["interval_minutes"] == 120
        assert org_sched["enabled"] is True

        # 2. Manual trigger via API
        res = client.post("/api/v1/jme/organize", headers=headers)
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "completed"
        assert body["merged"] == 1
        assert body["updated"] == 1
        assert body["deleted"] == 1
        assert body["active_after"] == 2

        # 3. Verify 2-hour interval tick logic
        # Set last_run_at to 30 min ago -> should NOT trigger
        desktop.scheduler._schedules = [
            {
                **s,
                "last_run_at": (datetime.now(timezone.utc) - timedelta(minutes=30))
                .isoformat(timespec="seconds")
                .replace("+00:00", "Z"),
            }
            if s["id"] == "memory_llm_organize"
            else s
            for s in desktop.scheduler._schedules
        ]
        due_soon = desktop.scheduler.tick(now_hhmm="00:00", today="2099-01-01")
        assert all(r["schedule_id"] != "memory_llm_organize" for r in due_soon)

        # Set last_run_at to 125 min ago -> SHOULD trigger
        desktop.scheduler._schedules = [
            {
                **s,
                "last_run_at": (datetime.now(timezone.utc) - timedelta(minutes=125))
                .isoformat(timespec="seconds")
                .replace("+00:00", "Z"),
            }
            if s["id"] == "memory_llm_organize"
            else s
            for s in desktop.scheduler._schedules
        ]
        due_now = desktop.scheduler.tick(now_hhmm="00:00", today="2099-01-01")
        assert any(r["schedule_id"] == "memory_llm_organize" for r in due_now)
