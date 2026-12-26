"""Transparent OpenAI Responses API <-> Chat Completions proxy for ``codex app-server``.

Allows ``codex app-server`` (which requires ``wire_api = "responses"``) to run
seamlessly against JarvisHub (``https://api.trumpcard.cn/v1/chat/completions``)
or any local BYOK OpenAI-compatible ``/v1/chat/completions`` provider (e.g. DeepSeek).

Security invariants:
- Mounted under Tier 3 console-auth ``codex.router`` so unauthorized callers are rejected.
- Upstream API keys / Cloud JWTs are resolved strictly in memory and never logged or written to disk.
- All error messages pass ``redact_text``.
"""
from __future__ import annotations

import json
import logging
import threading
import uuid
from collections import OrderedDict
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

import httpx

from ..security import redact_text

LOGGER = logging.getLogger("jarvis.desktop.codex.proxy")

DEFAULT_UPSTREAM_CHAT_BASE = "https://api.trumpcard.cn/v1"
_MAX_REASONING_CACHE = 512
_REASONING_LOCK = threading.RLock()
_REASONING_CACHE: "OrderedDict[str, str]" = OrderedDict()


def _cache_reasoning(call_id: str, reasoning: str) -> None:
    if not call_id:
        return
    with _REASONING_LOCK:
        _REASONING_CACHE[call_id] = reasoning
        _REASONING_CACHE.move_to_end(call_id)
        while len(_REASONING_CACHE) > _MAX_REASONING_CACHE:
            _REASONING_CACHE.popitem(last=False)


def _lookup_reasoning(call_ids: List[str]) -> Optional[str]:
    with _REASONING_LOCK:
        for cid in call_ids:
            if cid in _REASONING_CACHE:
                return _REASONING_CACHE[cid]
    return None


def resolve_upstream_chat_target(
    desktop: Any,
    model_id: Optional[str] = None,
) -> Dict[str, str]:
    """Resolve upstream ``/chat/completions`` endpoint, model name, and bearer key in memory."""
    bridge = getattr(desktop, "codex_bridge", None)
    active_id = getattr(bridge, "active_model_id", None) if bridge is not None else None
    clean_id = str(active_id or model_id or desktop.store.config.jai_default_model_id or "").strip()

    if clean_id.startswith("cloud:"):
        cloud_model = clean_id[len("cloud:") :].strip() or "gpt-5"
        cloud_base = str(getattr(desktop.store.config, "cloud_base_url", "") or "").strip().rstrip("/")
        if not cloud_base or "127.0.0.1" in cloud_base or "localhost" in cloud_base:
            base_v1 = DEFAULT_UPSTREAM_CHAT_BASE
        else:
            base_v1 = cloud_base if cloud_base.endswith("/v1") else f"{cloud_base}/v1"
        token = ""
        try:
            cloud = getattr(desktop, "cloud_account", None)
            if cloud is not None and hasattr(cloud, "get_valid_access_token"):
                token = str(cloud.get_valid_access_token() or "")
        except Exception:
            token = ""
        return {
            "endpoint": f"{base_v1}/chat/completions",
            "model": cloud_model or "gpt-5",
            "api_key": token,
        }

    # Try resolving BYOK model by exact entry id or by model_id string.
    candidates = [clean_id, str(model_id or "").strip()]
    for cand in candidates:
        if not cand:
            continue
        try:
            rt = desktop.models.resolve_runtime_model(cand)
            if isinstance(rt, dict) and rt.get("base_url"):
                raw_base = str(rt["base_url"]).strip().rstrip("/")
                if raw_base.endswith("/chat/completions"):
                    endpoint = raw_base
                elif raw_base.endswith("/v1"):
                    endpoint = f"{raw_base}/chat/completions"
                else:
                    endpoint = f"{raw_base}/v1/chat/completions"
                return {
                    "endpoint": endpoint,
                    "model": str(rt.get("model_id") or cand),
                    "api_key": str(rt.get("api_key") or ""),
                }
        except Exception:
            pass

    # Fallback: match enabled local model by its model_id field (e.g. "deepseek-flash").
    req_model = str(model_id or clean_id or "").strip()
    if req_model:
        try:
            for prov in desktop.models.list_providers():
                if not prov.get("enabled"):
                    continue
                for m in prov.get("models") or []:
                    if m.get("enabled") and m.get("model_id") == req_model:
                        rt = desktop.models.resolve_runtime_model(m["id"])
                        if isinstance(rt, dict) and rt.get("base_url"):
                            raw_base = str(rt["base_url"]).strip().rstrip("/")
                            endpoint = (
                                raw_base
                                if raw_base.endswith("/chat/completions")
                                else (f"{raw_base}/chat/completions" if raw_base.endswith("/v1") else f"{raw_base}/v1/chat/completions")
                            )
                            return {
                                "endpoint": endpoint,
                                "model": str(rt.get("model_id") or req_model),
                                "api_key": str(rt.get("api_key") or ""),
                            }
        except Exception:
            pass

    # Last fallback: default cloud or first available runtime model.
    try:
        rt = desktop.models.resolve_runtime_model(None)
        if isinstance(rt, dict) and rt.get("base_url"):
            raw_base = str(rt["base_url"]).strip().rstrip("/")
            endpoint = (
                raw_base
                if raw_base.endswith("/chat/completions")
                else (f"{raw_base}/chat/completions" if raw_base.endswith("/v1") else f"{raw_base}/v1/chat/completions")
            )
            return {
                "endpoint": endpoint,
                "model": str(rt.get("model_id") or req_model or "gpt-5"),
                "api_key": str(rt.get("api_key") or ""),
            }
    except Exception:
        pass

    return {
        "endpoint": f"{DEFAULT_UPSTREAM_CHAT_BASE}/chat/completions",
        "model": req_model or "gpt-5",
        "api_key": "",
    }


def _extract_content_parts(content: Any) -> Any:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return str(content or "")
    texts: List[str] = []
    parts: List[Dict[str, Any]] = []
    has_image = False
    for item in content:
        if isinstance(item, str):
            texts.append(item)
            parts.append({"type": "text", "text": item})
        elif isinstance(item, dict):
            itype = str(item.get("type") or "")
            if itype in ("input_text", "output_text", "text"):
                txt = str(item.get("text") or "")
                texts.append(txt)
                parts.append({"type": "text", "text": txt})
            elif itype == "input_image" and item.get("image_url"):
                has_image = True
                url = item["image_url"]
                parts.append(
                    {
                        "type": "image_url",
                        "image_url": url if isinstance(url, dict) else {"url": str(url)},
                    }
                )
    if has_image:
        return parts
    return "".join(texts)


def convert_responses_to_chat_request(
    payload: Dict[str, Any],
    *,
    override_model: Optional[str] = None,
    endpoint: str = "",
) -> Dict[str, Any]:
    """Convert an OpenAI Responses API payload into a Chat Completions request."""
    messages: List[Dict[str, Any]] = []
    instructions = str(payload.get("instructions") or "").strip()
    if instructions:
        messages.append({"role": "system", "content": instructions})

    is_deepseek = "deepseek" in str(endpoint).lower() or "deepseek" in str(override_model or payload.get("model") or "").lower()

    raw_input = payload.get("input")
    if isinstance(raw_input, str):
        messages.append({"role": "user", "content": raw_input})
    elif isinstance(raw_input, list):
        pending_tool_calls: List[Dict[str, Any]] = []

        def flush_tool_calls() -> None:
            nonlocal pending_tool_calls
            if pending_tool_calls:
                call_ids = [str(tc.get("id") or "") for tc in pending_tool_calls]
                cached_rc = _lookup_reasoning(call_ids)
                # Merge with immediately preceding plain assistant message in the same turn
                # so DeepSeek never sees an assistant message missing reasoning_content.
                if (
                    messages
                    and messages[-1].get("role") == "assistant"
                    and "tool_calls" not in messages[-1]
                ):
                    msg_obj = messages[-1]
                    msg_obj["tool_calls"] = pending_tool_calls
                else:
                    msg_obj = {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": pending_tool_calls,
                    }
                    messages.append(msg_obj)
                if cached_rc is not None:
                    msg_obj["reasoning_content"] = cached_rc
                elif is_deepseek and "reasoning_content" not in msg_obj:
                    msg_obj["reasoning_content"] = ""
                pending_tool_calls = []

        for item in raw_input:
            if isinstance(item, str):
                flush_tool_calls()
                messages.append({"role": "user", "content": item})
                continue
            if not isinstance(item, dict):
                continue

            itype = str(item.get("type") or "")
            if itype == "function_call":
                call_id = str(item.get("call_id") or item.get("id") or f"call_{uuid.uuid4().hex[:12]}")
                pending_tool_calls.append(
                    {
                        "id": call_id,
                        "type": "function",
                        "function": {
                            "name": str(item.get("name") or ""),
                            "arguments": str(item.get("arguments") or "{}"),
                        },
                    }
                )
                continue

            flush_tool_calls()

            if itype == "function_call_output":
                out_val = item.get("output")
                out_str = out_val if isinstance(out_val, str) else json.dumps(out_val, ensure_ascii=False)
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": str(item.get("call_id") or ""),
                        "content": out_str,
                    }
                )
                continue

            role = str(item.get("role") or "user").lower()
            if role == "developer":
                role = "system"
            if role not in ("system", "user", "assistant", "tool"):
                role = "user"
            content = _extract_content_parts(item.get("content"))
            msg_entry: Dict[str, Any] = {"role": role, "content": content}
            if role == "assistant" and is_deepseek:
                msg_entry["reasoning_content"] = ""
            messages.append(msg_entry)

        flush_tool_calls()

    chat_req: Dict[str, Any] = {
        "model": str(override_model or payload.get("model") or "gpt-5"),
        "messages": messages or [{"role": "user", "content": ""}],
        "stream": bool(payload.get("stream", True)),
    }

    if payload.get("temperature") is not None:
        chat_req["temperature"] = payload["temperature"]
    if payload.get("max_output_tokens") is not None:
        chat_req["max_tokens"] = payload["max_output_tokens"]

    raw_tools = payload.get("tools")
    if isinstance(raw_tools, list) and raw_tools:
        chat_tools: List[Dict[str, Any]] = []
        for t in raw_tools:
            if not isinstance(t, dict):
                continue
            # Only convert standard function tools; filter out Responses-specific
            # built-ins (web_search, custom, local_shell, namespace, etc.)
            if t.get("type") != "function":
                continue
            if isinstance(t.get("function"), dict):
                fn_src = t["function"]
                name = str(fn_src.get("name") or "").strip()
                if not name:
                    continue
                fn_def: Dict[str, Any] = {
                    "name": name,
                    "parameters": fn_src.get("parameters") or {"type": "object", "properties": {}},
                }
                if fn_src.get("description"):
                    fn_def["description"] = str(fn_src["description"])
                chat_tools.append({"type": "function", "function": fn_def})
            elif t.get("name"):
                name = str(t["name"]).strip()
                if not name:
                    continue
                fn_def = {
                    "name": name,
                    "parameters": t.get("parameters") or {"type": "object", "properties": {}},
                }
                if t.get("description"):
                    fn_def["description"] = str(t["description"])
                chat_tools.append({"type": "function", "function": fn_def})
        if chat_tools:
            chat_req["tools"] = chat_tools

    if "tools" in chat_req and payload.get("tool_choice") is not None:
        chat_req["tool_choice"] = payload["tool_choice"]

    return chat_req


def _sse_frame(event_name: str, data: Dict[str, Any]) -> bytes:
    payload = json.dumps({"type": event_name, **data}, ensure_ascii=False)
    return f"event: {event_name}\ndata: {payload}\n\n".encode("utf-8")


async def stream_chat_chunks_as_responses_sse(
    chunks: AsyncIterator[Dict[str, Any]],
    *,
    model: str,
) -> AsyncIterator[bytes]:
    """Translate an async stream of Chat Completions chunks into Responses API SSE bytes."""
    resp_id = f"resp_{uuid.uuid4().hex[:16]}"
    msg_item_id = f"msg_{uuid.uuid4().hex[:16]}"

    base_resp = {
        "id": resp_id,
        "object": "response",
        "status": "in_progress",
        "model": model,
        "output": [],
    }
    yield _sse_frame("response.created", {"response": base_resp})
    yield _sse_frame("response.in_progress", {"response": base_resp})

    text_started = False
    text_closed = False
    text_parts: List[str] = []
    reasoning_parts: List[str] = []
    text_output_index = 0
    next_output_index = 0

    # Active tool calls indexed by stream tool_call index
    tool_states: Dict[int, Dict[str, Any]] = {}
    completed_outputs: List[Dict[str, Any]] = []
    usage_obj: Optional[Dict[str, Any]] = None

    def close_text_item() -> Optional[List[bytes]]:
        nonlocal text_closed
        if not text_started or text_closed:
            return None
        text_closed = True
        full_text = "".join(text_parts)
        item_done = {
            "id": msg_item_id,
            "type": "message",
            "status": "completed",
            "role": "assistant",
            "content": [{"type": "output_text", "text": full_text, "annotations": []}],
        }
        completed_outputs.append(item_done)
        return [
            _sse_frame(
                "response.output_text.done",
                {"item_id": msg_item_id, "output_index": text_output_index, "content_index": 0, "text": full_text},
            ),
            _sse_frame(
                "response.content_part.done",
                {
                    "item_id": msg_item_id,
                    "output_index": text_output_index,
                    "content_index": 0,
                    "part": {"type": "output_text", "text": full_text, "annotations": []},
                },
            ),
            _sse_frame(
                "response.output_item.done",
                {"output_index": text_output_index, "item": item_done},
            ),
        ]

    async for chunk in chunks:
        if not isinstance(chunk, dict):
            continue
        if isinstance(chunk.get("usage"), dict):
            usage_obj = chunk["usage"]

        choices = chunk.get("choices") or []
        if not choices or not isinstance(choices[0], dict):
            continue
        delta = choices[0].get("delta") or {}
        if not isinstance(delta, dict):
            continue

        rc_piece = delta.get("reasoning_content")
        if isinstance(rc_piece, str) and rc_piece:
            reasoning_parts.append(rc_piece)

        content_piece = delta.get("content")
        if isinstance(content_piece, str) and content_piece:
            if not text_started:
                text_started = True
                text_output_index = next_output_index
                next_output_index += 1
                yield _sse_frame(
                    "response.output_item.added",
                    {
                        "output_index": text_output_index,
                        "item": {
                            "id": msg_item_id,
                            "type": "message",
                            "status": "in_progress",
                            "role": "assistant",
                            "content": [],
                        },
                    },
                )
                yield _sse_frame(
                    "response.content_part.added",
                    {
                        "item_id": msg_item_id,
                        "output_index": text_output_index,
                        "content_index": 0,
                        "part": {"type": "output_text", "text": "", "annotations": []},
                    },
                )
            text_parts.append(content_piece)
            yield _sse_frame(
                "response.output_text.delta",
                {
                    "item_id": msg_item_id,
                    "output_index": text_output_index,
                    "content_index": 0,
                    "delta": content_piece,
                },
            )

        raw_tcs = delta.get("tool_calls")
        if isinstance(raw_tcs, list):
            closed_frames = close_text_item()
            if closed_frames:
                for fr in closed_frames:
                    yield fr
            for tc in raw_tcs:
                if not isinstance(tc, dict):
                    continue
                idx = int(tc.get("index") or 0)
                st = tool_states.get(idx)
                fn = tc.get("function") if isinstance(tc.get("function"), dict) else {}
                if st is None:
                    out_idx = next_output_index
                    next_output_index += 1
                    item_id = f"fc_{uuid.uuid4().hex[:14]}"
                    call_id = str(tc.get("id") or f"call_{uuid.uuid4().hex[:12]}")
                    name = str(fn.get("name") or "")
                    st = {
                        "output_index": out_idx,
                        "item_id": item_id,
                        "call_id": call_id,
                        "name": name,
                        "args": [],
                    }
                    tool_states[idx] = st
                    yield _sse_frame(
                        "response.output_item.added",
                        {
                            "output_index": out_idx,
                            "item": {
                                "id": item_id,
                                "type": "function_call",
                                "status": "in_progress",
                                "call_id": call_id,
                                "name": name,
                                "arguments": "",
                            },
                        },
                    )
                else:
                    if fn.get("name") and not st["name"]:
                        st["name"] = str(fn["name"])
                    if tc.get("id") and st["call_id"].startswith("call_"):
                        st["call_id"] = str(tc["id"])

                arg_delta = fn.get("arguments")
                if isinstance(arg_delta, str) and arg_delta:
                    st["args"].append(arg_delta)
                    yield _sse_frame(
                        "response.function_call_arguments.delta",
                        {
                            "item_id": st["item_id"],
                            "output_index": st["output_index"],
                            "delta": arg_delta,
                        },
                    )

    closed_frames = close_text_item()
    if closed_frames:
        for fr in closed_frames:
            yield fr

    full_reasoning = "".join(reasoning_parts)
    for idx in sorted(tool_states.keys()):
        st = tool_states[idx]
        if full_reasoning:
            _cache_reasoning(st["call_id"], full_reasoning)
        full_args = "".join(st["args"]) or "{}"
        yield _sse_frame(
            "response.function_call_arguments.done",
            {"item_id": st["item_id"], "output_index": st["output_index"], "arguments": full_args},
        )
        fc_done = {
            "id": st["item_id"],
            "type": "function_call",
            "status": "completed",
            "call_id": st["call_id"],
            "name": st["name"],
            "arguments": full_args,
        }
        completed_outputs.append(fc_done)
        yield _sse_frame(
            "response.output_item.done",
            {"output_index": st["output_index"], "item": fc_done},
        )

    final_resp: Dict[str, Any] = {
        "id": resp_id,
        "object": "response",
        "status": "completed",
        "model": model,
        "output": completed_outputs,
    }
    if usage_obj is not None:
        final_resp["usage"] = {
            "input_tokens": int(usage_obj.get("prompt_tokens") or 0),
            "output_tokens": int(usage_obj.get("completion_tokens") or 0),
            "total_tokens": int(usage_obj.get("total_tokens") or 0),
        }
    yield _sse_frame("response.completed", {"response": final_resp})


async def _iter_upstream_chat_chunks(
    endpoint: str,
    headers: Dict[str, str],
    chat_req: Dict[str, Any],
    *,
    transport: Any = None,
) -> AsyncIterator[Dict[str, Any]]:
    timeout = httpx.Timeout(connect=15.0, read=300.0, write=30.0, pool=15.0)
    async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
        async with client.stream("POST", endpoint, headers=headers, json=chat_req) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode("utf-8", errors="replace")
                raise RuntimeError(f"上游模型请求失败 (HTTP {resp.status_code}): {redact_text(body[:400])}")
            ctype = (resp.headers.get("content-type") or "").lower()
            if "text/event-stream" not in ctype:
                raw = await resp.aread()
                data = json.loads(raw.decode("utf-8"))
                choices = data.get("choices") or []
                if choices and isinstance(choices[0], dict):
                    msg = choices[0].get("message") or {}
                    synthetic: Dict[str, Any] = {"choices": [{"delta": {}}]}
                    if msg.get("content"):
                        synthetic["choices"][0]["delta"]["content"] = msg["content"]
                    if msg.get("tool_calls"):
                        synthetic["choices"][0]["delta"]["tool_calls"] = [
                            {"index": i, **tc} for i, tc in enumerate(msg["tool_calls"])
                        ]
                    if data.get("usage"):
                        synthetic["usage"] = data["usage"]
                    yield synthetic
                return

            async for raw_line in resp.aiter_lines():
                line = raw_line.strip()
                if not line or not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload == "[DONE]":
                    break
                try:
                    obj = json.loads(payload)
                    if isinstance(obj, dict):
                        yield obj
                except ValueError:
                    continue


async def proxy_responses_stream(
    desktop: Any,
    payload: Dict[str, Any],
    *,
    model_id: Optional[str] = None,
    transport: Any = None,
) -> AsyncIterator[bytes]:
    """End-to-end Responses -> Chat Completions -> Responses SSE generator."""
    target = resolve_upstream_chat_target(desktop, model_id=model_id)
    chat_req = convert_responses_to_chat_request(
        payload,
        override_model=target["model"],
        endpoint=target["endpoint"],
    )
    chat_req["stream"] = True
    headers = {"Content-Type": "application/json", "Accept": "text/event-stream"}
    if target["api_key"]:
        headers["Authorization"] = f"Bearer {target['api_key']}"

    try:
        chunks = _iter_upstream_chat_chunks(
            target["endpoint"],
            headers,
            chat_req,
            transport=transport,
        )
        async for frame in stream_chat_chunks_as_responses_sse(chunks, model=target["model"]):
            yield frame
    except Exception as exc:
        err_msg = redact_text(str(exc)) or "上游代理请求失败"
        LOGGER.warning("responses-proxy upstream failure (%s): %s", target["endpoint"], err_msg)
        yield _sse_frame(
            "response.failed",
            {
                "response": {
                    "id": f"resp_err_{uuid.uuid4().hex[:12]}",
                    "object": "response",
                    "status": "failed",
                    "model": target["model"],
                    "error": {"code": "responses_proxy_error", "message": err_msg},
                    "output": [],
                }
            },
        )
