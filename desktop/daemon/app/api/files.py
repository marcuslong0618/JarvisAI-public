"""Authorized file search and HTTP 206 range-streaming endpoints."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, Iterator, Optional, Tuple

from fastapi import APIRouter, Request, Response
from fastapi.responses import FileResponse, StreamingResponse

from ..container import DesktopApp
from ..errors import ApiError, BadRequest, Forbidden
from ..services.media_files import TEXT_PREVIEW_EXTS, guess_mime_type

router = APIRouter(prefix="/files", tags=["files"])
console_router = APIRouter(prefix="/files", tags=["files-console"])
public_router = APIRouter(prefix="/files", tags=["files-stream"])

CHUNK_SIZE = 64 * 1024
MAX_PREVIEW_BYTES = 64 * 1024
_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _parse_range_header(header_value: str, file_size: int) -> Optional[Tuple[int, int]]:
    """Parse single byte-range header. Returns (start, end) inclusive, or None."""
    raw = str(header_value or "").strip()
    if not raw:
        return None
    if "," in raw:
        raw = raw.split(",", 1)[0].strip()
    match = _RANGE_RE.match(raw)
    if not match:
        raise ApiError(416, "range_not_satisfiable", "无效的 Range 请求头")
    start_str, end_str = match.group(1), match.group(2)
    if file_size <= 0:
        raise ApiError(416, "range_not_satisfiable", "空文件不支持分片读取")
    if not start_str and not end_str:
        raise ApiError(416, "range_not_satisfiable", "无效的 Range 范围")
    if not start_str:
        suffix_len = int(end_str)
        if suffix_len <= 0:
            raise ApiError(416, "range_not_satisfiable", "无效的 Range 后缀长度")
        start = max(0, file_size - suffix_len)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1
    if start >= file_size or end < start:
        raise ApiError(416, "range_not_satisfiable", "Range 超出文件大小范围")
    end = min(end, file_size - 1)
    return start, end


def _iter_file_range(path: Path, start: int, length: int) -> Iterator[bytes]:
    remaining = length
    with open(path, "rb") as handle:
        handle.seek(start)
        while remaining > 0:
            chunk = handle.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def _ensure_file_readable(path: Path) -> None:
    """Verify the file can actually be opened before streaming so PermissionError becomes 403."""
    try:
        with open(path, "rb"):
            pass
    except PermissionError as exc:
        raise Forbidden(
            "file_permission_denied",
            "该文件无读取权限（可能是外接磁盘权限位为 0000 或 macOS 隐私权限未开启）",
        ) from exc


@router.get("/search")
def search_files(
    request: Request,
    q: str = "",
    kind: str = "all",
    limit: int = 30,
    source: str = "",
    dedupe: bool = True,
    cluster_versions: bool = True,
) -> Dict[str, Any]:
    return _desktop(request).media_files.search_files(
        query=q,
        kind=kind,
        limit=limit,
        source=source,
        dedupe=dedupe,
        cluster_versions=cluster_versions,
    )


@router.get("/roots")
def list_search_roots(request: Request) -> Dict[str, Any]:
    return _desktop(request).media_files.list_fast_roots()


@console_router.post("/roots/add")
def add_search_root(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return _desktop(request).media_files.add_fast_root(str(body.get("path") or ""))


@console_router.post("/roots/remove")
def remove_search_root(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return _desktop(request).media_files.remove_fast_root(str(body.get("path") or ""))


@router.post("/roots/rescan")
def rescan_search_roots(request: Request) -> Dict[str, Any]:
    return _desktop(request).media_files.rescan_fast_roots()


@router.get("/index-status")
def get_index_status(request: Request) -> Dict[str, Any]:
    return _desktop(request).media_files.fast_index_status()


@router.post("/locate")
def locate_file_endpoint(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return _desktop(request).media_files.locate_authorized_file(str(body.get("path") or ""))


@router.post("/open")
def open_file_endpoint(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return _desktop(request).media_files.open_authorized_file(str(body.get("path") or ""))


@router.post("/copy")
def copy_file_endpoint(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    return _desktop(request).media_files.copy_authorized_file(str(body.get("path") or ""))


@router.get("/diff")
def diff_files_endpoint(
    request: Request,
    a: str = "",
    b: str = "",
) -> Dict[str, Any]:
    return _desktop(request).media_files.diff_authorized_files(a, b)


@router.get("/browse")
def browse_files(
    request: Request,
    root_id: str = "",
    path: str = "",
    kind: str = "all",
    sort: str = "time",
) -> Dict[str, Any]:
    return _desktop(request).media_files.browse_directory(
        root_id=root_id or None,
        rel_path=path,
        kind=kind,
        sort=sort,
    )


@router.post("/stream-token")
def create_stream_token(
    request: Request,
    payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    file_id = body.get("file_id")
    path = body.get("path")
    return _desktop(request).media_files.issue_stream_token(
        file_id=str(file_id) if file_id is not None else None,
        path=str(path) if path is not None else None,
    )


@public_router.get("/stream/{stream_token}")
@public_router.get("/stream/{stream_token}/{filename}")
def stream_file(request: Request, stream_token: str, filename: str = "") -> Response:
    rec = _desktop(request).media_files.resolve_token(stream_token)
    _ensure_file_readable(rec.path)
    file_size = rec.path.stat().st_size
    range_header = request.headers.get("range")
    parsed_range = _parse_range_header(range_header, file_size) if range_header else None

    if parsed_range is not None:
        start, end = parsed_range
        content_length = end - start + 1
        headers = {
            "Accept-Ranges": "bytes",
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Content-Length": str(content_length),
            "Cache-Control": "private, max-age=300",
        }
        return StreamingResponse(
            _iter_file_range(rec.path, start, content_length),
            status_code=206,
            media_type=rec.mime_type,
            headers=headers,
        )

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
        "Cache-Control": "private, max-age=300",
    }
    return StreamingResponse(
        _iter_file_range(rec.path, 0, file_size),
        status_code=200,
        media_type=rec.mime_type,
        headers=headers,
    )


@public_router.get("/hls/{stream_token}/{segment}")
def stream_hls_segment(request: Request, stream_token: str, segment: str) -> FileResponse:
    svc = _desktop(request).media_files
    rec = svc.resolve_token(stream_token)
    target = svc.hls.ensure_hls_segment(rec, segment)
    media_type = (
        "application/vnd.apple.mpegurl"
        if segment.endswith(".m3u8")
        else "video/mp2t"
        if segment.endswith(".ts")
        else guess_mime_type(target)
    )
    return FileResponse(target, media_type=media_type)


@public_router.get("/preview/{stream_token}")
def preview_file(request: Request, stream_token: str) -> Any:
    rec = _desktop(request).media_files.resolve_token(stream_token)
    _ensure_file_readable(rec.path)
    ext = rec.path.suffix.lower()
    if rec.kind == "image":
        file_size = rec.path.stat().st_size
        return StreamingResponse(
            _iter_file_range(rec.path, 0, file_size),
            status_code=200,
            media_type=rec.mime_type,
            headers={"Content-Length": str(file_size)},
        )

    if ext in TEXT_PREVIEW_EXTS:
        with open(rec.path, "rb") as handle:
            raw = handle.read(MAX_PREVIEW_BYTES + 1)
        truncated = len(raw) > MAX_PREVIEW_BYTES
        text = raw[:MAX_PREVIEW_BYTES].decode("utf-8", errors="replace")
        return {
            "kind": "text",
            "name": rec.name,
            "mime_type": rec.mime_type,
            "size_bytes": rec.size_bytes,
            "content": text,
            "truncated": truncated,
        }

    if ext == ".pdf":
        return {
            "kind": "pdf",
            "name": rec.name,
            "mime_type": rec.mime_type,
            "size_bytes": rec.size_bytes,
            "content": f"PDF 文件：{rec.name}（{rec.size_bytes} 字节）。当前轻量预览模式仅展示元信息。",
            "truncated": False,
        }

    return {
        "kind": rec.kind,
        "name": rec.name,
        "mime_type": rec.mime_type,
        "size_bytes": rec.size_bytes,
        "content": f"媒体文件：{rec.name}，请使用在线播放入口。",
        "truncated": False,
    }


__all__ = ["router", "console_router", "public_router"]
