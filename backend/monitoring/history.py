"""In-memory ring buffer plus SQLite persistence for monitoring history."""
from __future__ import annotations

import threading
from collections import deque
from typing import Any

from database.db import Database

METRIC_KEYS = (
    "ts", "cpu", "ram", "gpu", "disk_read", "disk_write",
    "net_down", "net_up", "cpu_temp", "gpu_temp", "cpu_freq",
)


def row_from_telemetry(telemetry: dict[str, Any]) -> dict[str, Any]:
    cpu = telemetry.get("cpu") or {}
    gpu = telemetry.get("gpu") or {}
    memory = telemetry.get("memory") or {}
    disk = telemetry.get("disk_io") or {}
    network = telemetry.get("network") or {}
    temps = telemetry.get("temperatures") or {}

    def val(value: Any) -> float | None:
        if value is None or isinstance(value, bool):
            return None
        try:
            return round(float(value), 2)
        except (TypeError, ValueError):
            return None

    return {
        "ts": float(telemetry.get("ts") or 0),
        "cpu": val(cpu.get("usage_percent")),
        "ram": val(memory.get("percent")),
        "gpu": val(gpu.get("utilization_percent")),
        "disk_read": val(disk.get("read_bps")),
        "disk_write": val(disk.get("write_bps")),
        "net_down": val(network.get("download_bps")),
        "net_up": val(network.get("upload_bps")),
        "cpu_temp": val(cpu.get("temperature_c")),
        "gpu_temp": val(temps.get("gpu_c")),
        "cpu_freq": val(cpu.get("frequency_mhz")),
    }


class HistoryStore:
    def __init__(self, db: Database, maxlen: int = 3600):
        self.db = db
        self._lock = threading.Lock()
        self._maxlen = max(100, int(maxlen))
        loaded = db.get_history(self._maxlen)
        self._ring: deque[dict[str, Any]] = deque(loaded, maxlen=self._maxlen)
        self._append_count = 0

    def append(self, telemetry: dict[str, Any]) -> dict[str, Any]:
        row = row_from_telemetry(telemetry)
        with self._lock:
            self._ring.append(row)
            self.db.add_metric(row)
            self._append_count += 1
            if self._append_count % 60 == 0:
                self.db.prune_history(self._maxlen)
        return row

    def recent(self, limit: int | None = None) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._ring)
        if limit is not None and limit > 0:
            items = items[-int(limit):]
        return items

    def resize(self, maxlen: int) -> None:
        maxlen = max(100, int(maxlen))
        with self._lock:
            self._maxlen = maxlen
            self._ring = deque(list(self._ring)[-maxlen:], maxlen=maxlen)
            self.db.prune_history(maxlen)

    def clear(self) -> None:
        with self._lock:
            self._ring.clear()
            self.db.clear_history()
