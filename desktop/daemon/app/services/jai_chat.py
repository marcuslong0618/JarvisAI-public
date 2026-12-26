"""Desktop JAI command center chat engine, session store, tools, and safety guards.

Security & engineering invariants:
- API keys are decrypted strictly in-memory inside ``resolve_runtime_model`` and
  never returned to the frontend or logged (all error messages pass ``redact_text``).
- Hardcoded ``L0–L3`` tool permission table: ``L2/L3`` tools (e.g. ``bridge_dispatch``)
  MUST suspend execution and wait for explicit human approval.
- Bounded execution: ``MAX_STEPS = 5``, ``MAX_RETRIES = 2``, cancellable anytime.
- ``safe_smart_calc`` uses ``ast.parse`` whitelist evaluation (never ``eval``/``exec``).
- ``is_safe_public_url`` blocks loopback, private, link-local, metadata, and non-HTTP(S) URLs.
- ``neutralize_untrusted_text`` strips HTML/scripts and neutralizes prompt-injection tags.
- Raw images are only forwarded as multimodal ``image_url`` inputs and NEVER written to JME.
"""
from __future__ import annotations

import ast
import asyncio
import base64
import html
import ipaddress
import json
import logging
import math
import operator
import re
import socket
import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator, Awaitable, Callable, Dict, List, Optional, Tuple
from urllib.parse import quote_plus, urlparse

import httpx

from ..config import atomic_write_private
from ..errors import ApiError, BadRequest, NotFound
from ..security import redact_text
from ..plugins.executor import DEFAULT_MAX_STEPS, normalize_sandbox_mode
from .cc_switch import build_summary, resolve_db_path
from .cloud_account import CloudInsufficientCreditsError

LOGGER = logging.getLogger("jarvis.desktop.jai")

CHAT_SESSIONS_FILENAME = "chat_sessions.json"
MAX_STEPS = DEFAULT_MAX_STEPS
MAX_RETRIES = 2
MAX_SESSIONS = 200
MAX_MESSAGES_PER_SESSION = 200
MAX_DOC_CHARS = 16_000
MAX_WEB_TEXT_CHARS = 6_000
APPROVAL_TIMEOUT_SECONDS = 300.0

#: Hardcoded tool permission levels (L0 read-only, L1 memory write, L2/L3 human approval).
TOOL_PERMISSIONS: Dict[str, str] = {
    "memory_search": "L0",
    "cost_summary": "L0",
    "market_quote": "L0",
    "weather_forecast": "L0",
    "smart_calc": "L0",
    "web_search": "L0",
    "web_fetch": "L0",
    "memory_write": "L1",
    "bridge_dispatch": "L2",
    "file_search": "L0",
    "cleanup_scan": "L0",
    "download_file": "L2",
    "cleanup_execute": "L3",
    "install_software": "L3",
}

TALK_NORMAL_SYSTEM = (
    "回答规则：简短、自然、直接给结论或结果。"
    "禁止使用“不是……而是……”的否定转折腔；"
    "禁止“总结：”“小结：”等标签；"
    "禁止在结尾给出“如果你需要，我可以帮你……”之类的菜单式追问。"
)

INTENT_VALUES = ("direct_chat", "memory_qa", "plan_and_act")

_INJECTION_TAG_RE = re.compile(
    r"</?(?:system|assistant|user|tool_call|tool_result|function_call|instructions?)\b[^>]*>"
    r"|\[/?INST\]|<<SYS>>|<</SYS>>",
    re.IGNORECASE,
)
_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>[\s\S]*?</\1>", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_BASE64_IMAGE_RE = re.compile(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{32,}")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# --------------------------------------------------------------------------- safety primitives
def neutralize_untrusted_text(text: str, *, max_len: int = MAX_WEB_TEXT_CHARS) -> str:
    """Strip HTML/scripts and neutralize prompt-injection tags from untrusted content."""
    if not text:
        return ""
    cleaned = _SCRIPT_STYLE_RE.sub(" ", str(text))
    cleaned = _HTML_TAG_RE.sub(" ", cleaned)
    cleaned = html.unescape(cleaned)
    cleaned = _INJECTION_TAG_RE.sub("[neutralized-tag]", cleaned)
    cleaned = re.sub(r"[ \t\r\f\v]+", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len] + "…"
    return cleaned


def _is_forbidden_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def is_safe_public_url(url: str) -> Tuple[bool, str]:
    """Validate URL scheme, hostname, and resolved IP addresses against SSRF."""
    raw = str(url or "").strip()
    if not raw or len(raw) > 2048:
        return False, "URL 为空或过长"
    try:
        parsed = urlparse(raw)
    except ValueError:
        return False, "URL 解析失败"
    if parsed.scheme not in ("http", "https"):
        return False, "仅允许 http 或 https 协议"
    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False, "缺少主机名"
    if host in ("localhost", "ip6-localhost", "metadata.google.internal") or host.endswith(
        (".local", ".internal", ".localhost")
    ):
        return False, "禁止访问本机或内网保留域名"

    try:
        ip_literal = ipaddress.ip_address(host)
        if _is_forbidden_ip(ip_literal):
            return False, "禁止访问环回、私网或链路本地 IP"
        return True, ""
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror:
        return False, "域名解析失败"
    if not infos:
        return False, "未解析到有效 IP"
    for info in infos:
        sockaddr = info[4]
        addr_str = sockaddr[0].split("%")[0]
        try:
            ip_obj = ipaddress.ip_address(addr_str)
        except ValueError:
            return False, "解析结果包含非法 IP"
        if _is_forbidden_ip(ip_obj):
            return False, "目标域名解析到受限内网 IP"
    return True, ""


_BIN_OPS: Dict[type, Callable[[Any, Any], Any]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}
_UNARY_OPS: Dict[type, Callable[[Any], Any]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _fn_compound(principal: float, rate: float, periods: float) -> float:
    return float(principal) * ((1.0 + float(rate)) ** float(periods))


def _fn_pmt(rate: float, nper: float, pv: float) -> float:
    r = float(rate)
    n = float(nper)
    p = float(pv)
    if r == 0:
        return -p / n
    return -(p * r) / (1.0 - (1.0 + r) ** (-n))


def _fn_npv(rate: float, cashflows: List[float]) -> float:
    r = float(rate)
    return sum(float(cf) / ((1.0 + r) ** idx) for idx, cf in enumerate(cashflows, start=1))


_SAFE_FUNCS: Dict[str, Callable[..., Any]] = {
    "round": round,
    "abs": abs,
    "min": min,
    "max": max,
    "sum": sum,
    "sqrt": math.sqrt,
    "pow": pow,
    "compound": _fn_compound,
    "pmt": _fn_pmt,
    "npv": _fn_npv,
}
_SAFE_CONSTANTS: Dict[str, float] = {"pi": math.pi, "e": math.e}


def safe_smart_calc(expression: str) -> Dict[str, Any]:
    """Evaluate arithmetic & financial expressions using an AST whitelist (never eval)."""
    expr = str(expression or "").strip()
    if not expr or len(expr) > 400:
        raise BadRequest("invalid_expression", "表达式为空或过长")
    try:
        tree = ast.parse(expr, mode="eval")
    except SyntaxError as exc:
        raise BadRequest("invalid_expression", f"表达式语法错误: {exc.msg}") from exc

    def _eval(node: ast.AST) -> Any:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant):
            if isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
                return node.value
            raise BadRequest("invalid_expression", "仅支持数字常量")
        if isinstance(node, ast.Name):
            if node.id in _SAFE_CONSTANTS:
                return _SAFE_CONSTANTS[node.id]
            raise BadRequest("invalid_expression", f"不允许的标识符: {node.id}")
        if isinstance(node, ast.List):
            return [_eval(elt) for elt in node.elts[:64]]
        if isinstance(node, ast.Tuple):
            return tuple(_eval(elt) for elt in node.elts[:64])
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
            return _UNARY_OPS[type(node.op)](_eval(node.operand))
        if isinstance(node, ast.BinOp):
            if isinstance(node.op, ast.Pow):
                base = float(_eval(node.left))
                exp = float(_eval(node.right))
                if abs(exp) > 1000 or abs(base) > 1e9:
                    raise BadRequest("invalid_expression", "幂运算超出安全范围")
                return base**exp
            op_fn = _BIN_OPS.get(type(node.op))
            if op_fn is None:
                raise BadRequest("invalid_expression", "不支持的运算符")
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and right == 0:
                raise BadRequest("invalid_expression", "除数不能为零")
            return op_fn(left, right)
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id not in _SAFE_FUNCS:
                raise BadRequest("invalid_expression", "仅允许白名单数学与财务函数")
            if node.keywords:
                raise BadRequest("invalid_expression", "不支持关键字参数")
            args = [_eval(a) for a in node.args[:16]]
            return _SAFE_FUNCS[node.func.id](*args)
        raise BadRequest("invalid_expression", "包含不允许的语法结构")

    result = _eval(tree)
    if isinstance(result, float):
        if math.isnan(result) or math.isinf(result):
            raise BadRequest("invalid_expression", "计算结果非有限数字")
        result = round(result, 10)
    return {"expression": expr, "result": result}


# --------------------------------------------------------------------------- chat session store
class ChatSessionStore:
    """Persistent desktop chat sessions at ``~/.jarvis-desktop/chat_sessions.json``."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.RLock()
        self._sessions: Dict[str, Dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        with self._lock:
            if not self.path.exists():
                self._sessions = {}
                return
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._sessions = {}
                return
            items = raw.get("sessions") if isinstance(raw, dict) else None
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict) and item.get("session_id"):
                        self._sessions[str(item["session_id"])] = item

    def _persist(self) -> None:
        ordered = sorted(
            self._sessions.values(),
            key=lambda s: (1 if s.get("pinned") else 0, s.get("updated_at") or ""),
            reverse=True,
        )[:MAX_SESSIONS]
        payload = {"version": 1, "sessions": ordered}
        atomic_write_private(self.path, json.dumps(payload, indent=2, ensure_ascii=False) + "\n")

    def list_sessions(self, q: str = "", limit: int = 50) -> List[Dict[str, Any]]:
        query = str(q or "").strip().lower()
        with self._lock:
            items = list(self._sessions.values())
        if query:
            filtered = []
            for s in items:
                title = str(s.get("title") or "").lower()
                if query in title:
                    filtered.append(s)
                    continue
                if any(query in str(m.get("content") or "").lower() for m in (s.get("messages") or [])):
                    filtered.append(s)
            items = filtered
        items.sort(
            key=lambda s: (1 if s.get("pinned") else 0, s.get("updated_at") or ""),
            reverse=True,
        )
        out = []
        for s in items[: max(1, min(limit, MAX_SESSIONS))]:
            msgs = s.get("messages") or []
            out.append(
                {
                    "session_id": s["session_id"],
                    "title": s.get("title") or "新对话",
                    "pinned": bool(s.get("pinned")),
                    "model_id": s.get("model_id") or "",
                    "reasoning_effort": s.get("reasoning_effort") or "medium",
                    "web_search_mode": s.get("web_search_mode") or "auto",
                    "message_count": len(msgs),
                    "last_preview": (str(msgs[-1].get("content") or "")[:80] if msgs else ""),
                    "created_at": s.get("created_at"),
                    "updated_at": s.get("updated_at"),
                }
            )
        return out

    def create_session(
        self,
        *,
        title: str = "",
        model_id: str = "",
        reasoning_effort: str = "medium",
        web_search_mode: str = "auto",
    ) -> Dict[str, Any]:
        now = _now()
        sid = f"chat_{uuid.uuid4().hex[:16]}"
        record: Dict[str, Any] = {
            "session_id": sid,
            "title": (title or "新对话").strip()[:120] or "新对话",
            "pinned": False,
            "model_id": str(model_id or "").strip()[:128],
            "reasoning_effort": reasoning_effort if reasoning_effort in ("minimal", "low", "medium", "high", "xhigh") else "medium",
            "web_search_mode": web_search_mode if web_search_mode in ("auto", "force", "off") else "auto",
            "messages": [],
            "created_at": now,
            "updated_at": now,
        }
        with self._lock:
            self._sessions[sid] = record
            self._persist()
        return json.loads(json.dumps(record))

    def get_session(self, session_id: str) -> Dict[str, Any]:
        with self._lock:
            s = self._sessions.get(session_id)
            if s is None:
                raise NotFound("chat_session_not_found", "对话不存在")
            return json.loads(json.dumps(s))

    def update_session(self, session_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            s = self._sessions.get(session_id)
            if s is None:
                raise NotFound("chat_session_not_found", "对话不存在")
            if "title" in patch and patch["title"] is not None:
                title = str(patch["title"]).strip()[:120]
                if title:
                    s["title"] = title
            if "pinned" in patch and patch["pinned"] is not None:
                s["pinned"] = bool(patch["pinned"])
            if "model_id" in patch and patch["model_id"] is not None:
                s["model_id"] = str(patch["model_id"]).strip()[:128]
            if "reasoning_effort" in patch and patch["reasoning_effort"] in ("minimal", "low", "medium", "high", "xhigh"):
                s["reasoning_effort"] = patch["reasoning_effort"]
            if "web_search_mode" in patch and patch["web_search_mode"] in ("auto", "force", "off"):
                s["web_search_mode"] = patch["web_search_mode"]
            s["updated_at"] = _now()
            self._persist()
            return json.loads(json.dumps(s))

    def delete_session(self, session_id: str) -> bool:
        with self._lock:
            if session_id not in self._sessions:
                return False
            del self._sessions[session_id]
            self._persist()
            return True

    def append_message(
        self,
        session_id: str,
        role: str,
        content: str,
        *,
        attachments_meta: Optional[List[Dict[str, Any]]] = None,
        steps: Optional[List[Dict[str, Any]]] = None,
        route: Optional[str] = None,
        model_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        now = _now()
        msg = {
            "id": f"msg_{uuid.uuid4().hex[:12]}",
            "role": role,
            "content": str(content or ""),
            "attachments": attachments_meta or [],
            "steps": steps or [],
            "route": route,
            "model_id": model_id,
            "created_at": now,
        }
        with self._lock:
            s = self._sessions.get(session_id)
            if s is None:
                raise NotFound("chat_session_not_found", "对话不存在")
            msgs = s.setdefault("messages", [])
            msgs.append(msg)
            if len(msgs) > MAX_MESSAGES_PER_SESSION:
                s["messages"] = msgs[-MAX_MESSAGES_PER_SESSION:]
            if role == "user" and (s.get("title") in ("", "新对话")):
                first_line = str(content or "").strip().splitlines()[0] if str(content or "").strip() else "新对话"
                s["title"] = first_line[:36] or "新对话"
            s["updated_at"] = now
            self._persist()
        return msg


# --------------------------------------------------------------------------- JAI run state
@dataclass
class PendingApproval:
    approval_id: str
    tool: str
    permission: str
    summary: str
    args: Dict[str, Any]
    source_thread: str = "main"
    event: asyncio.Event = field(default_factory=asyncio.Event)
    decision: Optional[str] = None


@dataclass
class JaiRun:
    run_id: str
    session_id: str
    sandbox_mode: str = "workspace-write"
    workspace_path: Optional[str] = None
    source_thread: str = "main"
    cancelled: bool = False
    pending_approval: Optional[PendingApproval] = None
    active_mcp_clients: List[Any] = field(default_factory=list)


# --------------------------------------------------------------------------- attachment parsing
def extract_document_text(name: str, raw_content: str, is_base64: bool = False) -> str:
    """Extract safe bounded text from an uploaded local document."""
    ext = Path(name or "").suffix.lower()
    text = ""
    if is_base64:
        try:
            raw_bytes = base64.b64decode(raw_content.split(",", 1)[-1], validate=False)
        except Exception:
            return "[文档解码失败]"
        if ext == ".pdf":
            # 轻量纯文本提取 PDF 可读 ASCII/UTF-8 片段，避免引入重依赖
            decoded = raw_bytes.decode("latin-1", errors="ignore")
            chunks = re.findall(r"\(([^()]{2,200})\)", decoded)
            text = "\n".join(chunks) if chunks else "[PDF 已附加，仅提取到有限文本]"
        else:
            text = raw_bytes.decode("utf-8", errors="replace")
    else:
        text = str(raw_content or "")
    text = neutralize_untrusted_text(text, max_len=MAX_DOC_CHARS)
    return text or "[空文档]"


_WEATHER_FILLER_RE = re.compile(
    r"(?:帮我|请|给我|能不能|可以|麻烦|看看|看一下|查一下|查查|查下|查|看下|问一下|知道"
    r"|我在|我住在|我目前在|城市是|所在地是|位置在|位置是|今天|明天|后天|大后天|本周|这周|周末"
    r"|现在|目前|当前|最近|的|天气|气温|温度|下雨|降水量|情况|怎么样|如何|预报|查询"
    r"|吗|呢|啊|吧|呀|[？?，,。.\s])+"
)
_WEATHER_NON_CITY_HINTS = ("记忆", "内存", "算了", "不用", "不要", "取消", "为什么", "怎么", "不能")


def extract_weather_city(message: str) -> str:
    """Extract a city name from a weather query or short location reply, or '' if none."""
    cleaned = _WEATHER_FILLER_RE.sub("", str(message or "").strip()).strip()
    if not cleaned or any(k in cleaned for k in _WEATHER_NON_CITY_HINTS):
        return ""
    return cleaned[:40]


def detect_weather_followup_city(prior_messages: List[Dict[str, Any]], current_message: str) -> str:
    """If the prior assistant turn asked for a city/weather and current_message supplies one, return it."""
    text = str(current_message or "").strip()
    if not text or len(text) > 24 or any(ch in text for ch in ("?", "？")):
        return ""
    last_assistant = ""
    for msg in reversed(prior_messages[-4:]):
        if msg.get("role") == "assistant" and msg.get("content"):
            last_assistant = str(msg["content"])
            break
    if not last_assistant or not any(k in last_assistant for k in ("城市", "天气")):
        return ""
    return extract_weather_city(text)


# --------------------------------------------------------------------------- intent & engine
def classify_intent_heuristic(message: str, *, web_mode: str = "auto", has_attachments: bool = False) -> str:
    """Deterministic fallback intent classifier aligned with JAI-01 routes."""
    text = str(message or "").strip().lower()
    if web_mode == "force" or has_attachments:
        return "plan_and_act"
    memory_hints = ("记住", "记忆", "我之前", "我喜欢", "偏好", "待办", "备忘", "jme", "忘了", "存一下", "记下来")
    if any(k in text for k in memory_hints):
        return "memory_qa"
    act_hints = (
        "天气", "气温", "下雨", "股价", "股票", "汇率", "美元", "人民币", "比特币", "btc", "eth",
        "花费", "成本", "预算", "token", "cc switch", "搜索", "查一下", "联网", "最新", "新闻",
        "计算", "算一下", "复利", "月供", "派发", "运行项目", "帮我在项目", "bridge", "agent",
    )
    if any(k in text for k in act_hints) or re.search(r"https?://", text):
        return "plan_and_act"
    if len(text) <= 40 and not any(ch in text for ch in ("?", "？")):
        return "direct_chat"
    return "direct_chat"


def should_auto_web_search(message: str, web_mode: str) -> bool:
    if web_mode == "off":
        return False
    if web_mode == "force":
        return True
    text = str(message or "").lower()
    realtime_hints = ("最新", "今天", "现在", "今年", "2026", "新闻", "发布", "价格", "官网", "搜索", "查一下", "实时")
    return any(k in text for k in realtime_hints)


LLMCaller = Callable[[Dict[str, Any], List[Dict[str, Any]], float], Awaitable[str]]


async def default_http_llm_caller(
    runtime_model: Dict[str, Any],
    messages: List[Dict[str, Any]],
    temperature: float = 0.4,
) -> str:
    """Call OpenAI / Anthropic / Gemini / Ollama using in-memory decrypted key."""
    api_type = (runtime_model.get("api_type") or "openai").lower()
    base_url = (runtime_model.get("base_url") or "").rstrip("/")
    api_key = runtime_model.get("api_key") or ""
    model_id = runtime_model.get("model_id") or ""
    if not base_url or not model_id:
        raise RuntimeError("模型配置缺少 base_url 或 model_id")

    timeout = httpx.Timeout(45.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        if api_type == "anthropic":
            system_parts = [m["content"] for m in messages if m.get("role") == "system" and isinstance(m.get("content"), str)]
            anth_msgs = []
            for m in messages:
                if m.get("role") == "system":
                    continue
                role = "assistant" if m.get("role") == "assistant" else "user"
                anth_msgs.append({"role": role, "content": m.get("content")})
            endpoint = f"{base_url}/v1/messages" if not base_url.endswith("/v1") else f"{base_url}/messages"
            headers = {
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            }
            body: Dict[str, Any] = {
                "model": model_id,
                "max_tokens": 2048,
                "messages": anth_msgs,
            }
            if system_parts:
                body["system"] = "\n\n".join(system_parts)
            resp = await client.post(endpoint, headers=headers, json=body)
            resp.raise_for_status()
            data = resp.json()
            blocks = data.get("content") or []
            return "".join(b.get("text", "") for b in blocks if isinstance(b, dict)).strip()

        if api_type == "gemini":
            endpoint = f"{base_url}/models/{model_id}:generateContent"
            contents = []
            for m in messages:
                if m.get("role") == "system":
                    continue
                role = "model" if m.get("role") == "assistant" else "user"
                text = m.get("content") if isinstance(m.get("content"), str) else json.dumps(m.get("content"), ensure_ascii=False)
                contents.append({"role": role, "parts": [{"text": text}]})
            resp = await client.post(
                endpoint,
                params={"key": api_key} if api_key else None,
                json={"contents": contents, "generationConfig": {"temperature": temperature}},
            )
            resp.raise_for_status()
            data = resp.json()
            candidates = data.get("candidates") or []
            if candidates:
                parts = (candidates[0].get("content") or {}).get("parts") or []
                return "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
            return ""

        # OpenAI / DeepSeek / Ollama / Custom OpenAI-compatible
        endpoint = f"{base_url}/chat/completions" if base_url.endswith("/v1") else f"{base_url}/v1/chat/completions"
        if "/chat/completions" in base_url:
            endpoint = base_url
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        resp = await client.post(
            endpoint,
            headers=headers,
            json={
                "model": model_id,
                "messages": messages,
                "temperature": temperature,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        choices = data.get("choices") or []
        if choices:
            msg = choices[0].get("message") or {}
            return str(msg.get("content") or "").strip()
        return ""


class JaiChatEngine:
    """Desktop JAI-01 pipeline with bounded steps, L0-L3 gates, and SSE streaming."""

    def __init__(self, desktop: Any, llm_caller: Optional[LLMCaller] = None) -> None:
        self.desktop = desktop
        self.llm_caller: LLMCaller = llm_caller or default_http_llm_caller
        self._runs: Dict[str, JaiRun] = {}
        self._lock = threading.RLock()

    def get_run(self, run_id: str) -> Optional[JaiRun]:
        with self._lock:
            return self._runs.get(run_id)

    def approve(self, run_id: str, approval_id: str, decision: str) -> Dict[str, Any]:
        run = self.get_run(run_id)
        if run is None or run.pending_approval is None:
            raise NotFound("approval_not_found", "未找到待审批的桌面 JAI 操作")
        pending = run.pending_approval
        if approval_id and pending.approval_id != approval_id:
            raise BadRequest("invalid_request", "approval_id 不匹配")
        clean_decision = str(decision or "").strip().lower()
        if clean_decision not in ("approve", "reject"):
            raise BadRequest("invalid_request", "decision 必须是 approve 或 reject")
        pending.decision = clean_decision
        pending.event.set()
        return {"run_id": run_id, "approval_id": pending.approval_id, "decision": clean_decision}

    def cancel(self, run_id: str) -> Dict[str, Any]:
        run = self.get_run(run_id)
        if run is None:
            raise NotFound("run_not_found", "对话运行不存在或已结束")
        run.cancelled = True
        for client in list(run.active_mcp_clients):
            try:
                client.abort()
            except Exception:
                pass
        if run.pending_approval is not None:
            run.pending_approval.decision = "reject"
            run.pending_approval.event.set()
        return {"run_id": run_id, "cancelled": True}

    async def execute_tool(
        self,
        name: str,
        args: Dict[str, Any],
        *,
        sandbox_mode: str = "workspace-write",
        workspace_path: Optional[str] = None,
        run: Optional[JaiRun] = None,
    ) -> Dict[str, Any]:
        """Execute a built-in, plugin, or MCP tool with strict validation and safety guards."""
        if name.startswith("mcp:"):
            parts = name.split(":", 2)
            if len(parts) != 3 or not parts[1] or not parts[2]:
                raise BadRequest("invalid_tool", f"非法 MCP 工具名: {name}")
            executor = getattr(self.desktop, "agent_executor", None)
            if executor is None:
                raise BadRequest("plugin_unavailable", "插件执行器未初始化")
            return await executor.call_mcp_tool(
                parts[1],
                parts[2],
                args,
                active_clients=run.active_mcp_clients if run is not None else None,
            )
        if name not in TOOL_PERMISSIONS:
            raise BadRequest("unknown_tool", f"未知工具: {name}")

        if name == "memory_search":
            query = str(args.get("query") or "").strip()
            limit = max(1, min(int(args.get("limit") or 8), 20))
            if query:
                res = self.desktop.jme_store.search(query, limit=limit, status="ACTIVE")
            else:
                res = self.desktop.jme_store.list_items(limit=limit, status="ACTIVE")
            items = [
                {
                    "id": item.get("id"),
                    "memory_type": item.get("memory_type"),
                    "summary": item.get("summary") or str(item.get("content") or "")[:120],
                    "content": str(item.get("content") or "")[:400],
                    "updated_at": item.get("updated_at"),
                }
                for item in (res.get("data") or [])
            ]
            return {"count": len(items), "items": items}

        if name == "memory_write":
            raw_content = str(args.get("content") or "").strip()
            if not raw_content:
                raise BadRequest("invalid_request", "记忆内容不能为空")
            if _BASE64_IMAGE_RE.search(raw_content):
                raise BadRequest("forbidden_content", "原图数据禁止写入 JME 记忆库")
            sanitized = redact_text(raw_content)
            mtype = str(args.get("memory_type") or "EPISODIC").upper()
            if mtype not in ("PROFILE", "SEMANTIC", "EPISODIC", "PROJECT", "WORKING", "REFLECTION"):
                mtype = "EPISODIC"
            organizer = getattr(self.desktop, "memory_organizer", None)
            if organizer is not None:
                return await organizer.organize_incoming(
                    content=sanitized,
                    memory_type=mtype,
                    summary=redact_text(str(args.get("summary") or "")) or None,
                    importance=float(args.get("importance") or 6.0),
                )
            created = self.desktop.jme_store.create(
                {
                    "memory_type": mtype,
                    "content": sanitized,
                    "summary": redact_text(str(args.get("summary") or sanitized[:80])),
                    "importance": float(args.get("importance") or 6.0),
                    "confidence": 0.85,
                }
            )
            return {"saved": True, "id": created.get("id"), "memory_type": mtype}

        if name == "cost_summary":
            days = max(1, min(int(args.get("days") or 30), 365))
            cfg = self.desktop.store.config
            return build_summary(
                resolve_db_path(cfg.cc_switch_db_path),
                days,
                budget_daily_usd=cfg.budget_daily_usd,
                budget_monthly_usd=cfg.budget_monthly_usd,
                usd_to_cny_rate=cfg.usd_to_cny_rate,
            )

        if name == "smart_calc":
            return safe_smart_calc(str(args.get("expression") or ""))

        if name == "weather_forecast":
            city = str(args.get("city") or "Beijing").strip()[:80]
            return await self._fetch_weather(city)

        if name == "market_quote":
            symbol = str(args.get("symbol") or "AAPL").strip().upper()[:24]
            return await self._fetch_market_quote(symbol)

        if name == "web_search":
            query = str(args.get("query") or "").strip()[:200]
            return await self._web_search(query)

        if name == "web_fetch":
            url = str(args.get("url") or "").strip()
            return await self._web_fetch(url)

        if name == "bridge_dispatch":
            project_id = str(args.get("project_id") or "").strip()
            prompt = str(args.get("prompt") or "").strip()
            agent = str(args.get("agent") or "").strip() or None
            if not project_id or not prompt:
                raise BadRequest("invalid_request", "bridge_dispatch 需要 project_id 与 prompt")
            run = self.desktop.engine.create_run(
                {
                    "workspace_id": project_id,
                    "prompt": prompt,
                    **({"agent": agent} if agent else {}),
                }
            )
            return {
                "dispatched": True,
                "run_id": run.get("run_id"),
                "status": run.get("status"),
                "workspace_id": run.get("workspace_id"),
                "agent": run.get("agent"),
            }

        if name == "file_search":
            query = str(args.get("query") or "").strip()
            kind = str(args.get("kind") or "all").strip().lower()
            source = str(args.get("source") or "").strip()
            dedupe = True if args.get("dedupe") is None else bool(args.get("dedupe"))
            cluster_versions = (
                True
                if args.get("cluster_versions") is None
                else bool(args.get("cluster_versions"))
            )
            limit = max(1, min(int(args.get("limit") or 10), 30))
            res = self.desktop.media_files.search_files(
                query=query,
                kind=kind,
                limit=limit,
                source=source,
                dedupe=dedupe,
                cluster_versions=cluster_versions,
            )
            items = res.get("items") or []
            enriched: List[Dict[str, Any]] = []
            for item in items:
                row = dict(item)
                if item.get("file_id"):
                    try:
                        tok = self.desktop.media_files.issue_stream_token(file_id=str(item["file_id"]))
                        row["stream_url"] = tok["stream_url"]
                        row["hls_url"] = tok["hls_url"]
                        row["preview_url"] = tok["preview_url"]
                        row["expires_at"] = tok["expires_at"]
                    except Exception:
                        pass
                enriched.append(row)
            return {
                "query": query,
                "kind": kind,
                "count": len(enriched),
                "elapsed_ms": res.get("elapsed_ms", 0),
                "parsed_labels": res.get("parsed_labels", []),
                "items": enriched,
                "hits": enriched,
            }

        if name == "cleanup_scan":
            min_age_days = int(args.get("min_age_days") if args.get("min_age_days") is not None else 30)
            return self.desktop.mac_ops.scan_cleanup(min_age_days=min_age_days)

        if name == "cleanup_execute":
            confirm_token = str(args.get("confirm_token") or "")
            raw_ids = args.get("item_ids")
            item_ids = [str(x) for x in raw_ids] if isinstance(raw_ids, list) else []
            return self.desktop.mac_ops.execute_cleanup(confirm_token, item_ids)

        if name == "download_file":
            url = str(args.get("url") or "").strip()
            filename = str(args["filename"]) if args.get("filename") else None
            return await self.desktop.mac_ops.start_download(url, filename=filename)

        if name == "install_software":
            package = str(args.get("package") or "").strip()
            return self.desktop.mac_ops.execute_install(package)

        raise BadRequest("unknown_tool", f"未实现工具: {name}")

    async def _fetch_weather(self, city: str) -> Dict[str, Any]:
        city = str(city or "").strip()
        if not city:
            return {"available": False, "city": "", "reason": "未指定城市"}
        candidates = [city]
        if len(city) > 2 and city[-1] in ("市", "县", "区"):
            candidates.append(city[:-1])
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                results: List[Dict[str, Any]] = []
                for query_city in candidates:
                    geo = await client.get(
                        "https://geocoding-api.open-meteo.com/v1/search",
                        params={"name": query_city, "count": 1, "language": "zh", "format": "json"},
                    )
                    geo.raise_for_status()
                    results = (geo.json() or {}).get("results") or []
                    if results:
                        break
                if not results:
                    return {"available": False, "city": city, "reason": "未找到该城市"}
                loc = results[0]
                fc = await client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": loc["latitude"],
                        "longitude": loc["longitude"],
                        "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                        "current": "temperature_2m,weather_code",
                        "timezone": "auto",
                        "forecast_days": 7,
                    },
                )
                fc.raise_for_status()
                data = fc.json() or {}
                return {
                    "available": True,
                    "city": loc.get("name") or city,
                    "country": loc.get("country") or "",
                    "current": data.get("current") or {},
                    "daily": data.get("daily") or {},
                }
        except Exception as exc:
            return {"available": False, "city": city, "reason": redact_text(str(exc))}

    async def _fetch_market_quote(self, symbol: str) -> Dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                # 1. 加密货币快捷分支
                if symbol in ("BTC", "ETH", "SOL", "BTC-USD", "ETH-USD"):
                    coin_map = {"BTC": "bitcoin", "BTC-USD": "bitcoin", "ETH": "ethereum", "ETH-USD": "ethereum", "SOL": "solana"}
                    cid = coin_map[symbol]
                    resp = await client.get(
                        "https://api.coingecko.com/api/v3/simple/price",
                        params={"ids": cid, "vs_currencies": "usd,cny", "include_24hr_change": "true"},
                    )
                    resp.raise_for_status()
                    return {"available": True, "symbol": symbol, "source": "coingecko", "quote": (resp.json() or {}).get(cid) or {}}

                # 2. 汇率快捷分支 e.g. USDCNY
                if len(symbol) == 6 and symbol.isalpha():
                    base, quote = symbol[:3], symbol[3:]
                    resp = await client.get(f"https://open.er-api.com/v6/latest/{base}")
                    resp.raise_for_status()
                    rates = (resp.json() or {}).get("rates") or {}
                    if quote in rates:
                        return {"available": True, "symbol": symbol, "source": "er-api", "rate": rates[quote]}

                # 3. 股票（Yahoo Finance 免 Key 图表接口）
                resp = await client.get(
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{quote_plus(symbol)}",
                    params={"range": "5d", "interval": "1d"},
                    headers={"User-Agent": "JarvisDesktop/3.0"},
                )
                resp.raise_for_status()
                chart = ((resp.json() or {}).get("chart") or {}).get("result") or []
                if not chart:
                    return {"available": False, "symbol": symbol, "reason": "无行情数据"}
                meta = chart[0].get("meta") or {}
                closes = (((chart[0].get("indicators") or {}).get("quote") or [{}])[0].get("close")) or []
                return {
                    "available": True,
                    "symbol": symbol,
                    "currency": meta.get("currency"),
                    "price": meta.get("regularMarketPrice"),
                    "previous_close": meta.get("chartPreviousClose"),
                    "history_5d": [round(float(x), 4) for x in closes if x is not None],
                }
        except Exception as exc:
            return {"available": False, "symbol": symbol, "reason": redact_text(str(exc))}

    async def _web_search(self, query: str) -> Dict[str, Any]:
        if not query:
            return {"results": []}
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
                resp = await client.get(
                    "https://html.duckduckgo.com/html/",
                    params={"q": query},
                    headers={"User-Agent": "Mozilla/5.0 JarvisDesktop/3.0"},
                )
                resp.raise_for_status()
                body = resp.text
                links = re.findall(
                    r'<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)</a>',
                    body,
                    re.IGNORECASE,
                )
                snippets = re.findall(
                    r'<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)</a>',
                    body,
                    re.IGNORECASE,
                )
                results = []
                for idx, (href, raw_title) in enumerate(links[:5]):
                    ok, _ = is_safe_public_url(href)
                    if not ok:
                        continue
                    title = neutralize_untrusted_text(raw_title, max_len=160)
                    snip = neutralize_untrusted_text(snippets[idx] if idx < len(snippets) else "", max_len=300)
                    results.append({"title": title, "url": href, "snippet": snip})
                return {"query": query, "results": results}
        except Exception as exc:
            return {"query": query, "results": [], "reason": redact_text(str(exc))}

    async def _web_fetch(self, url: str) -> Dict[str, Any]:
        ok, reason = is_safe_public_url(url)
        if not ok:
            raise BadRequest("ssrf_blocked", f"拒绝访问不安全 URL: {reason}")
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
                resp = await client.get(url, headers={"User-Agent": "JarvisDesktop/3.0"})
                resp.raise_for_status()
                text = neutralize_untrusted_text(resp.text, max_len=MAX_WEB_TEXT_CHARS)
                return {"url": url, "status": resp.status_code, "content": text}
        except Exception as exc:
            return {"url": url, "error": redact_text(str(exc)), "content": ""}

    async def stream_send(
        self,
        *,
        session_id: Optional[str],
        message: str,
        model_id: Optional[str] = None,
        reasoning_effort: Optional[str] = None,
        web_search_mode: Optional[str] = None,
        attachments: Optional[List[Dict[str, Any]]] = None,
        sandbox_mode: Optional[str] = None,
        workspace_path: Optional[str] = None,
    ) -> AsyncIterator[Tuple[str, Dict[str, Any]]]:
        """Run the JAI-01 + v3.2.2 Agent pipeline and yield ``(event_name, data_dict)`` SSE tuples."""
        clean_msg = str(message or "").strip()
        raw_atts = attachments or []
        if not clean_msg and not raw_atts:
            raise BadRequest("invalid_request", "消息不能为空")

        eff_sandbox = normalize_sandbox_mode(sandbox_mode)
        cfg = self.desktop.store.config
        eff_effort = reasoning_effort or cfg.jai_reasoning_effort or "medium"
        eff_web = web_search_mode or cfg.jai_web_search_mode or "auto"
        eff_model_id = (model_id or cfg.jai_default_model_id or "").strip()

        executor = getattr(self.desktop, "agent_executor", None)
        resolved_ws = executor.resolve_workspace(workspace_path) if executor is not None else None
        plugin_ctx: Dict[str, Any] = {}
        if executor is not None:
            try:
                plugin_ctx = executor.build_context_injection(message=clean_msg, workspace=resolved_ws)
            except Exception:
                plugin_ctx = {}

        source_thread = "main"

        sessions: ChatSessionStore = self.desktop.chat_sessions
        if session_id:
            session = sessions.get_session(session_id)
        else:
            session = sessions.create_session(
                model_id=eff_model_id,
                reasoning_effort=eff_effort,
                web_search_mode=eff_web,
            )
            session_id = session["session_id"]

        # 解析附件：图片仅作多模态输入不入 JME，文档提取文本注入本轮上下文
        doc_texts: List[str] = []
        image_urls: List[str] = []
        att_meta: List[Dict[str, Any]] = []
        for att in raw_atts[:8]:
            if not isinstance(att, dict):
                continue
            kind = str(att.get("kind") or "file").lower()
            name = str(att.get("name") or "attachment")[:120]
            content = str(att.get("content") or "")
            if kind == "image" or content.startswith("data:image/"):
                if content.startswith("data:image/"):
                    image_urls.append(content)
                att_meta.append({"kind": "image", "name": name})
            else:
                extracted = extract_document_text(name, content, is_base64=bool(att.get("is_base64")))
                doc_texts.append(f"[附件 {name}]\n{extracted}")
                att_meta.append({"kind": "document", "name": name})

        sessions.append_message(
            session_id,
            "user",
            clean_msg or f"[发送了 {len(att_meta)} 个附件]",
            attachments_meta=att_meta,
            model_id=eff_model_id,
        )

        run_id = f"jai_{uuid.uuid4().hex[:14]}"
        run = JaiRun(
            run_id=run_id,
            session_id=session_id,
            sandbox_mode=eff_sandbox,
            workspace_path=str(resolved_ws) if resolved_ws is not None else None,
            source_thread=source_thread,
        )
        with self._lock:
            self._runs[run_id] = run

        steps: List[Dict[str, Any]] = []
        try:
            yield ("session", {"run_id": run_id, "session_id": session_id, "sandbox_mode": eff_sandbox, "source_thread": source_thread})

            # Fast path for /skills slash command
            if plugin_ctx.get("skills_command") and executor is not None:
                listing = executor.format_skills_listing(workspace=resolved_ws)
                st_sk = {"id": "skills", "title": "列出可用 Agent Skills", "status": "done", "tool": "skills_catalog", "source_thread": source_thread}
                steps.append(st_sk)
                yield ("step", {"run_id": run_id, "step": st_sk})
                yield ("delta", {"run_id": run_id, "text": listing})
                saved_msg = sessions.append_message(session_id, "assistant", listing, steps=steps, route="skills", model_id=eff_model_id)
                yield ("done", {"run_id": run_id, "session_id": session_id, "message": saved_msg, "steps": steps, "route": "skills"})
                return

            # 1. 意图分流（快模型优先）
            is_cloud_model = eff_model_id.startswith("cloud:")
            if is_cloud_model:
                cloud_model_name = eff_model_id[len("cloud:") :].strip() or "jarvis-fast"
                main_model = {
                    "provider_id": "jarvis-cloud",
                    "model_id": cloud_model_name,
                    "api_type": "jarvis_cloud",
                    "is_cloud": True,
                }
                fast_model = main_model
            else:
                main_model = self.desktop.models.resolve_runtime_model(eff_model_id or None)
                fast_model = (
                    self.desktop.models.resolve_runtime_model(cfg.jai_fast_model_id)
                    if cfg.jai_fast_model_id
                    else main_model
                )

            prior_messages = (session.get("messages") or [])[:-1]
            followup_city = detect_weather_followup_city(prior_messages, clean_msg)

            route = classify_intent_heuristic(clean_msg, web_mode=eff_web, has_attachments=bool(doc_texts or image_urls))
            if followup_city:
                route = "plan_and_act"
            elif not is_cloud_model and fast_model and route == "direct_chat" and len(clean_msg) > 24:
                try:
                    route_raw = await self.llm_caller(
                        fast_model,
                        [
                            {
                                "role": "system",
                                "content": "只输出一个词分类用户意图：direct_chat（闲聊/常识）、memory_qa（记忆检索/保存）、plan_and_act（需工具/联网/行情/天气/计算/项目任务）。",
                            },
                            {"role": "user", "content": clean_msg[:500]},
                        ],
                        0.0,
                    )
                    candidate = route_raw.strip().lower().split()[0] if route_raw.strip() else ""
                    if candidate in INTENT_VALUES:
                        route = candidate
                except Exception:
                    pass

            for loaded_sk in plugin_ctx.get("loaded_skills") or []:
                st_ls = {
                    "id": f"skill_{loaded_sk['slug']}",
                    "title": f"按需加载 Skill：${loaded_sk['slug']}",
                    "status": "done",
                    "tool": "skill_load",
                    "source_thread": source_thread,
                }
                steps.append(st_ls)
                yield ("step", {"run_id": run_id, "step": st_ls})

            step_route = {"id": "route", "title": f"意图分流：{route}", "status": "done", "source_thread": source_thread}
            steps.append(step_route)
            yield ("route", {"run_id": run_id, "route": route, "step": step_route})

            if run.cancelled:
                yield ("done", {"run_id": run_id, "session_id": session_id, "cancelled": True, "steps": steps})
                return

            tool_observations: List[Dict[str, Any]] = []
            step_budget = 0

            # 2. 按路由执行有界步骤（MAX_STEPS = 8）
            if route == "memory_qa" and step_budget < MAX_STEPS:
                step_budget += 1
                t0 = asyncio.get_event_loop().time()
                mem_res = await self.execute_tool("memory_search", {"query": clean_msg, "limit": 6}, sandbox_mode=eff_sandbox, workspace_path=run.workspace_path, run=run)
                dt_ms = int((asyncio.get_event_loop().time() - t0) * 1000)
                tool_observations.append({"tool": "memory_search", "result": mem_res})
                st = {
                    "id": f"s{step_budget}",
                    "title": f"检索 JME 记忆（命中 {mem_res.get('count', 0)} 条）",
                    "status": "done",
                    "tool": "memory_search",
                    "duration_ms": dt_ms,
                    "source_thread": source_thread,
                }
                steps.append(st)
                yield ("step", {"run_id": run_id, "step": st})

                if any(k in clean_msg for k in ("记住", "存一下", "记下来", "写入记忆")):
                    step_budget += 1
                    t0 = asyncio.get_event_loop().time()
                    write_res = await self.execute_tool("memory_write", {"content": clean_msg, "memory_type": "EPISODIC"}, sandbox_mode=eff_sandbox, workspace_path=run.workspace_path, run=run)
                    dt_ms = int((asyncio.get_event_loop().time() - t0) * 1000)
                    tool_observations.append({"tool": "memory_write", "result": write_res})
                    st_w = {
                        "id": f"s{step_budget}",
                        "title": "已脱敏写入 JME 记忆",
                        "status": "done",
                        "tool": "memory_write",
                        "duration_ms": dt_ms,
                        "source_thread": source_thread,
                    }
                    steps.append(st_w)
                    yield ("step", {"run_id": run_id, "step": st_w})

            elif route == "plan_and_act":
                planned_calls = self._plan_tool_calls(clean_msg, eff_web, followup_city=followup_city)
                for call in planned_calls:
                    if run.cancelled or step_budget >= MAX_STEPS:
                        break
                    tname = call["tool"]
                    targs = call["args"]
                    perm = TOOL_PERMISSIONS.get(tname, "L3")

                    # 硬编码 L2/L3 审批闸门
                    if perm in ("L2", "L3"):
                        approval_id = f"apr_{uuid.uuid4().hex[:10]}"
                        pending = PendingApproval(
                            approval_id=approval_id,
                            tool=tname,
                            permission=perm,
                            summary=f"请求执行 {perm} 工具 `{tname}`",
                            args=targs,
                            source_thread=source_thread,
                        )
                        run.pending_approval = pending
                        st_wait = {
                            "id": f"s{step_budget + 1}",
                            "title": f"等待人工批准 {tname} ({perm})",
                            "status": "awaiting_approval",
                            "approval_id": approval_id,
                            "tool": tname,
                            "source_thread": source_thread,
                        }
                        steps.append(st_wait)
                        yield (
                            "approval_required",
                            {
                                "run_id": run_id,
                                "approval_id": approval_id,
                                "tool": tname,
                                "permission": perm,
                                "summary": pending.summary,
                                "args": targs,
                                "source_thread": source_thread,
                            },
                        )
                        try:
                            await asyncio.wait_for(pending.event.wait(), timeout=APPROVAL_TIMEOUT_SECONDS)
                        except asyncio.TimeoutError:
                            pending.decision = "reject"
                        run.pending_approval = None
                        if run.cancelled or pending.decision != "approve":
                            st_wait["status"] = "rejected"
                            st_wait["title"] = f"已拒绝 {tname}"
                            yield ("step", {"run_id": run_id, "step": st_wait})
                            tool_observations.append({"tool": tname, "rejected": True})
                            continue
                        st_wait["status"] = "done"
                        st_wait["title"] = f"已批准执行 {tname}"
                        yield ("step", {"run_id": run_id, "step": st_wait})

                    step_budget += 1
                    t0 = asyncio.get_event_loop().time()
                    res = await self._execute_with_retry(tname, targs, sandbox_mode=eff_sandbox, workspace_path=run.workspace_path, run=run)
                    dt_ms = int((asyncio.get_event_loop().time() - t0) * 1000)
                    tool_observations.append({"tool": tname, "result": res})
                    st_t = {
                        "id": f"s{step_budget}",
                        "title": f"调用 {tname}",
                        "status": "done",
                        "tool": tname,
                        "duration_ms": dt_ms,
                        "args_preview": json.dumps(targs, ensure_ascii=False)[:400],
                        "result_preview": json.dumps(res, ensure_ascii=False)[:700],
                        "source_thread": source_thread,
                    }
                    steps.append(st_t)
                    yield ("step", {"run_id": run_id, "step": st_t})

                    # 自动两步深读：web_search 后在预算内抓 Top 1-2 网页正文
                    if tname == "web_search" and isinstance(res.get("results"), list):
                        for hit in res["results"][:2]:
                            if step_budget >= MAX_STEPS or run.cancelled:
                                break
                            url = hit.get("url")
                            if not url:
                                continue
                            step_budget += 1
                            t0f = asyncio.get_event_loop().time()
                            fetched = await self._execute_with_retry("web_fetch", {"url": url}, sandbox_mode=eff_sandbox, workspace_path=run.workspace_path, run=run)
                            dt_f = int((asyncio.get_event_loop().time() - t0f) * 1000)
                            tool_observations.append({"tool": "web_fetch", "url": url, "result": fetched})
                            st_f = {
                                "id": f"s{step_budget}",
                                "title": f"深读网页 {hit.get('title', '')[:24]}",
                                "status": "done",
                                "tool": "web_fetch",
                                "duration_ms": dt_f,
                                "source_thread": source_thread,
                            }
                            steps.append(st_f)
                            yield ("step", {"run_id": run_id, "step": st_f})

            if run.cancelled:
                yield ("done", {"run_id": run_id, "session_id": session_id, "cancelled": True, "steps": steps})
                return

            # 3. 构造回答上下文（direct_chat 不注入冗长工具/图表协议）
            answer_text = ""
            cloud_balance_credits: Optional[float] = None
            if main_model is None:
                if tool_observations:
                    answer_text = self._format_offline_tool_answer(tool_observations)
                else:
                    answer_text = "尚未配置可用的对话模型。请前往「设置 → 模型管理」添加并启用模型。"
            elif main_model.get("is_cloud") and self.llm_caller is default_http_llm_caller:
                llm_messages = self._build_llm_messages(
                    session=session,
                    user_message=clean_msg,
                    route=route,
                    doc_texts=doc_texts,
                    image_urls=image_urls,
                    tool_observations=tool_observations,
                    plugin_ctx=plugin_ctx,
                )
                chunks: List[str] = []
                async for piece in self.desktop.cloud_account.stream_chat_completion(
                    model_id=str(main_model["model_id"]),
                    messages=llm_messages,
                    temperature=0.4,
                ):
                    if run.cancelled:
                        break
                    chunks.append(piece)
                    yield ("delta", {"run_id": run_id, "text": piece})
                answer_text = "".join(chunks)
                cloud_balance_credits = self.desktop.cloud_account.refresh_quota_safe()
            else:
                llm_messages = self._build_llm_messages(
                    session=session,
                    user_message=clean_msg,
                    route=route,
                    doc_texts=doc_texts,
                    image_urls=image_urls,
                    tool_observations=tool_observations,
                    plugin_ctx=plugin_ctx,
                )
                answer_text = await self._call_llm_with_retry(main_model, llm_messages)
                # 流式分片输出 delta
                chunk_size = 48
                for idx in range(0, len(answer_text), chunk_size):
                    if run.cancelled:
                        break
                    yield ("delta", {"run_id": run_id, "text": answer_text[idx : idx + chunk_size]})
                    await asyncio.sleep(0)

            saved_msg = sessions.append_message(
                session_id,
                "assistant",
                answer_text,
                steps=steps,
                route=route,
                model_id=eff_model_id if is_cloud_model else (main_model.get("model_id") if main_model else ""),
            )
            done_payload: Dict[str, Any] = {
                "run_id": run_id,
                "session_id": session_id,
                "message": saved_msg,
                "steps": steps,
                "route": route,
            }
            if cloud_balance_credits is not None:
                done_payload["cloud_balance_credits"] = cloud_balance_credits
            yield ("done", done_payload)
        except CloudInsufficientCreditsError as exc:
            LOGGER.info("jai_chat run %s insufficient cloud credits", run_id)
            yield ("error", {"run_id": run_id, "code": "insufficient_credits", "message": exc.message})
        except ApiError as exc:
            LOGGER.warning("jai_chat run %s api error: %s", run_id, exc.code)
            yield ("error", {"run_id": run_id, "code": exc.code, "message": redact_text(exc.message)})
        except Exception as exc:
            safe_err = redact_text(str(exc)) or "对话执行失败"
            LOGGER.warning("jai_chat run %s failed: %s", run_id, safe_err)
            yield ("error", {"run_id": run_id, "code": "chat_failed", "message": safe_err})
        finally:
            with self._lock:
                self._runs.pop(run_id, None)

    def _plan_tool_calls(self, message: str, web_mode: str, *, followup_city: str = "") -> List[Dict[str, Any]]:
        text = str(message or "")
        low = text.lower()
        calls: List[Dict[str, Any]] = []

        # 显式 URL 抓取
        urls = re.findall(r"https?://[^\s<>\"']+", text)
        for u in urls[:2]:
            calls.append({"tool": "web_fetch", "args": {"url": u}})

        if followup_city:
            calls.append({"tool": "weather_forecast", "args": {"city": followup_city}})
        elif any(k in low for k in ("天气", "气温", "下雨")):
            city = extract_weather_city(text)
            if city:
                calls.append({"tool": "weather_forecast", "args": {"city": city}})
            else:
                calls.append({"tool": "memory_search", "args": {"query": "城市 位置 常驻 所在地", "limit": 4}})

        if any(k in low for k in ("花费", "成本", "预算", "cc switch", "token")):
            calls.append({"tool": "cost_summary", "args": {"days": 30}})

        if any(k in low for k in ("股价", "股票", "汇率", "比特币", "btc", "eth", "行情")):
            m = re.search(r"\b([A-Za-z]{2,6}(?:-[A-Za-z]{3})?)\b", text)
            sym = m.group(1).upper() if m else ("BTC" if "比特币" in low else "AAPL")
            calls.append({"tool": "market_quote", "args": {"symbol": sym}})

        if any(k in low for k in ("计算", "算一下", "复利", "月供")) or re.fullmatch(r"[\d\s+\-*/().%]+", text.strip()):
            expr = text.strip()
            if not re.fullmatch(r"[\d\s+\-*/().%]+", expr):
                m = re.search(r"([0-9][0-9\s+\-*/().%]{2,})", text)
                expr = m.group(1).strip() if m else ""
            if expr:
                calls.append({"tool": "smart_calc", "args": {"expression": expr}})

        if any(k in low for k in ("派发", "bridge", "帮我在项目", "运行项目")):
            projects = self.desktop.config.allowed_workspaces
            pid = projects[0].id if projects else "default"
            calls.append({"tool": "bridge_dispatch", "args": {"project_id": pid, "prompt": text[:1000]}})

        if any(k in low for k in ("找文件", "搜文件", "找视频", "搜视频", "在线看", "播放电脑")):
            kind = "video" if any(k in low for k in ("视频", "电影", "片", "mp4")) else "all"
            calls.append({"tool": "file_search", "args": {"query": text[:80], "kind": kind, "limit": 10}})

        if any(k in low for k in ("扫描垃圾", "扫描电脑垃圾", "清理电脑垃圾", "清理垃圾")):
            calls.append({"tool": "cleanup_scan", "args": {"min_age_days": 30}})

        if urls and any(k in low for k in ("下载", "保存文件")):
            calls.append({"tool": "download_file", "args": {"url": urls[0]}})

        if not calls and should_auto_web_search(text, web_mode):
            calls.append({"tool": "web_search", "args": {"query": text[:160]}})

        return calls[:MAX_STEPS]

    async def _execute_with_retry(
        self,
        name: str,
        args: Dict[str, Any],
        *,
        sandbox_mode: str = "workspace-write",
        workspace_path: Optional[str] = None,
        run: Optional[JaiRun] = None,
    ) -> Dict[str, Any]:
        last_err = ""
        for _ in range(MAX_RETRIES):
            try:
                return await self.execute_tool(
                    name,
                    args,
                    sandbox_mode=sandbox_mode,
                    workspace_path=workspace_path,
                    run=run,
                )
            except BadRequest as exc:
                return {"error": exc.message}
            except Exception as exc:
                last_err = redact_text(str(exc))
        return {"error": last_err or "工具执行失败"}

    async def _call_llm_with_retry(self, model: Dict[str, Any], messages: List[Dict[str, Any]]) -> str:
        last_err: Optional[Exception] = None
        for _ in range(MAX_RETRIES):
            try:
                return await self.llm_caller(model, messages, 0.4)
            except Exception as exc:
                last_err = exc
        raise RuntimeError(redact_text(str(last_err)) or "模型调用失败")

    def _build_llm_messages(
        self,
        *,
        session: Dict[str, Any],
        user_message: str,
        route: str,
        doc_texts: List[str],
        image_urls: List[str],
        tool_observations: List[Dict[str, Any]],
        plugin_ctx: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        sys_parts = ["你是 Jarvis Desktop 的桌面智能助手。", TALK_NORMAL_SYSTEM]
        if isinstance(plugin_ctx, dict):
            agents_md = (plugin_ctx.get("agents_md") or {}).get("combined")
            if agents_md:
                sys_parts.append(f"[项目规范 AGENTS.md]\n{agents_md}")
            skills_prompt = (plugin_ctx.get("skills_catalog") or {}).get("prompt")
            if skills_prompt:
                sys_parts.append(skills_prompt)
            for sk in plugin_ctx.get("loaded_skills") or []:
                sys_parts.append(f"[已激活 Skill: ${sk['slug']}]\n{sk['body']}")
        if route != "direct_chat":
            sys_parts.append(
                "当需要展示结构化指标、对比、折线/柱状图或待办清单时，可使用 ```jarvis-viz JSON 块"
                "（支持 metric_grid/bar_chart/line_chart/breakdown_bar/comparison_table/timeline_steps/checklist/key_value_card）；"
                "当需要丰富交互式视觉卡片时可使用 ```jarvis-ui HTML 块。"
            )
        messages: List[Dict[str, Any]] = [{"role": "system", "content": "\n".join(sys_parts)}]
        for hist in (session.get("messages") or [])[-8:]:
            role = hist.get("role")
            if role in ("user", "assistant") and hist.get("content"):
                messages.append({"role": role, "content": str(hist["content"])[:4000]})

        user_blocks: List[str] = []
        if user_message:
            user_blocks.append(user_message)
        if doc_texts:
            user_blocks.append("\n\n".join(doc_texts))
        if tool_observations:
            obs_json = json.dumps(tool_observations, ensure_ascii=False)[:10_000]
            user_blocks.append(f"[工具观测结果]\n{obs_json}")

        combined_text = "\n\n".join(user_blocks)
        if image_urls:
            content_parts: List[Dict[str, Any]] = [{"type": "text", "text": combined_text or "请分析附带图片。"}]
            for url in image_urls[:4]:
                content_parts.append({"type": "image_url", "image_url": {"url": url}})
            messages.append({"role": "user", "content": content_parts})
        else:
            messages.append({"role": "user", "content": combined_text})
        return messages

    @staticmethod
    def _format_offline_tool_answer(observations: List[Dict[str, Any]]) -> str:
        lines = ["当前未配置对话模型，以下为本地工具直接返回结果："]
        for obs in observations:
            lines.append(f"- `{obs.get('tool')}`: {json.dumps(obs.get('result', obs), ensure_ascii=False)[:600]}")
        return "\n".join(lines)
