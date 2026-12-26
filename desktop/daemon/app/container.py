"""Process-wide wiring: one object holds every service the routers need."""
from __future__ import annotations

from typing import Any, Optional

from .adapters.registry import AdapterRegistry
from .audit import AuditLog
from .config import ConfigStore
from .codex import CodexAppServerBridge
from .plugins import PluginRegistry, SkillsLoader
from .plugins.executor import AgentExecutor
from .services.bridge_engine import BridgeEngine
from .services.cloud_account import CloudAccountService
from .services.devices import DEVICES_FILENAME, DeviceRegistry
from .services.discovery import DiscoveryService
from .services.embedded_jme import EmbeddedJme
from .services.jai_chat import CHAT_SESSIONS_FILENAME, ChatSessionStore, JaiChatEngine
from .services.jme_proxy import JmeProxy
from .services.mac_ops import MacOpsService
from .services.mac_permissions import MacPermissionsService
from .services.media_files import MediaFilesService
from .services.memory_organizer import MemoryOrganizerService
from .services.model_registry import ModelRegistry
from .services.pairing import PairingService
from .services.scheduler import SchedulerService
from .services.sessions import SESSIONS_FILENAME, SessionStore
from .sysinfo import platform_label, platform_name, runtime_info


class DesktopApp:
    """Service container stored on ``app.state.desktop``."""

    def __init__(
        self,
        store: Optional[ConfigStore] = None,
        *,
        registry: Optional[AdapterRegistry] = None,
        jme_transport: Any = None,
        jme_store: Optional[EmbeddedJme] = None,
        cloud_transport: Any = None,
    ) -> None:
        self.store = store or ConfigStore()
        self.audit = AuditLog(self.store.audit_path)
        self.registry = registry or AdapterRegistry()
        self.jme = JmeProxy(self.store, transport=jme_transport)
        #V2-UNIFIED: the embedded store is the default memory backend. The proxy
        # above stays for operators who point ``jme_base_url`` at a real JME.
        self.jme_store = jme_store or EmbeddedJme(
            self.store.home / "jme" / "embedded.db", audit=self.audit
        )
        self.models = ModelRegistry(self.store)
        self.engine = BridgeEngine(self.store, self.registry, audit=self.audit, models=self.models)
        self.pairing = PairingService(audit=self.audit)
        #V2-UNIFIED module C: LAN discovery + desktop-initiated pairing. The
        # device registry holds the credentials those pairings mint; it is the
        # only place a phone's token is ever materialised, and only as a digest.
        self.devices = DeviceRegistry(self.store.home / DEVICES_FILENAME, audit=self.audit)
        self.discovery = DiscoveryService(audit=self.audit)
        #V2-UNIFIED module D: remote-agent conversations. Kept out of the JME on
        # purpose — a chat transcript is transport state, not long-term memory.
        self.sessions = SessionStore(self.store.home / SESSIONS_FILENAME)
        self.chat_sessions = ChatSessionStore(self.store.home / CHAT_SESSIONS_FILENAME)
        self.jai_chat = JaiChatEngine(self)
        self.memory_organizer = MemoryOrganizerService(self)
        self.scheduler = SchedulerService(self)
        self.media_files = MediaFilesService(self.store, audit=self.audit)
        self.mac_ops = MacOpsService(self.store, audit=self.audit)
        self.mac_permissions = MacPermissionsService(self.store)
        self.cloud_account = CloudAccountService(self.store, transport=cloud_transport)
        self.plugins = PluginRegistry(self.store.home)
        self.skills = SkillsLoader(self.plugins.plugins_root, registry=self.plugins)
        self.agent_executor = AgentExecutor(self)
        self.codex_bridge = CodexAppServerBridge(self)

    # ------------------------------------------------------------------ helpers
    @property
    def config(self):
        return self.store.config

    def pending_sync_count(self) -> int:
        """Records the phone has not pulled yet (0 when unknown, never invented)."""
        try:
            return self.jme_store.pending_sync_count()
        except Exception:
            return 0

    def helath_snapshot(self) -> dict:  # pragma: no cover - alias safety net
        return self.health_snapshot()

    def health_snapshot(self) -> dict:
        from . import __version__

        apps = self.registry.discover()
        try:
            jme_status = self.jme_store.status()
            jme_connected = bool(jme_status.get("connected", False))
            jme_backend = str(jme_status.get("backend") or "embedded")
            jme_memory_count = int(jme_status.get("memory_count") or 0)
        except Exception:
            jme_connected = False
            jme_backend = "embedded"
            jme_memory_count = 0
        active_runs_count = 0
        try:
            from .services.bridge_engine import ACTIVE_STATES

            runs = self.engine.list_runs(limit=50).get("runs") or []
            active_runs_count = sum(1 for r in runs if r.get("status") in ACTIVE_STATES)
        except Exception:
            active_runs_count = 0

        today_cost_usd = 0.0
        today_cost_cny = 0.0
        try:
            from .services.cc_switch import build_summary, resolve_db_path

            db_path = resolve_db_path(self.store.config.cc_switch_db_path)
            if db_path.is_file():
                summary = build_summary(
                    db_path,
                    days=1,
                    budget_daily_usd=self.store.config.budget_daily_usd,
                    budget_monthly_usd=self.store.config.budget_monthly_usd,
                    usd_to_cny_rate=self.store.config.usd_to_cny_rate,
                )
                budget = summary.get("budget") or {}
                today_cost_usd = float(budget.get("today_cost_usd") or 0.0)
                today_cost_cny = float(budget.get("today_cost_cny") or 0.0)
        except Exception:
            today_cost_usd = 0.0
            today_cost_cny = 0.0

        morning_briefing_enabled = False
        latest_briefing_at = None
        scheduler = getattr(self, "scheduler", None)
        if scheduler is not None:
            try:
                briefing_info = scheduler.briefing_status_summary()
                morning_briefing_enabled = bool(briefing_info.get("enabled"))
                latest_briefing_at = briefing_info.get("latest_at")
            except Exception:
                pass

        return {
            "status": "ok",
            "version": __version__,
            "platform": platform_name(),
            "platform_label": platform_label(),
            "runtime": runtime_info(),
            "node_id": self.store.config.node_id,
            "device_name": self.store.config.device_name,
            "jme_connected": jme_connected,
            "jme_backend": jme_backend,
            "jme_memory_count": jme_memory_count,
            "cc_switch_available": self.cc_switch_available(),
            "paired_devices": self.paired_device_count(),
            "active_runs_count": active_runs_count,
            "today_cost_usd": round(today_cost_usd, 6),
            "today_cost_cny": round(today_cost_cny, 2),
            "morning_briefing_enabled": morning_briefing_enabled,
            "latest_briefing_at": latest_briefing_at,
            "detected_apps": [
                {
                    "name": info.name,
                    "label": info.label,
                    "available": info.available,
                    "version": info.version,
                    "status": info.status,
                }
                for info in apps
            ],
            "listen": {
                "host": self.store.config.listen_host,
                "port": self.store.config.listen_port,
            },
        }

    def paired_device_count(self) -> int:
        """Live (non-revoked) phone credentials; 0 when the file is unreadable."""
        try:
            return int(self.devices.list_devices()["active_count"])
        except Exception:
            return 0

    def cc_switch_available(self) -> bool:
        from .services.cc_switch import resolve_db_path

        path = resolve_db_path(self.store.config.cc_switch_db_path)
        try:
            return path.is_file()
        except OSError:
            return False

    def shutdown(self) -> None:
        try:
            self.media_files.shutdown()
        except Exception:
            pass
        try:
            self.mac_ops.shutdown()
        except Exception:
            pass
        try:
            self.codex_bridge.shutdown()
        except Exception:
            pass
        try:
            self.engine.shutdown()
        except Exception:
            pass
