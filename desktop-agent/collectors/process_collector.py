"""Process sampling with normalized CPU percentages and protected-process flags."""
from __future__ import annotations

import os
import time
from typing import Any

import psutil

from security.guard import protection_reason


class ProcessCollector:
    def __init__(self) -> None:
        self.cores = psutil.cpu_count(logical=True) or 1
        self.own_pid = os.getpid()
        self._primed = False

    def prime(self) -> None:
        for proc in psutil.process_iter(["pid"]):
            try:
                proc.cpu_percent(None)
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
        self._primed = True

    def _scan(self) -> list[dict[str, Any]]:
        if not self._primed:
            self.prime()
        rows: list[dict[str, Any]] = []
        attrs = [
            "pid", "ppid", "name", "username", "status", "memory_info",
            "memory_percent", "num_threads", "exe", "create_time",
        ]
        for proc in psutil.process_iter(attrs, ad_value=None):
            info = proc.info
            pid = info.get("pid")
            if pid is None:
                continue
            try:
                raw_cpu = proc.cpu_percent(None)
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
            name = info.get("name") or f"PID {pid}"
            if pid == 0 or name.strip().lower() == "system idle process":
                continue
            memory_info = info.get("memory_info")
            rss = int(getattr(memory_info, "rss", 0) or 0)
            reason = protection_reason(pid, name, self.own_pid)
            rows.append({
                "pid": pid,
                "ppid": info.get("ppid"),
                "name": name,
                "username": info.get("username"),
                "status": info.get("status") or "unknown",
                "cpu_percent": round(raw_cpu / self.cores, 2),
                "memory_bytes": rss,
                "memory_percent": round(float(info.get("memory_percent") or 0.0), 2),
                "threads": info.get("num_threads"),
                "exe": info.get("exe"),
                "create_time": info.get("create_time"),
                "protected": reason is not None,
                "protection_reason": reason,
            })
        rows.sort(key=lambda r: (-r["cpu_percent"], -r["memory_bytes"]))
        return rows

    def snapshot(self) -> list[dict[str, Any]]:
        return self._scan()

    def top(self, limit: int = 10) -> dict[str, Any]:
        rows = self._scan()
        by_cpu = sorted(rows, key=lambda r: -r["cpu_percent"])[:limit]
        by_memory = sorted(rows, key=lambda r: -r["memory_bytes"])[:limit]
        return {"by_cpu": by_cpu, "by_memory": by_memory, "count": len(rows), "sampled_at": time.time()}
