"""Automatic LLM-assisted memory organization for EmbeddedJme.

Provides three entry points:
1. ``organize_incoming`` — cleans, deduplicates, or merges a single incoming
   memory before/at write time (used by ``jai_chat`` ``memory_write``).
2. ``trigger_background`` — debounced background consolidation triggered after
   direct writes, phone syncs, or device connections (with cooldown).
3. ``organize_all`` — full active-memory consolidation pass invoked every 2
   hours by ``SchedulerService`` or on-demand from the console.

Safety invariants:
- Single-flight lock prevents concurrent organization passes.
- Soft-forget (``status='FORGOTTEN'``) and ``status='MERGED'`` preserve history
  and audit logs; a circuit breaker refuses a batch that would drop >30% of
  active memories in one pass.
- If no runtime LLM is configured or the LLM call fails, falls back cleanly
  without breaking memory writes or the daemon.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from .embedded_jme import MEMORY_TYPES, content_hash, new_memory_id, segment_text, utc_now
from .jai_chat import default_http_llm_caller

LOGGER = logging.getLogger("jarvis.desktop.memory_organizer")

LLMCaller = Callable[[Dict[str, Any], List[Dict[str, Any]], float], Awaitable[str]]

DEFAULT_INTERVAL_MINUTES = 120
CONNECT_COOLDOWN_SECONDS = 300.0
WRITE_DEBOUNCE_SECONDS = 5.0
MAX_DELETE_RATIO = 0.30

_PREFIX_RE = re.compile(
    r"^(?:(?:user|assistant|system)\s*[:：]\s*|(?:请)?(?:帮我)?(?:记住|记下来|存一下|写入记忆|记录一下)[，,：:\s]*)+",
    re.IGNORECASE,
)
_QUESTION_END_RE = re.compile(r"[?？]\s*$")
_QUESTION_WORD_RE = re.compile(r"(?:什么|哪些|哪个|哪里|怎么|怎样|为什么|多少|多久|是不是|是否|吗|呢)\s*[?？]?$")

_ORGANIZE_INCOMING_SYSTEM = """你是 Jarvis 长期记忆整理引擎。用户刚触发一条记忆写入，请结合已有的相似记忆，输出唯一一个 JSON 对象（不要 Markdown 代码块，不要多余解释）。

规则：
1. 清洗口语前缀（如 "user:"、"帮我记住"、"记下来"），提炼成第三人称或简洁客观的陈述句。
2. 如果是纯疑问句、无长期价值的寒暄/测试语，或包含明确居住地址/门牌号等隐私，返回 {"action": "SKIP", "reason": "..."}。
3. 如果与已有某条记忆语义等价或只是补充/更新同一件事，返回：
   {"action": "MERGE", "target_id": "<已有记忆id>", "memory_type": "PROFILE|PROJECT|SEMANTIC|EPISODIC", "summary": "<15字内标题>", "content": "<融合后的完整陈述>", "importance": 6.0}
4. 如果是全新的有效长期记忆，返回：
   {"action": "CREATE", "memory_type": "PROFILE|PROJECT|SEMANTIC|EPISODIC", "summary": "<15字内标题>", "content": "<规范化后的陈述>", "importance": 6.0}
"""

_ORGANIZE_ALL_SYSTEM = """你是 Jarvis 长期记忆整理引擎。下面提供当前全部 ACTIVE 记忆列表。请做一次轻量、保守的整理，输出唯一一个 JSON 对象（不要 Markdown 代码块，不要多余解释）：
{"actions": [ ... ]}

允许的 action：
1. 合并重复或高度碎片化的同类记忆：
   {"action": "merge", "source_ids": ["id1", "id2"], "memory_type": "PROFILE|PROJECT|SEMANTIC|EPISODIC", "summary": "<精炼标题>", "content": "<合并后完整保留所有事实细节的陈述>", "importance": 7.0}
2. 纠偏明显错误的分类、清洗 "user:" 等脏前缀或精炼 summary：
   {"action": "update", "id": "<id>", "memory_type": "PROFILE|PROJECT|SEMANTIC|EPISODIC", "summary": "<精炼标题>", "content": "<清洗后内容>"}
3. 删除明确测试句、纯疑问句、误入库的助手回复：
   {"action": "delete", "id": "<id>", "reason": "<原因>"}

严格约束：
- 没有问题的记忆不要动；如果整体已经很整洁，直接返回 {"actions": []}。
- 严禁丢失数字、日期、人名、项目路径、专有名词等关键事实。
- 严禁修改或删除带有敏感标记的历史核心事实，除非是把完全等价的重复条合并为一条。
"""


def clean_memory_text(text: str) -> str:
    """Deterministically strip conversational prefixes and excess whitespace."""
    cleaned = _PREFIX_RE.sub("", str(text or "").strip()).strip()
    return re.sub(r"\s+", " ", cleaned).strip()


def is_noise_or_question(text: str) -> Optional[str]:
    """Return a rejection reason if ``text`` is an obvious question or empty noise."""
    cleaned = clean_memory_text(text)
    if len(cleaned) < 2:
        return "内容过短或为空"
    if _QUESTION_END_RE.search(cleaned):
        return "纯疑问句不作为事实记忆写入"
    if len(cleaned) <= 24 and _QUESTION_WORD_RE.search(cleaned):
        return "疑似疑问句，跳过写入"
    return None


def _extract_json_obj(raw: str) -> Optional[Dict[str, Any]]:
    text = str(raw or "").strip()
    if not text:
        return None
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        m = re.search(r"\{[\s\S]*\}", text)
        if not m:
            return None
        try:
            parsed = json.loads(m.group(0))
            return parsed if isinstance(parsed, dict) else None
        except ValueError:
            return None


def _norm_type(value: Any, fallback: str = "SEMANTIC") -> str:
    candidate = str(value or fallback).strip().upper()
    return candidate if candidate in MEMORY_TYPES else fallback


def _norm_importance(value: Any, fallback: float = 6.0) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return fallback
    return max(0.0, min(10.0, num))


class MemoryOrganizerService:
    """Coordinates write-time, connection-time, and 2-hour LLM memory organization."""

    def __init__(
        self,
        desktop: Any,
        *,
        llm_caller: Optional[LLMCaller] = None,
    ) -> None:
        self.desktop = desktop
        self.llm_caller: LLMCaller = llm_caller or default_http_llm_caller
        self._run_lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._last_connect_trigger_ts: float = 0.0
        self._last_run_at: Optional[str] = None
        self._last_result: Optional[Dict[str, Any]] = None
        self._pending_timer: Optional[threading.Timer] = None

    def _resolve_model(self) -> Optional[Dict[str, Any]]:
        cfg = self.desktop.config
        for candidate_id in (cfg.jai_fast_model_id, cfg.jai_default_model_id, None):
            try:
                model = self.desktop.models.resolve_runtime_model(candidate_id or None)
                if model and model.get("base_url") and model.get("model_id"):
                    return model
            except Exception:
                continue
        return None

    async def organize_incoming(
        self,
        *,
        content: str,
        memory_type: str = "EPISODIC",
        summary: Optional[str] = None,
        importance: float = 6.0,
    ) -> Dict[str, Any]:
        """Clean, deduplicate, and optionally LLM-merge a single incoming memory."""
        cleaned = clean_memory_text(content)
        noise_reason = is_noise_or_question(cleaned)
        if noise_reason:
            return {"action": "SKIP", "saved": False, "reason": noise_reason}

        store = self.desktop.jme_store
        digest = content_hash(cleaned)
        existing_list = store.list_items(limit=200, status="ACTIVE").get("data") or []
        for item in existing_list:
            if content_hash(str(item.get("content") or "")) == digest:
                return {
                    "action": "SKIP",
                    "saved": False,
                    "duplicate_of": item.get("id"),
                    "reason": "与已有记忆完全一致",
                }

        related = (store.search(cleaned[:80], limit=5, status="ACTIVE").get("data") or [])
        model = self._resolve_model()
        decision: Optional[Dict[str, Any]] = None
        if model is not None:
            compact_related = [
                {
                    "id": r.get("id"),
                    "memory_type": r.get("memory_type"),
                    "summary": r.get("summary") or "",
                    "content": str(r.get("content") or "")[:300],
                }
                for r in related
            ]
            user_prompt = json.dumps(
                {
                    "incoming": {
                        "content": cleaned,
                        "hint_type": memory_type,
                        "hint_summary": summary or "",
                        "hint_importance": importance,
                    },
                    "related_existing": compact_related,
                },
                ensure_ascii=False,
            )
            try:
                raw = await self.llm_caller(
                    model,
                    [
                        {"role": "system", "content": _ORGANIZE_INCOMING_SYSTEM},
                        {"role": "user", "content": user_prompt},
                    ],
                    0.1,
                )
                decision = _extract_json_obj(raw)
            except Exception as exc:
                LOGGER.warning("LLM organize_incoming failed, falling back: %s", exc)

        if decision:
            act = str(decision.get("action") or "").strip().upper()
            if act == "SKIP":
                return {
                    "action": "SKIP",
                    "saved": False,
                    "reason": str(decision.get("reason") or "大模型判定无需入库"),
                }
            if act == "MERGE":
                target_id = str(decision.get("target_id") or "").strip()
                valid_ids = {str(r.get("id") or "") for r in related}
                if target_id and target_id in valid_ids:
                    merged_content = clean_memory_text(str(decision.get("content") or cleaned))
                    if merged_content:
                        merged_summary = str(decision.get("summary") or summary or merged_content[:24]).strip()[:200]
                        merged_type = _norm_type(decision.get("memory_type"), memory_type)
                        merged_imp = _norm_importance(decision.get("importance"), importance)
                        updated = store.update(
                            target_id,
                            {
                                "memory_type": merged_type,
                                "content": merged_content,
                                "summary": merged_summary,
                                "importance": merged_imp,
                            },
                        )
                        return {
                            "action": "MERGE",
                            "saved": True,
                            "merged": True,
                            "id": updated.get("id"),
                            "memory_type": merged_type,
                            "summary": merged_summary,
                        }
            if act == "CREATE":
                cleaned = clean_memory_text(str(decision.get("content") or cleaned)) or cleaned
                memory_type = _norm_type(decision.get("memory_type"), memory_type)
                summary = str(decision.get("summary") or summary or cleaned[:24]).strip()[:200]
                importance = _norm_importance(decision.get("importance"), importance)

        final_summary = str(summary or cleaned[:40]).strip()[:200]
        created = store.create(
            {
                "memory_type": _norm_type(memory_type, "EPISODIC"),
                "content": cleaned,
                "summary": final_summary,
                "importance": _norm_importance(importance, 6.0),
                "confidence": 0.85,
            }
        )
        return {
            "action": "CREATE",
            "saved": True,
            "id": created.get("id"),
            "memory_type": created.get("memory_type"),
            "summary": created.get("summary"),
        }

    def organize_all(self, *, reason: str = "manual") -> Dict[str, Any]:
        """Run a full LLM consolidation pass over ACTIVE memories (sync, thread-safe)."""
        if not self._run_lock.acquire(blocking=False):
            return {"status": "skipped", "reason": "整理任务正在执行中", "trigger": reason}
        try:
            model = self._resolve_model()
            if model is None:
                res = {"status": "skipped", "reason": "未配置对话模型", "trigger": reason}
                self._record_run(res)
                return res

            store = self.desktop.jme_store
            active_items = self._fetch_all_active(store)
            if len(active_items) <= 1:
                res = {
                    "status": "completed",
                    "trigger": reason,
                    "active_before": len(active_items),
                    "active_after": len(active_items),
                    "merged": 0,
                    "updated": 0,
                    "deleted": 0,
                    "summary": "记忆库条目较少，无需整理",
                }
                self._record_run(res)
                return res

            # Deterministic pre-pass: exact content_hash duplicates
            exact_deleted = self._dedup_exact_hashes(store, active_items)
            if exact_deleted:
                active_items = self._fetch_all_active(store)

            # Call LLM in a worker coroutine
            compact_items = [
                {
                    "id": item["id"],
                    "type": item["memory_type"],
                    "summary": item.get("summary") or "",
                    "content": str(item.get("content") or "")[:360],
                    "importance": item.get("importance", 5.0),
                    "sensitive": bool((item.get("metadata") or {}).get("sensitivity") == "SENSITIVE"),
                }
                for item in active_items[:120]
            ]
            raw = self._run_coro_sync(
                self.llm_caller(
                    model,
                    [
                        {"role": "system", "content": _ORGANIZE_ALL_SYSTEM},
                        {"role": "user", "content": json.dumps({"memories": compact_items}, ensure_ascii=False)},
                    ],
                    0.1,
                )
            )
            plan = _extract_json_obj(raw) or {}
            actions = plan.get("actions") if isinstance(plan.get("actions"), list) else []
            stats = self._apply_plan(store, active_items, actions, reason=reason)
            stats["deleted"] += exact_deleted
            active_after = len(self._fetch_all_active(store))
            res = {
                "status": "completed",
                "trigger": reason,
                "active_before": len(active_items) + exact_deleted,
                "active_after": active_after,
                "merged": stats["merged"],
                "updated": stats["updated"],
                "deleted": stats["deleted"],
                "skipped_actions": stats["skipped"],
                "summary": (
                    f"整理完成（{reason}）：合并 {stats['merged']} 组、更新 {stats['updated']} 条、"
                    f"清理 {stats['deleted']} 条，当前活跃 {active_after} 条"
                ),
            }
            self._record_run(res)
            return res
        finally:
            self._run_lock.release()

    def _record_run(self, res: Dict[str, Any]) -> None:
        with self._state_lock:
            self._last_run_at = utc_now()
            self._last_result = dict(res)

    def status(self) -> Dict[str, Any]:
        with self._state_lock:
            return {
                "running": self._run_lock.locked(),
                "last_run_at": self._last_run_at,
                "last_result": dict(self._last_result) if self._last_result else None,
            }

    def trigger_background(self, *, reason: str, debounce_seconds: float = 0.0, respect_cooldown: bool = False) -> bool:
        """Schedule ``organize_all`` in a daemon thread without blocking the caller."""
        with self._state_lock:
            now_mono = time.monotonic()
            if respect_cooldown and (now_mono - self._last_connect_trigger_ts) < CONNECT_COOLDOWN_SECONDS:
                return False
            if self._resolve_model() is None:
                return False
            if respect_cooldown:
                self._last_connect_trigger_ts = now_mono
            if self._pending_timer is not None:
                self._pending_timer.cancel()
                self._pending_timer = None

            def _worker() -> None:
                try:
                    self.organize_all(reason=reason)
                except Exception:
                    LOGGER.warning("background memory organize (%s) failed", reason, exc_info=True)

            if debounce_seconds > 0:
                timer = threading.Timer(debounce_seconds, _worker)
                timer.daemon = True
                self._pending_timer = timer
                timer.start()
            else:
                t = threading.Thread(target=_worker, name=f"memory-organize-{reason}", daemon=True)
                t.start()
            return True

    @staticmethod
    def _run_coro_sync(coro: Awaitable[str]) -> str:
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return asyncio.run(coro)
        # Running inside an event loop thread: run in a dedicated thread
        result_box: List[str] = []
        err_box: List[BaseException] = []

        def _runner() -> None:
            try:
                result_box.append(asyncio.run(coro))
            except BaseException as exc:
                err_box.append(exc)

        t = threading.Thread(target=_runner, daemon=True)
        t.start()
        t.join(timeout=60.0)
        if err_box:
            raise err_box[0]
        if not result_box:
            raise TimeoutError("LLM 整理调用超时")
        return result_box[0]

    @staticmethod
    def _fetch_all_active(store: Any) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        offset = 0
        while True:
            page = store.list_items(limit=200, offset=offset, status="ACTIVE")
            batch = page.get("data") or []
            items.extend(batch)
            if len(items) >= int((page.get("meta") or {}).get("total") or 0) or not batch:
                break
            offset += len(batch)
        return items

    @staticmethod
    def _dedup_exact_hashes(store: Any, items: List[Dict[str, Any]]) -> int:
        seen: Dict[str, str] = {}
        removed = 0
        # Keep oldest/highest-importance first by sorting importance desc
        ordered = sorted(items, key=lambda x: (-float(x.get("importance") or 0.0), str(x.get("created_at") or "")))
        for item in ordered:
            digest = content_hash(clean_memory_text(str(item.get("content") or "")))
            if digest in seen:
                store.delete(item["id"], reason=f"自动整理：与 {seen[digest][:8]} 完全重复", hard=False)
                removed += 1
            else:
                seen[digest] = item["id"]
        return removed

    @staticmethod
    def _apply_plan(
        store: Any,
        active_items: List[Dict[str, Any]],
        actions: List[Dict[str, Any]],
        *,
        reason: str,
    ) -> Dict[str, int]:
        active_map = {str(it["id"]): it for it in active_items}
        touched: set[str] = set()
        stats = {"merged": 0, "updated": 0, "deleted": 0, "skipped": 0}

        # Circuit breaker: refuse excessive deletions in one automated pass
        delete_actions = [a for a in actions if isinstance(a, dict) and str(a.get("action") or "").lower() == "delete"]
        max_deletes = max(3, int(len(active_items) * MAX_DELETE_RATIO))
        if len(delete_actions) > max_deletes:
            LOGGER.warning(
                "Memory organize circuit breaker tripped: %d deletes > max %d",
                len(delete_actions),
                max_deletes,
            )
            actions = [a for a in actions if str((a or {}).get("action") or "").lower() != "delete"]
            stats["skipped"] += len(delete_actions)

        for act in actions:
            if not isinstance(act, dict):
                stats["skipped"] += 1
                continue
            kind = str(act.get("action") or "").strip().lower()
            if kind == "delete":
                mid = str(act.get("id") or "").strip()
                if mid not in active_map or mid in touched:
                    stats["skipped"] += 1
                    continue
                if (active_map[mid].get("metadata") or {}).get("sensitivity") == "SENSITIVE":
                    stats["skipped"] += 1
                    continue
                store.delete(mid, reason=f"自动整理({reason}): {str(act.get('reason') or '无效记忆')[:120]}", hard=False)
                touched.add(mid)
                stats["deleted"] += 1

            elif kind == "update":
                mid = str(act.get("id") or "").strip()
                if mid not in active_map or mid in touched:
                    stats["skipped"] += 1
                    continue
                new_content = clean_memory_text(str(act.get("content") or active_map[mid]["content"]))
                if not new_content:
                    stats["skipped"] += 1
                    continue
                patch: Dict[str, Any] = {
                    "content": new_content,
                    "memory_type": _norm_type(act.get("memory_type"), active_map[mid]["memory_type"]),
                    "summary": str(act.get("summary") or active_map[mid].get("summary") or new_content[:40]).strip()[:200],
                }
                if "importance" in act:
                    patch["importance"] = _norm_importance(act.get("importance"), float(active_map[mid].get("importance") or 5.0))
                store.update(mid, patch)
                touched.add(mid)
                stats["updated"] += 1

            elif kind == "merge":
                src_ids = [str(s).strip() for s in (act.get("source_ids") or []) if str(s).strip()]
                if len(src_ids) < 2 or any(s not in active_map or s in touched for s in src_ids):
                    stats["skipped"] += 1
                    continue
                merged_content = clean_memory_text(str(act.get("content") or ""))
                if not merged_content:
                    stats["skipped"] += 1
                    continue
                first = active_map[src_ids[0]]
                merged_summary = str(act.get("summary") or first.get("summary") or merged_content[:40]).strip()[:200]
                merged_type = _norm_type(act.get("memory_type"), first["memory_type"])
                merged_imp = _norm_importance(
                    act.get("importance"),
                    max(float(active_map[s].get("importance") or 5.0) for s in src_ids),
                )
                any_sensitive = any(
                    (active_map[s].get("metadata") or {}).get("sensitivity") == "SENSITIVE"
                    for s in src_ids
                )
                meta: Dict[str, Any] = {
                    "merged_from": src_ids,
                    "merge_engine": "auto_llm_organizer",
                    "merge_reason": f"自动整理({reason})",
                }
                if any_sensitive:
                    meta["sensitivity"] = "SENSITIVE"
                created = store.create(
                    {
                        "memory_type": merged_type,
                        "content": merged_content,
                        "summary": merged_summary,
                        "importance": merged_imp,
                        "confidence": 0.9,
                        "metadata_json": meta,
                    }
                )
                target_id = created["id"]
                now = utc_now()
                with store._lock:
                    con = store._connect()
                    try:
                        for sid in src_ids:
                            con.execute(
                                "UPDATE memory_records SET status = 'MERGED', merged_into = ?,"
                                " updated_at = ?, sync_seq = ? WHERE id = ?",
                                (target_id, now, store._next_seq(con), sid),
                            )
                            store._audit_row(
                                con,
                                sid,
                                "merge",
                                {"merged_into": target_id, "reason": f"auto_llm_organizer:{reason}"},
                            )
                        con.commit()
                    finally:
                        con.close()
                touched.update(src_ids)
                stats["merged"] += 1
            else:
                stats["skipped"] += 1
        return stats
