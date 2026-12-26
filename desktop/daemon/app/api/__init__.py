"""Router assembly: three auth tiers, one versioned surface.

*Tier 1 — public* (no credential at all)

    ``/health``                      the console renders "daemon reachable" before
                                     it holds a token;
    ``/pairing/claim``               the QR code's one-shot code *is* the credential;
    ``/discovery/beacon``            the phone's ``/24`` sweep must find us before
                                     it has anything;
    ``/discovery/announce``          hands the caller a private watch channel;
    ``/discovery/events``            that channel (guarded by the watch token);
    ``/discovery/leave``             same;
    ``/pairing/respond``             same — the phone proves it holds the channel.

*Tier 2 — console or device bearer*

    memory, projects, agent runs, cost, JME. The phone is a real client of these
    after pairing, so they accept either credential.

*Tier 3 — console bearer only*

    settings writes, pairing-console endpoints, the JME importer, the discovery
    device list, and credential revocation. A phone in somebody's pocket must not
    be able to register a workspace or import a database from an arbitrary path.

The tier split lives here rather than in each router so it can be read in one
place: adding a route to the wrong list is then a visible mistake, not an
invisible one.
"""
from __future__ import annotations

from typing import Callable

from fastapi import APIRouter, Depends

from . import bridge, chat, codex, cost, discovery, files, jme, memory, models, ops, pairing, permissions, plugins, projects, schedules, system

API_PREFIX = "/api/v1"

#: Routers a paired phone may call (tier 2): memory + projects + agents + cost + files + ops.
DEVICE_REACHABLE = (jme, memory, cost, models, bridge, projects, schedules, files, ops)

#: Routers reserved for the desktop console (tier 3).
CONSOLE_ONLY = (system, pairing, discovery, chat, permissions, plugins, codex)


def build_api_router(
    auth_dependency: Callable,
    principal_dependency: Callable = None,
    console_dependency: Callable = None,
) -> APIRouter:
    """Assemble the surface.

    ``principal_dependency`` authenticates either credential and reports which
    one; when omitted (old call sites, tests), every protected router falls back
    to the console-only dependency so nothing silently widens.

    ``console_dependency`` recognises *both* credentials and then rejects the device
    one with ``403`` instead of ``401`` —— a phone hitting a console route must not be
    told its token expired, or it will ask the operator to pair again.
    """
    principal = principal_dependency or auth_dependency
    console_guard = console_dependency or auth_dependency
    api = APIRouter(prefix=API_PREFIX)

    # Tier 1: exactly these, no bearer.
    api.include_router(system.health_router)
    api.include_router(pairing.public_router)
    api.include_router(discovery.public_router)
    api.include_router(files.public_router)

    # Tier 2: a phone is a legitimate client here.
    for module in DEVICE_REACHABLE:
        router = getattr(module, "router", None)
        if router is not None:
            api.include_router(router, dependencies=[Depends(principal)])

    # Tier 2.5: a module may expose a console-only *half* (the JME importer reads an
    # arbitrary path). Included with the console guard even though the module is
    # otherwise device-reachable.
    for module in DEVICE_REACHABLE:
        extra = getattr(module, "console_router", None)
        if extra is not None:
            api.include_router(extra, dependencies=[Depends(console_guard)])

    # Tier 3: console only.
    for module in CONSOLE_ONLY:
        router = getattr(module, "router", None)
        if router is not None:
            api.include_router(router, dependencies=[Depends(console_guard)])

    return api


__all__ = ["build_api_router", "API_PREFIX", "DEVICE_REACHABLE", "CONSOLE_ONLY"]
