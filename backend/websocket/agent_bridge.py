"""Backend WebSocket client for the Desktop Agent with automatic reconnection."""
from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any, Awaitable, Callable
from urllib.parse import quote

from websockets.asyncio.client import connect

log = logging.getLogger("nexus.agent")


class AgentOffline(Exception):
    """The Desktop Agent is not connected."""


class AgentError(Exception):
    """The Desktop Agent rejected a request."""


TelemetryHandler = Callable[[dict[str, Any]], Awaitable[None]]
HardwareHandler = Callable[[dict[str, Any]], Awaitable[None]]
StatusHandler = Callable[[bool], Awaitable[None]]
LogHandler = Callable[..., Awaitable[None]]


class AgentBridge:
    def __init__(
        self,
        url: str,
        token: str,
        on_telemetry: TelemetryHandler,
        on_hardware: HardwareHandler,
        on_status: StatusHandler,
        on_log: LogHandler,
    ) -> None:
        self.url = url
        self.token = token
        self.on_telemetry = on_telemetry
        self.on_hardware = on_hardware
        self.on_status = on_status
        self.on_log = on_log
        self.connected = False
        self.connected_at: float | None = None
        self.last_seen: float | None = None
        self.agent_version: str | None = None
        self.agent_hostname: str | None = None
        self.last_error: str | None = None
        self._ws: Any = None
        self._task: asyncio.Task | None = None
        self._pending: dict[str, asyncio.Future] = {}
        self._auto_connect = True
        self._wake = asyncio.Event()
        self._stop = False
        self._counter = 0
        self._ever_connected = False

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._stop = False
            self._task = asyncio.create_task(self._run(), name="nexus-agent-bridge")

    async def stop(self) -> None:
        self._stop = True
        self._wake.set()
        ws = self._ws
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
        self._resolve_pending(AgentOffline("Desktop Agent connection stopped."))

    def set_auto_connect(self, enabled: bool) -> None:
        self._auto_connect = bool(enabled)
        if enabled:
            self._wake.set()

    def request_reconnect(self) -> None:
        self._wake.set()

    def _resolve_pending(self, error: Exception) -> None:
        for future in list(self._pending.values()):
            if not future.done():
                future.set_exception(error)
        self._pending.clear()

    async def _run(self) -> None:
        backoff = 1.0
        while not self._stop:
            if not self._auto_connect and not self._wake.is_set():
                try:
                    await asyncio.wait_for(self._wake.wait(), timeout=0.5)
                except asyncio.TimeoutError:
                    pass
                continue
            self._wake.clear()
            was_connected = False
            try:
                uri = f"{self.url}?token={quote(self.token)}"
                async with connect(uri, open_timeout=4, ping_interval=20, ping_timeout=15, max_size=8 * 1024 * 1024, close_timeout=2) as ws:
                    self._ws = ws
                    self.connected = True
                    self.connected_at = time.time()
                    self.last_error = None
                    backoff = 1.0
                    was_connected = True
                    self._ever_connected = True
                    await self.on_status(True)
                    async for raw in ws:
                        if isinstance(raw, bytes):
                            raw = raw.decode("utf-8", errors="replace")
                        try:
                            await self._handle(raw)
                        except Exception:
                            log.exception("Failed to handle agent message")
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_error = str(exc) or exc.__class__.__name__
                if was_connected or self._ever_connected:
                    log.warning("Desktop Agent connection lost: %s", self.last_error)
            finally:
                self.connected = False
                self._ws = None
                self._resolve_pending(AgentOffline("Desktop Agent connection was lost."))
                if was_connected:
                    try:
                        await self.on_log("agent", "warning", "Desktop Agent disconnected. Live telemetry is unavailable until the agent reconnects.")
                        await self.on_status(False)
                    except Exception:
                        log.exception("Failed to publish agent disconnect status")
            if self._stop:
                break
            if not self._auto_connect:
                continue
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=backoff)
            except asyncio.TimeoutError:
                pass
            backoff = min(backoff * 1.5, 5.0)

    async def _handle(self, raw: str) -> None:
        try:
            message = json.loads(raw)
        except json.JSONDecodeError:
            return
        if not isinstance(message, dict):
            return
        kind = message.get("type")
        if kind == "hello":
            data = message.get("data") or {}
            self.agent_version = data.get("version")
            self.last_seen = time.time()
            hardware = data.get("hardware") or {}
            self.agent_hostname = (hardware.get("system") or {}).get("hostname")
            if hardware:
                await self.on_hardware(hardware)
        elif kind == "telemetry":
            self.last_seen = time.time()
            data = message.get("data")
            if isinstance(data, dict):
                await self.on_telemetry(data)
        elif kind == "hardware":
            self.last_seen = time.time()
            data = message.get("data")
            if isinstance(data, dict):
                await self.on_hardware(data)
        elif kind == "response":
            req_id = str(message.get("id"))
            future = self._pending.pop(req_id, None)
            if future is None or future.done():
                return
            if message.get("ok"):
                future.set_result(message.get("data"))
            else:
                future.set_exception(AgentError(str(message.get("error") or "The Desktop Agent rejected the request.")))

    async def request(self, kind: str, payload: dict[str, Any] | None = None, timeout: float = 15.0) -> Any:
        ws = self._ws
        if not self.connected or ws is None:
            raise AgentOffline("Desktop Agent is offline. Start the agent and try again.")
        self._counter += 1
        req_id = f"r{self._counter}"
        future: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending[req_id] = future
        message = {"type": kind, "id": req_id}
        if payload:
            message.update(payload)
        try:
            await ws.send(json.dumps(message))
            return await asyncio.wait_for(future, timeout=timeout)
        except asyncio.TimeoutError as exc:
            raise AgentError("The Desktop Agent did not respond in time.") from exc
        finally:
            self._pending.pop(req_id, None)

    async def set_interval(self, ms: int) -> None:
        if not self.connected:
            return
        try:
            await self.request("set_interval", {"ms": ms}, timeout=5)
        except Exception as exc:
            log.debug("Could not set agent interval: %s", exc)

    async def refresh_hardware(self) -> dict[str, Any]:
        data = await self.request("refresh_hardware", {}, timeout=120)
        return data or {}

    async def get_processes(self) -> list[dict[str, Any]]:
        data = await self.request("get_processes", {}, timeout=15)
        return (data or {}).get("processes", [])

    async def get_apps(self) -> list[dict[str, Any]]:
        data = await self.request("get_apps", {}, timeout=60)
        return (data or {}).get("apps", [])

    async def control(self, action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        return await self.request("control", {"action": action, "params": params or {}}, timeout=25)
