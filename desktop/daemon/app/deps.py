"""Shared FastAPI dependencies: two credential kinds, one auth surface.

There are exactly two principals from now on:

``console``
    the long-lived machine token from ``~/.jarvis-desktop/token``. It can change
    settings, register workspaces, mint pairing codes and import an old JME
    database.

``device``
    a token minted when a phone completed LAN pairing. It can read/write memory,
    list projects, start and watch agent runs, and read cost — and nothing else.
    See ``services/devices.py`` for why the two are not the same thing.

A device token is refused by every console-only route (``/settings`` writes,
``/pairing/qr``, ``/jme/import``), so a phone that is lost or lent cannot
reconfigure the desktop or read an arbitrary path.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Literal, Optional

from fastapi import Header, Request

from .config import ConfigStore
from .errors import ApiError, Unauthorized
from .security import parse_bearer, token_matches

PrincipalKind = Literal["console", "device"]


@dataclass(frozen=True)
class Principal:
    """Who is calling. ``kind`` decides what is reachable, never the route."""

    kind: PrincipalKind
    device_id: Optional[str] = None
    phone_id: Optional[str] = None

    @property
    def is_console(self) -> bool:
        return self.kind == "console"


def get_app_state(request: Request) -> Any:
    return request.app.state.desktop


def get_store(request: Request) -> ConfigStore:
    return request.app.state.desktop.store


def build_auth_dependency(store: ConfigStore) -> Callable:
    """Bearer auth for console-only routes.

    A non-ASCII header can never escape as a 500: :func:`token_matches` is a
    total function over arbitrary text, and the failure path always raises
    :class:`Unauthorized` (HTTP 401).
    """

    async def dependency(
        authorization: Optional[str] = Header(default=None),
        x_api_token: Optional[str] = Header(default=None),
    ) -> str:
        candidate = parse_bearer(authorization)
        if candidate is None:
            candidate = parse_bearer(x_api_token)
        expected = store.config.api_token
        if not token_matches(candidate, expected):
            raise Unauthorized()
        return candidate or ""

    return dependency


def build_principal_dependency(desktop: Any) -> Callable:
    """Authenticate *either* credential kind and report which one it was.

    Order matters: the console token is compared first. It is one constant-time
    comparison, so a console client pays nothing, and a device token can never
    shadow the machine credential even if a digest collided by accident.
    """

    store: ConfigStore = desktop.store
    devices = getattr(desktop, "devices", None)

    async def dependency(
        authorization: Optional[str] = Header(default=None),
        x_api_token: Optional[str] = Header(default=None),
    ) -> Principal:
        candidate = parse_bearer(authorization)
        if candidate is None:
            candidate = parse_bearer(x_api_token)
        if token_matches(candidate, store.config.api_token):
            return Principal(kind="console")
        device = devices.verify(candidate) if devices is not None else None
        if device is None:
            raise Unauthorized()
        try:
            # Any authenticated device call is proof of life: keep the phone warm so
            # the console's device list reflects reality without extra polling.
            devices.touch(device.device_id)
        except Exception:  # pragma: no cover - presence is best-effort
            pass
        organizer = getattr(desktop, "memory_organizer", None)
        if organizer is not None:
            organizer.trigger_background(
                reason="device_connect", debounce_seconds=2.0, respect_cooldown=True
            )
        return Principal(kind="device", device_id=device.device_id, phone_id=device.phone_id)

    return dependency


def require_console(principal: Principal) -> None:
    """Guard for routes a paired phone must never reach."""
    if not principal.is_console:
        raise ApiError(
            403,
            "console_only",
            "该操作需要在电脑端控制台完成，已配对的手机无权调用",
        )


def build_console_dependency(desktop: Any) -> Callable:
    """Authenticate either credential kind, then require the console one.

    The status code is the point of this function. A route guarded by plain
    :func:`build_auth_dependency` answers ``401`` to a *valid* device token, and the
    phone client treats ``401`` as "my token went stale, re-pair" —— so a phone that
    simply touched a console-only route would nag the operator to pair again. Here a
    device token is recognised and then refused with ``403``, which the client can
    read as "not for me" and stop retrying.

    An unknown/garbage credential is still ``401``: we must not tell an unauthenticated
    caller that the token it guessed happens to be a phone token.
    """

    principal_dependency = build_principal_dependency(desktop)

    async def dependency(
        authorization: Optional[str] = Header(default=None),
        x_api_token: Optional[str] = Header(default=None),
    ) -> Principal:
        principal = await principal_dependency(
            authorization=authorization, x_api_token=x_api_token
        )
        require_console(principal)
        return principal

    return dependency


def auth_ok(store: ConfigStore, authorization: Optional[str], x_api_token: Optional[str] = None) -> bool:
    candidate = parse_bearer(authorization) or parse_bearer(x_api_token)
    return token_matches(candidate, store.config.api_token)


__all__ = [
    "Principal",
    "auth_ok",
    "build_auth_dependency",
    "build_console_dependency",
    "build_principal_dependency",
    "get_app_state",
    "get_store",
    "require_console",
]
