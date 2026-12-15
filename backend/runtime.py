"""Shared backend runtime: database, agent bridge, analysis, alerts, logs, broadcast."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from config import (
    ACTION_ALLOWLIST,
    AGENT_WS_URL,
    BACKEND_VERSION,
    DEFAULT_SETTINGS,
    DISRUPTIVE_ACTIONS,
    LOG_CATEGORIES,
    LOG_SEVERITIES,
    SETTING_CHOICES,
)
from database.db import Database
from intelligence.engine import build_analysis
from intelligence.report import build_report
from monitoring.history import HistoryStore
from token_store import load_or_create_token
from websocket.agent_bridge import AgentBridge
from websocket.manager import FrontendHub

log = logging.getLogger("nexus.runtime")


class NexusRuntime:
    def __init__(self, db: Database, hub: FrontendHub):
        self.db = db
        self.hub = hub
        self.settings: dict[str, Any] = db.get_all_settings()
        self.history = HistoryStore(db, int(self.settings.get("history_retention_points", 3600)))
        self.inventory: dict[str, Any] | None = db.get_latest_snapshot()["payload"] if db.get_latest_snapshot() else None
        self.telemetry: dict[str, Any] | None = None
        self.analysis: dict[str, Any] | None = None
        self.last_telemetry_at: float | None = None
        self._session_announced = False
        self._log_counter = 0
        self._analysis_lock = asyncio.Lock()
        self.agent = AgentBridge(
            url=AGENT_WS_URL,
            token=load_or_create_token(),
            on_telemetry=self.on_telemetry,
            on_hardware=self.on_hardware,
            on_status=self.on_status,
            on_log=self.emit_log,
        )
        self.agent.set_auto_connect(bool(self.settings.get("auto_connect", True)))
        if self.inventory:
            self.analysis = build_analysis(self.inventory, None, self.history.recent(180), self.settings)

    # ---------------- Logging ----------------
    async def emit_log(self, category: str, severity: str, message: str, details: Any = None) -> dict[str, Any]:
        if category not in LOG_CATEGORIES:
            category = "system"
        if severity not in LOG_SEVERITIES:
            severity = "info"
        entry = self.db.add_log(category, severity, message, details)
        self._log_counter += 1
        if self._log_counter % 50 == 0:
            self.db.prune_logs(5000)
        await self.hub.broadcast({"type": "log", "data": entry})
        return entry

    # ---------------- Agent lifecycle ----------------
    def status_payload(self) -> dict[str, Any]:
        agent = self.agent
        return {
            "agent_connected": bool(agent.connected),
            "agent_url": AGENT_WS_URL,
            "agent_hostname": agent.agent_hostname,
            "agent_version": agent.agent_version,
            "connected_at": agent.connected_at,
            "last_seen": agent.last_seen,
            "last_telemetry_at": self.last_telemetry_at,
            "last_error": agent.last_error,
            "backend_version": BACKEND_VERSION,
            "frontend_clients": self.hub.count,
        }

    async def broadcast_status(self) -> None:
        await self.hub.broadcast({"type": "status", "data": self.status_payload()})

    async def on_status(self, connected: bool) -> None:
        if connected:
            await self.broadcast_status()
        else:
            self._session_announced = False
            await self.broadcast_status()

    async def on_hardware(self, inventory: dict[str, Any]) -> None:
        if not isinstance(inventory, dict) or not inventory:
            return
        first = not self._session_announced
        self.inventory = inventory
        self.db.add_snapshot(inventory)
        if first:
            system = inventory.get("system") or {}
            cpu = inventory.get("cpu") or {}
            memory = inventory.get("memory") or {}
            gpu = inventory.get("gpu") or {}
            await self.emit_log(
                "agent", "success",
                f"Desktop Agent connected — {system.get('hostname') or 'local computer'} (agent v{self.agent.agent_version or 'unknown'})",
                {"hostname": system.get("hostname"), "agent_version": self.agent.agent_version, "url": AGENT_WS_URL},
            )
            summary = {
                "cpu": cpu.get("model"), "cores_physical": cpu.get("cores_physical"), "cores_logical": cpu.get("cores_logical"),
                "memory_bytes": memory.get("total_bytes"), "memory_generation": memory.get("generation"),
                "gpu": gpu.get("primary_name"),
                "drives": [f"{d.get('letter')} {d.get('model')} ({d.get('media_type')})" for d in (inventory.get("storage") or {}).get("drives", [])],
                "battery_health_percent": (inventory.get("battery") or {}).get("health_percent"),
                "limitations": len(inventory.get("limitations") or []),
            }
            await self.emit_log("hardware", "info", f"Hardware detection completed for {system.get('manufacturer') or ''} {system.get('model') or ''}".strip(), summary)
            self._session_announced = True
            await self.agent.set_interval(int(self.settings.get("refresh_rate_ms", 1000)))
            await self.broadcast_status()
        await self.hub.broadcast({"type": "hardware", "data": inventory})
        await self.recompute_analysis(broadcast=True, sync_alerts=first)

    async def on_telemetry(self, telemetry: dict[str, Any]) -> None:
        if not isinstance(telemetry, dict) or "cpu" not in telemetry or "memory" not in telemetry:
            return
        self.telemetry = telemetry
        self.last_telemetry_at = time.time()
        self.history.append(telemetry)
        if self.inventory is None:
            return
        async with self._analysis_lock:
            analysis = build_analysis(self.inventory, telemetry, self.history.recent(180), self.settings)
            self.analysis = analysis
        await self.hub.broadcast({"type": "telemetry", "data": telemetry})
        await self.hub.broadcast({"type": "analysis", "data": analysis})
        await self.sync_alerts(analysis)

    async def sync_alerts(self, analysis: dict[str, Any]) -> None:
        insights = (analysis.get("insights") or {}).get("items") or []
        result = self.db.sync_alerts(insights)
        if result["changed"]:
            await self.hub.broadcast({"type": "alerts", "data": result["alerts"]})
        for item in result["activated"]:
            severity = item.get("severity")
            if severity in ("critical", "warning"):
                log_severity = "error" if severity == "critical" else "warning"
                await self.emit_log("warning", log_severity, f"Alert raised: {item['title']}", {"key": item["key"], "message": item["message"]})
                await self.hub.broadcast({"type": "toast", "data": {"kind": severity, "title": item["title"], "message": item["message"]}})
        for item in result["resolved"]:
            await self.emit_log("warning", "info", f"Alert cleared: {item['title']}", {"key": item["key"]})

    async def recompute_analysis(self, broadcast: bool = True, sync_alerts: bool = False) -> dict[str, Any] | None:
        if self.inventory is None:
            return None
        async with self._analysis_lock:
            self.analysis = build_analysis(self.inventory, self.telemetry, self.history.recent(180), self.settings)
        if broadcast:
            await self.hub.broadcast({"type": "analysis", "data": self.analysis})
        if sync_alerts and self.telemetry is not None:
            await self.sync_alerts(self.analysis)
        return self.analysis

    # ---------------- Bootstrap ----------------
    async def bootstrap_payload(self) -> dict[str, Any]:
        return {
            "server_time": time.time(),
            "settings": self.settings,
            "status": self.status_payload(),
            "inventory": self.inventory,
            "telemetry": self.telemetry,
            "analysis": self.analysis,
            "history": self.history.recent(180),
            "logs": self.db.get_logs(limit=150),
            "alerts": self.db.get_alerts(limit=150, include_resolved=True),
            "shortcuts": self.db.list_shortcuts(),
            "launcher": self.db.get_launcher_prefs(),
            "options": {
                "setting_choices": SETTING_CHOICES,
                "actions": sorted(ACTION_ALLOWLIST),
                "disruptive_actions": sorted(DISRUPTIVE_ACTIONS),
                "defaults": DEFAULT_SETTINGS,
            },
        }

    # ---------------- Settings ----------------
    async def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        if not patch:
            return self.settings
        old = dict(self.settings)
        for key, value in patch.items():
            if key not in DEFAULT_SETTINGS:
                continue
            self.db.set_setting(key, value)
            self.settings[key] = value
        if "refresh_rate_ms" in patch and patch["refresh_rate_ms"] != old.get("refresh_rate_ms"):
            await self.agent.set_interval(int(self.settings["refresh_rate_ms"]))
        if "auto_connect" in patch and bool(patch["auto_connect"]) != bool(old.get("auto_connect")):
            self.agent.set_auto_connect(bool(self.settings["auto_connect"]))
        if "history_retention_points" in patch and patch["history_retention_points"] != old.get("history_retention_points"):
            self.history.resize(int(self.settings["history_retention_points"]))
        changed_keys = sorted(k for k in patch if k in DEFAULT_SETTINGS and patch[k] != old.get(k))
        if "workload_profile" in changed_keys:
            await self.recompute_analysis(broadcast=True, sync_alerts=True)
        await self.hub.broadcast({"type": "settings", "data": self.settings})
        if changed_keys:
            await self.emit_log("config", "info", "Settings updated: " + ", ".join(changed_keys), {k: self.settings[k] for k in changed_keys})
        return self.settings

    async def reset_settings(self) -> dict[str, Any]:
        old = dict(self.settings)
        self.settings = self.db.reset_settings()
        if self.settings.get("refresh_rate_ms") != old.get("refresh_rate_ms"):
            await self.agent.set_interval(int(self.settings["refresh_rate_ms"]))
        if self.settings.get("auto_connect") != old.get("auto_connect"):
            self.agent.set_auto_connect(bool(self.settings["auto_connect"]))
        self.history.resize(int(self.settings.get("history_retention_points", 3600)))
        await self.recompute_analysis(broadcast=True, sync_alerts=True)
        await self.hub.broadcast({"type": "settings", "data": self.settings})
        await self.emit_log("config", "info", "Settings reset to defaults")
        return self.settings

    # ---------------- Reports ----------------
    def current_report(self) -> dict[str, Any] | None:
        if self.inventory is None or self.analysis is None:
            return None
        return build_report(self.inventory, self.telemetry, self.analysis, self.settings)

    async def generate_report(self, store: bool = True) -> dict[str, Any] | None:
        report = self.current_report()
        if report is None:
            return None
        if store:
            report_id = self.db.add_report(report)
            report["report_id"] = report_id
            await self.emit_log("report", "success", "My Laptop Future Report generated", {"report_id": report_id, "overall": (report.get("overall_condition") or {}).get("status")})
        return report

    # ---------------- Data management ----------------
    async def clear_data(self, scope: str) -> dict[str, Any]:
        if scope not in ("history", "logs", "reports", "alerts", "all"):
            raise ValueError("Unsupported data scope")
        if scope in ("history", "all"):
            self.history.clear()
        if scope in ("logs", "all"):
            self.db.clear_logs()
        if scope in ("reports", "all"):
            self.db.clear_reports()
        if scope in ("alerts", "all"):
            self.db.clear_alerts()
        if scope == "all":
            self.db.clear_launcher_preferences()
        await self.emit_log("config", "info", f"Local data cleared: {scope}", {"scope": scope})
        await self.hub.broadcast({"type": "data_cleared", "data": {"scope": scope}})
        await self.hub.broadcast({"type": "logs", "data": self.db.get_logs(limit=150)})
        await self.hub.broadcast({"type": "alerts", "data": self.db.get_alerts(limit=150)})
        return self.db.stats()

    async def shutdown(self) -> None:
        await self.agent.stop()
