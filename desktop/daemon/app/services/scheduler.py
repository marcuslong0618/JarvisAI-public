"""Lightweight asyncio background scheduler for daily morning briefings and JME hot backups."""
from __future__ import annotations

import asyncio
import json
import logging
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import atomic_write_private
from ..errors import BadRequest, NotFound
from .cc_switch import build_summary, resolve_db_path

LOGGER = logging.getLogger("jarvis.desktop.scheduler")

SCHEDULES_FILENAME = "schedules.json"
BRIEFINGS_FILENAME = "briefings.json"
BACKUP_KEEP_COUNT = 7
MAX_HISTORY = 50
MAX_BRIEFINGS = 30
TIME_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

DEFAULT_TEMPLATES: List[Dict[str, Any]] = [
    {
        "id": "daily_briefing",
        "name": "每日定时晨报",
        "kind": "briefing",
        "description": "每日汇总昨日 CC Switch 花费、活跃项目状态与最近 JME 记忆待办",
        "time_hhmm": "08:30",
        "enabled": True,
        "last_run_at": None,
        "last_run_date": None,
        "last_status": None,
    },
    {
        "id": "daily_jme_backup",
        "name": "每日 JME 热备",
        "kind": "jme_backup",
        "description": "使用 SQLite Online Backup API 热备 embedded.db 并保留最近 7 份",
        "time_hhmm": "03:00",
        "enabled": True,
        "last_run_at": None,
        "last_run_date": None,
        "last_status": None,
    },
    {
        "id": "memory_llm_organize",
        "name": "定时大模型记忆整理",
        "kind": "memory_organize",
        "description": "每 2 小时及设备连接时自动调用大模型去重、合并碎片与纠偏分类",
        "interval_minutes": 120,
        "time_hhmm": "00:00",
        "enabled": True,
        "last_run_at": None,
        "last_run_date": None,
        "last_status": None,
    },
]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _local_today() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def _local_hhmm() -> str:
    return datetime.now().strftime("%H:%M")


class SchedulerService:
    """Manages persisted schedules, briefings, and SQLite online backups."""

    def __init__(self, desktop: Any) -> None:
        self.desktop = desktop
        self.home: Path = desktop.store.home
        self.schedules_path = self.home / SCHEDULES_FILENAME
        self.briefings_path = self.home / BRIEFINGS_FILENAME
        self.backups_dir = self.home / "backups"
        self._lock = threading.RLock()
        self._task: Optional[asyncio.Task[None]] = None
        self._stop_event: Optional[asyncio.Event] = None
        self._schedules: List[Dict[str, Any]] = []
        self._history: List[Dict[str, Any]] = []
        self._briefings: List[Dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        with self._lock:
            if self.schedules_path.exists():
                try:
                    raw = json.loads(self.schedules_path.read_text(encoding="utf-8"))
                    if isinstance(raw, dict):
                        self._schedules = [s for s in (raw.get("schedules") or []) if isinstance(s, dict)]
                        self._history = [h for h in (raw.get("history") or []) if isinstance(h, dict)]
                except (OSError, ValueError):
                    pass
            existing_ids = {s.get("id") for s in self._schedules}
            changed = False
            for tpl in DEFAULT_TEMPLATES:
                if tpl["id"] not in existing_ids:
                    self._schedules.append(dict(tpl))
                    changed = True
            if changed or not self.schedules_path.exists():
                self._persist_schedules()

            if self.briefings_path.exists():
                try:
                    braw = json.loads(self.briefings_path.read_text(encoding="utf-8"))
                    if isinstance(braw, dict):
                        self._briefings = [b for b in (braw.get("briefings") or []) if isinstance(b, dict)]
                except (OSError, ValueError):
                    self._briefings = []

    def _persist_schedules(self) -> None:
        payload = {
            "version": 1,
            "schedules": self._schedules,
            "history": self._history[:MAX_HISTORY],
        }
        atomic_write_private(self.schedules_path, json.dumps(payload, indent=2, ensure_ascii=False) + "\n")

    def _persist_briefings(self) -> None:
        payload = {"version": 1, "briefings": self._briefings[:MAX_BRIEFINGS]}
        atomic_write_private(self.briefings_path, json.dumps(payload, indent=2, ensure_ascii=False) + "\n")

    # ------------------------------------------------------------------ query & config
    def list_schedules(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "schedules": [dict(s) for s in self._schedules],
                "count": len(self._schedules),
            }

    def update_schedule(self, schedule_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        if not isinstance(patch, dict):
            raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
        with self._lock:
            target = next((s for s in self._schedules if s.get("id") == schedule_id), None)
            if target is None:
                raise NotFound("schedule_not_found", "定时任务不存在")
            if "enabled" in patch:
                target["enabled"] = bool(patch["enabled"])
            if "time_hhmm" in patch:
                hhmm = str(patch["time_hhmm"] or "").strip()
                if not TIME_HHMM_RE.match(hhmm):
                    raise BadRequest("invalid_request", "time_hhmm 必须是 HH:MM 格式（例如 08:30）")
                target["time_hhmm"] = hhmm
            if "name" in patch and patch["name"] is not None:
                name = str(patch["name"]).strip()[:80]
                if name:
                    target["name"] = name
            self._persist_schedules()
            return dict(target)

    def list_history(self, limit: int = 30) -> Dict[str, Any]:
        with self._lock:
            items = list(self._history[: max(1, min(limit, MAX_HISTORY))])
        return {"history": items, "count": len(items)}

    def list_briefings(self, limit: int = 10) -> Dict[str, Any]:
        with self._lock:
            items = list(self._briefings[: max(1, min(limit, MAX_BRIEFINGS))])
        return {"briefings": items, "count": len(items)}

    def latest_briefing(self) -> Dict[str, Any]:
        with self._lock:
            latest = dict(self._briefings[0]) if self._briefings else None
        return {"available": latest is not None, "briefing": latest}

    def briefing_status_summary(self) -> Dict[str, Any]:
        with self._lock:
            sched = next((s for s in self._schedules if s.get("id") == "daily_briefing"), None)
            latest = self._briefings[0] if self._briefings else None
            return {
                "enabled": bool(sched.get("enabled")) if sched else False,
                "time_hhmm": sched.get("time_hhmm") if sched else "08:30",
                "latest_at": latest.get("generated_at") if latest else None,
            }

    def list_backups(self) -> Dict[str, Any]:
        if not self.backups_dir.is_dir():
            return {"backups": [], "count": 0, "backup_dir": str(self.backups_dir)}
        files = sorted(
            [p for p in self.backups_dir.iterdir() if p.is_file() and p.suffix == ".db"],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        items = [
            {
                "filename": p.name,
                "path": str(p),
                "size_bytes": p.stat().st_size,
                "created_at": datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc)
                .isoformat(timespec="seconds")
                .replace("+00:00", "Z"),
            }
            for p in files
        ]
        return {"backups": items, "count": len(items), "backup_dir": str(self.backups_dir)}

    # ------------------------------------------------------------------ execution
    def run_now(self, schedule_id: str) -> Dict[str, Any]:
        with self._lock:
            sched = next((s for s in self._schedules if s.get("id") == schedule_id), None)
            if sched is None:
                raise NotFound("schedule_not_found", "定时任务不存在")
            kind = sched.get("kind")

        started_at = _now()
        try:
            if kind == "briefing":
                detail = self._execute_briefing()
            elif kind == "jme_backup":
                detail = self._execute_jme_backup()
            elif kind == "memory_organize":
                organizer = getattr(self.desktop, "memory_organizer", None)
                if organizer is None:
                    detail = {"status": "skipped", "summary": "记忆整理服务未启用"}
                else:
                    detail = organizer.organize_all(reason="schedule_2h")
            else:
                raise BadRequest("invalid_request", f"不支持的任务类型: {kind}")
            status = "completed"
            summary = detail.get("summary") or "执行成功"
        except Exception as exc:
            status = "failed"
            summary = str(exc)
            detail = {"error": summary}

        record = {
            "id": f"run_{uuid.uuid4().hex[:12]}",
            "schedule_id": schedule_id,
            "kind": kind,
            "status": status,
            "summary": summary,
            "detail": detail,
            "ran_at": started_at,
        }
        with self._lock:
            sched = next((s for s in self._schedules if s.get("id") == schedule_id), None)
            if sched is not None:
                sched["last_run_at"] = started_at
                sched["last_run_date"] = _local_today()
                sched["last_status"] = status
            self._history.insert(0, record)
            self._history = self._history[:MAX_HISTORY]
            self._persist_schedules()
        return record

    def _execute_briefing(self) -> Dict[str, Any]:
        cfg = self.desktop.store.config
        db_path = resolve_db_path(cfg.cc_switch_db_path)
        cost_data: Dict[str, Any] = {"available": False, "today_cost_usd": 0.0, "today_cost_cny": 0.0, "range_cost_cny": 0.0}
        if db_path.is_file():
            try:
                summary = build_summary(
                    db_path,
                    days=2,
                    budget_daily_usd=cfg.budget_daily_usd,
                    budget_monthly_usd=cfg.budget_monthly_usd,
                    usd_to_cny_rate=cfg.usd_to_cny_rate,
                )
                budget = summary.get("budget") or {}
                totals = summary.get("totals") or {}
                cost_data = {
                    "available": bool(summary.get("available")),
                    "today_cost_usd": float(budget.get("today_cost_usd") or 0.0),
                    "today_cost_cny": float(budget.get("today_cost_cny") or 0.0),
                    "range_cost_cny": float(totals.get("total_cost_cny") or 0.0),
                    "request_count": int(totals.get("request_count") or 0),
                }
            except Exception:
                pass

        workspaces = [
            {"id": w.id, "name": w.name, "default_agent": w.default_agent}
            for w in (cfg.allowed_workspaces or [])
            if w.id not in (cfg.hidden_project_ids or [])
        ]

        todos: List[Dict[str, Any]] = []
        try:
            mem_res = self.desktop.jme_store.list_items(limit=6, status="ACTIVE")
            for m in (mem_res.get("data") or []):
                todos.append(
                    {
                        "id": m.get("id"),
                        "memory_type": m.get("memory_type"),
                        "summary": m.get("summary") or str(m.get("content") or "")[:100],
                        "updated_at": m.get("updated_at"),
                    }
                )
        except Exception:
            pass

        date_str = _local_today()
        markdown_lines = [
            f"### Jarvis 每日晨报（{date_str}）",
            f"- **近两日花费**：¥{cost_data.get('range_cost_cny', 0.0):.2f}（今日 ¥{cost_data.get('today_cost_cny', 0.0):.2f}）",
            f"- **活跃项目数**：{len(workspaces)} 个",
            f"- **最近 JME 记忆**：{len(todos)} 条",
        ]
        if todos:
            markdown_lines.append("")
            markdown_lines.append("**近期记忆摘要**")
            for item in todos[:5]:
                markdown_lines.append(f"- [{item['memory_type']}] {item['summary']}")

        briefing = {
            "id": f"brief_{uuid.uuid4().hex[:12]}",
            "date": date_str,
            "generated_at": _now(),
            "title": f"每日晨报 · {date_str}",
            "cost": cost_data,
            "projects": workspaces[:10],
            "memories": todos,
            "markdown": "\n".join(markdown_lines),
            "summary": f"近两日花费 ¥{cost_data.get('range_cost_cny', 0.0):.2f} · 活跃项目 {len(workspaces)} 个 · 记忆 {len(todos)} 条",
        }
        with self._lock:
            self._briefings.insert(0, briefing)
            self._briefings = self._briefings[:MAX_BRIEFINGS]
            self._persist_briefings()
        return briefing

    def _execute_jme_backup(self) -> Dict[str, Any]:
        raw_path = getattr(self.desktop.jme_store, "path", None) or getattr(
            self.desktop.jme_store, "db_path", None
        )
        src_path = Path(raw_path) if raw_path else Path("")
        if not src_path.is_file():
            raise RuntimeError("嵌入式 JME 数据库文件不存在")
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        dst_path = self.backups_dir / f"embedded-{stamp}.db"
        if dst_path.exists():
            dst_path = self.backups_dir / f"embedded-{stamp}-{uuid.uuid4().hex[:4]}.db"

        src_conn = sqlite3.connect(str(src_path))
        dst_conn = sqlite3.connect(str(dst_path))
        try:
            src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
            src_conn.close()

        # 保留最近 BACKUP_KEEP_COUNT 份
        backups = sorted(
            [p for p in self.backups_dir.iterdir() if p.is_file() and p.suffix == ".db"],
            key=lambda p: (p.stat().st_mtime, p.name),
            reverse=True,
        )
        pruned = 0
        for old in backups[BACKUP_KEEP_COUNT:]:
            try:
                old.unlink()
                pruned += 1
            except OSError:
                pass
        return {
            "backup_file": str(dst_path),
            "filename": dst_path.name,
            "size_bytes": dst_path.stat().st_size,
            "retained": min(len(backups), BACKUP_KEEP_COUNT),
            "pruned": pruned,
            "summary": f"已热备 {dst_path.name}（保留最近 {min(len(backups), BACKUP_KEEP_COUNT)} 份）",
        }

    # ------------------------------------------------------------------ background loop
    def start(self) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        if self._task is not None and not self._task.done():
            return
        self._stop_event = asyncio.Event()
        self._task = loop.create_task(self._loop(), name="jarvis-desktop-scheduler")

    async def stop(self) -> None:
        if self._stop_event is not None:
            self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _loop(self) -> None:  # pragma: no cover - background ticker
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            try:
                self.tick()
            except Exception:
                LOGGER.debug("scheduler tick failed", exc_info=True)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=30.0)
            except asyncio.TimeoutError:
                continue

    def tick(self, *, now_hhmm: Optional[str] = None, today: Optional[str] = None) -> List[Dict[str, Any]]:
        hhmm = now_hhmm or _local_hhmm()
        date_str = today or _local_today()
        now_dt = datetime.now(timezone.utc)
        due_ids: List[str] = []
        with self._lock:
            for sched in self._schedules:
                if not sched.get("enabled"):
                    continue
                interval_min = sched.get("interval_minutes")
                if interval_min is not None:
                    try:
                        interval_sec = max(60.0, float(interval_min) * 60.0)
                    except (TypeError, ValueError):
                        interval_sec = 7200.0
                    last_raw = sched.get("last_run_at")
                    if not last_raw:
                        due_ids.append(str(sched["id"]))
                    else:
                        try:
                            last_dt = datetime.fromisoformat(str(last_raw).replace("Z", "+00:00"))
                            if (now_dt - last_dt).total_seconds() >= interval_sec:
                                due_ids.append(str(sched["id"]))
                        except ValueError:
                            due_ids.append(str(sched["id"]))
                    continue
                if sched.get("last_run_date") == date_str:
                    continue
                if hhmm >= str(sched.get("time_hhmm") or "23:59"):
                    due_ids.append(str(sched["id"]))
        results = []
        for sid in due_ids:
            results.append(self.run_now(sid))
        return results
