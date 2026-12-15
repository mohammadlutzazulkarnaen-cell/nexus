"""NEXUS Desktop Agent: local WebSocket telemetry and guarded Windows control."""
from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from contextlib import asynccontextmanager
from typing import Any

import uvicorn
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect

from collectors.apps_collector import AppCollector
from collectors.gpu_collector import GPUCollector
from collectors.process_collector import ProcessCollector
from collectors.system_collector import TelemetryCollector
from config.settings import (
    AGENT_VERSION,
    DEFAULT_INTERVAL_MS,
    HOST,
    MAX_INTERVAL_MS,
    MIN_INTERVAL_MS,
    PORT,
    THERMAL_CACHE_SECONDS,
)
from controllers.system_controller import ActionError, SystemController
from hardware_detection.hardware import HardwareDetector, read_thermal
from security.guard import load_or_create_token, validate_pid

logging.basicConfig(level=logging.INFO, format="[agent] %(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("nexus-agent")


class AgentState:
    def __init__(self) -> None:
        self.ready = False
        self.token = load_or_create_token()
        self.lock = threading.RLock()
        self.inventory: dict[str, Any] = {}
        self.detector = HardwareDetector()
        self.apps = AppCollector()
        self.processes = ProcessCollector()
        self.controller: SystemController | None = None
        self.gpu_collector: GPUCollector | None = None
        self.collector: TelemetryCollector | None = None

    def initialize(self) -> None:
        started = time.time()
        self.inventory = self.detector.detect_all()
        self.apps.refresh()
        self.processes.prime()
        self._rebuild_collectors()
        self.controller = SystemController(self.apps)
        self.ready = True
        log.info("Hardware detection and monitoring initialized in %.1fs (%s)", time.time() - started, (self.inventory.get("system") or {}).get("hostname"))

    def _rebuild_collectors(self) -> None:
        self.gpu_collector = GPUCollector(self.inventory)
        self.collector = TelemetryCollector(self.inventory, self.processes, self.gpu_collector)

    def collect(self, thermal: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            assert self.collector is not None
            return self.collector.collect(thermal)

    def refresh_hardware(self) -> tuple[dict[str, Any], int]:
        with self.lock:
            inventory = self.detector.detect_all()
            apps = self.apps.refresh()
            self.inventory = inventory
            self._rebuild_collectors()
            return inventory, len(apps)

    def processes_snapshot(self) -> list[dict[str, Any]]:
        with self.lock:
            return self.processes.snapshot()


def create_app() -> FastAPI:
    state_holder: dict[str, AgentState] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AgentState()
        state_holder["state"] = state
        await asyncio.to_thread(state.initialize)
        app.state.nexus = state
        yield

    app = FastAPI(title="NEXUS Desktop Agent", version=AGENT_VERSION, lifespan=lifespan, docs_url=None, redoc_url=None)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        state: AgentState = app.state.nexus
        return {"ok": True, "service": "nexus-desktop-agent", "version": AGENT_VERSION, "ready": state.ready}

    @app.websocket("/ws")
    async def agent_socket(websocket: WebSocket, token: str = Query(default="")) -> None:
        state: AgentState = app.state.nexus
        if not token or token != state.token:
            await websocket.close(code=4401)
            return
        await websocket.accept()
        interval = [DEFAULT_INTERVAL_MS]
        send_lock = asyncio.Lock()

        async def send(payload: dict[str, Any]) -> None:
            async with send_lock:
                await websocket.send_json(payload)

        async def respond(req_id: Any, ok: bool, data: Any = None, error: str | None = None) -> None:
            payload: dict[str, Any] = {"type": "response", "id": req_id, "ok": ok}
            if ok:
                payload["data"] = data
            else:
                payload["error"] = error or "Unknown error"
            await send(payload)

        await send({
            "type": "hello",
            "data": {
                "version": AGENT_VERSION,
                "hardware": state.inventory,
                "apps_count": len(state.apps.list()),
            },
        })
        log.info("Backend client connected")

        async def telemetry_loop() -> None:
            thermal_cache: dict[str, Any] = {"temperatures": [], "fans": [], "sources": []}
            last_thermal = 0.0
            while True:
                try:
                    now = time.monotonic()
                    if now - last_thermal >= THERMAL_CACHE_SECONDS:
                        try:
                            thermal_cache = await asyncio.to_thread(read_thermal)
                        except Exception as exc:  # thermal sensor failure must not stop telemetry
                            log.debug("Thermal read failed: %s", exc)
                        last_thermal = now
                    try:
                        telemetry = await asyncio.to_thread(state.collect, thermal_cache)
                    except Exception:
                        log.exception("Telemetry collection failed")
                        telemetry = None
                    if telemetry is not None:
                        await send({"type": "telemetry", "data": telemetry})
                except (WebSocketDisconnect, RuntimeError):
                    break
                except Exception:
                    log.exception("Telemetry send failed")
                    break
                await asyncio.sleep(interval[0] / 1000.0)

        sender = asyncio.create_task(telemetry_loop())
        try:
            while True:
                raw = await websocket.receive_text()
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    await send({"type": "error", "error": "Invalid JSON message"})
                    continue
                if not isinstance(msg, dict):
                    continue
                kind = msg.get("type")
                req_id = msg.get("id")
                try:
                    if kind == "ping":
                        await respond(req_id, True, {"pong": True, "version": AGENT_VERSION})
                    elif kind == "set_interval":
                        ms = msg.get("ms")
                        if isinstance(ms, bool) or not isinstance(ms, (int, float)):
                            raise ValueError("Interval must be a number in milliseconds")
                        interval[0] = int(min(MAX_INTERVAL_MS, max(MIN_INTERVAL_MS, int(ms))))
                        await respond(req_id, True, {"interval_ms": interval[0]})
                    elif kind == "refresh_hardware":
                        inventory, apps_count = await asyncio.to_thread(state.refresh_hardware)
                        await send({"type": "hardware", "data": inventory, "apps_count": apps_count})
                        await respond(req_id, True, {"hardware": inventory, "apps_count": apps_count})
                    elif kind == "get_processes":
                        rows = await asyncio.to_thread(state.processes_snapshot)
                        await respond(req_id, True, {"processes": rows})
                    elif kind == "get_apps":
                        apps = await asyncio.to_thread(state.apps.list)
                        await respond(req_id, True, {"apps": apps})
                    elif kind == "control":
                        action = msg.get("action")
                        params = msg.get("params") or {}
                        if not isinstance(action, str) or not isinstance(params, dict):
                            raise ValueError("Invalid control payload")
                        if state.controller is None:
                            raise ActionError("Agent is not ready")
                        result = await asyncio.to_thread(state.controller.execute, action, params)
                        await respond(req_id, True, result)
                    else:
                        await respond(req_id, False, error="Unknown request type")
                except (ActionError, ValueError, PermissionError) as exc:
                    await respond(req_id, False, error=str(exc))
                except Exception as exc:
                    log.exception("Request failed")
                    await respond(req_id, False, error=f"Agent error: {exc}")
        except WebSocketDisconnect:
            log.info("Backend client disconnected")
        except Exception:
            log.exception("WebSocket handler error")
        finally:
            sender.cancel()
            try:
                await sender
            except (asyncio.CancelledError, Exception):
                pass

    return app


app = create_app()


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
