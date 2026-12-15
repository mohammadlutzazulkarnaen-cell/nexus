"""Real-time telemetry collector. All values come from the local machine."""
from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any

import psutil

from security.guard import protection_reason  # noqa: F401  (keeps process flags in one module)


def _rate(current: float, previous: float, dt: float) -> float:
    if dt <= 0:
        return 0.0
    return max(0.0, (current - previous) / dt)


def _r(value: Any, digits: int = 1) -> float | None:
    if value is None:
        return None
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


class TelemetryCollector:
    def __init__(self, inventory: dict[str, Any], process_collector: Any, gpu_collector: Any) -> None:
        self.inventory = inventory
        self.processes = process_collector
        self.gpu_collector = gpu_collector
        self.drives = [d for d in (inventory.get("storage") or {}).get("drives", []) if d.get("mountpoint")]
        self.logical_cores = psutil.cpu_count(logical=True) or 1
        # Prime psutil's interval-based counters.
        psutil.cpu_percent(interval=None)
        psutil.cpu_percent(interval=None, percpu=True)
        self._prev_time = time.time()
        self._prev_net = self._safe(psutil.net_io_counters)
        self._prev_disk = self._safe(psutil.disk_io_counters)
        self._prev_if: dict[str, Any] = {}
        try:
            self._prev_if = dict(psutil.net_io_counters(pernic=True))
        except Exception:
            self._prev_if = {}

    @staticmethod
    def _safe(func: Any) -> Any:
        try:
            return func()
        except Exception:
            return None

    def collect(self, thermal: dict[str, Any] | None = None) -> dict[str, Any]:
        now = time.time()
        dt = max(now - self._prev_time, 0.05)
        self._prev_time = now

        # CPU
        cpu_percent = _r(psutil.cpu_percent(interval=None), 1) or 0.0
        try:
            per_core = [_r(v, 1) or 0.0 for v in psutil.cpu_percent(interval=None, percpu=True)]
        except Exception:
            per_core = []
        freq_current = None
        freq_max = None
        try:
            freq = psutil.cpu_freq()
            if freq:
                freq_current = int(freq.current) if freq.current else None
                freq_max = int(freq.max) if freq.max else None
        except Exception:
            pass
        cpu = {
            "usage_percent": cpu_percent,
            "per_core": per_core,
            "frequency_mhz": freq_current,
            "max_frequency_mhz": freq_max,
            "logical_cores": self.logical_cores,
            "temperature_c": None,
        }

        # Memory
        vm = psutil.virtual_memory()
        swap = psutil.swap_memory()
        memory = {
            "total_bytes": int(vm.total),
            "used_bytes": int(vm.total - vm.available),
            "available_bytes": int(vm.available),
            "percent": _r(vm.percent, 1),
            "swap_total_bytes": int(swap.total),
            "swap_used_bytes": int(swap.used),
            "swap_percent": _r(swap.percent, 1) if swap.total else 0.0,
        }

        # GPU
        try:
            gpu = self.gpu_collector.sample()
        except Exception as exc:
            gpu = {
                "available": False, "source": "GPU collector error", "note": str(exc),
                "primary_name": None, "utilization_percent": None, "dedicated_used_bytes": None,
                "dedicated_total_bytes": None, "shared_used_bytes": None, "shared_total_bytes": None,
                "temperature_c": None,
            }

        # Storage capacity and I/O rates
        disks: list[dict[str, Any]] = []
        for drive in self.drives:
            mount = drive.get("mountpoint")
            if not mount:
                continue
            try:
                usage = psutil.disk_usage(mount)
                disks.append({
                    "index": drive.get("index"),
                    "letter": drive.get("letter"),
                    "mountpoint": mount,
                    "model": drive.get("model"),
                    "media_type": drive.get("media_type"),
                    "filesystem": drive.get("filesystem"),
                    "total_bytes": int(usage.total),
                    "used_bytes": int(usage.used),
                    "free_bytes": int(usage.free),
                    "percent": _r(usage.percent, 1),
                    "available": True,
                })
            except Exception:
                disks.append({
                    "index": drive.get("index"), "letter": drive.get("letter"), "mountpoint": mount,
                    "model": drive.get("model"), "media_type": drive.get("media_type"),
                    "filesystem": drive.get("filesystem"), "total_bytes": None, "used_bytes": None,
                    "free_bytes": None, "percent": None, "available": False,
                })
        disk_io = {"read_bps": 0.0, "write_bps": 0.0, "total_read_bytes": None, "total_write_bytes": None}
        current_disk = self._safe(psutil.disk_io_counters)
        if current_disk is not None:
            disk_io["total_read_bytes"] = int(current_disk.read_bytes)
            disk_io["total_write_bytes"] = int(current_disk.write_bytes)
            if self._prev_disk is not None:
                disk_io["read_bps"] = round(_rate(current_disk.read_bytes, self._prev_disk.read_bytes, dt), 1)
                disk_io["write_bps"] = round(_rate(current_disk.write_bytes, self._prev_disk.write_bytes, dt), 1)
        self._prev_disk = current_disk

        # Network
        current_net = self._safe(psutil.net_io_counters)
        network: dict[str, Any] = {
            "available": current_net is not None,
            "download_bps": 0.0,
            "upload_bps": 0.0,
            "total_recv_bytes": None,
            "total_sent_bytes": None,
            "connected": False,
            "interfaces": [],
        }
        try:
            stats = psutil.net_if_stats()
            per_nic = psutil.net_io_counters(pernic=True)
        except Exception:
            stats, per_nic = {}, {}
        interfaces: list[dict[str, Any]] = []
        prev_if = self._prev_if
        for name, counters in per_nic.items():
            stat = stats.get(name)
            is_up = bool(stat.isup) if stat else False
            prev = prev_if.get(name)
            rx_bps = round(_rate(counters.bytes_recv, prev.bytes_recv, dt), 1) if prev else 0.0
            tx_bps = round(_rate(counters.bytes_sent, prev.bytes_sent, dt), 1) if prev else 0.0
            interfaces.append({
                "name": name,
                "is_up": is_up,
                "speed_mbps": stat.speed if stat and stat.speed and stat.speed > 0 else None,
                "rx_bps": rx_bps,
                "tx_bps": tx_bps,
                "bytes_recv": int(counters.bytes_recv),
                "bytes_sent": int(counters.bytes_sent),
            })
        interfaces.sort(key=lambda i: (not i["is_up"], -(i["rx_bps"] + i["tx_bps"])))
        network["interfaces"] = [i for i in interfaces if i["is_up"] or i["bytes_recv"] > 0 or i["bytes_sent"] > 0][:12]
        network["connected"] = any(i["is_up"] for i in interfaces if "loopback" not in i["name"].lower())
        if current_net is not None:
            network["total_recv_bytes"] = int(current_net.bytes_recv)
            network["total_sent_bytes"] = int(current_net.bytes_sent)
            if self._prev_net is not None:
                network["download_bps"] = round(_rate(current_net.bytes_recv, self._prev_net.bytes_recv, dt), 1)
                network["upload_bps"] = round(_rate(current_net.bytes_sent, self._prev_net.bytes_sent, dt), 1)
        self._prev_net = current_net
        self._prev_if = dict(per_nic)

        # Battery (live part)
        battery: dict[str, Any] = {"present": False, "percent": None, "plugged": None, "status": None, "seconds_left": None}
        try:
            bat = psutil.sensors_battery()
        except Exception:
            bat = None
        if bat is not None:
            secs = None
            if bat.secsleft not in (psutil.POWER_TIME_UNLIMITED, psutil.POWER_TIME_UNKNOWN) and bat.secsleft >= 0:
                secs = int(bat.secsleft)
            status = "Charging" if bat.power_plugged and bat.percent < 100 else ("Full" if bat.percent >= 99.5 else ("Discharging" if not bat.power_plugged else "Plugged in"))
            battery = {
                "present": True,
                "percent": _r(bat.percent, 1),
                "plugged": bool(bat.power_plugged),
                "status": status,
                "seconds_left": secs,
            }

        # Thermal sensors (cached by the agent) + GPU temperature from telemetry
        thermal = thermal or {}
        sensors: list[dict[str, Any]] = []
        cpu_temp = None
        for sensor in thermal.get("temperatures", []):
            value = _r(sensor.get("value_c"), 1)
            if value is None:
                continue
            entry = {"label": sensor.get("label"), "kind": sensor.get("kind", "system"), "value_c": value, "source": sensor.get("source")}
            sensors.append(entry)
            if entry["kind"] == "cpu" and cpu_temp is None:
                cpu_temp = value
        gpu_temp = _r(gpu.get("temperature_c"), 1)
        cpu["temperature_c"] = cpu_temp
        temperatures = [s for s in sensors if s["kind"] != "gpu"]
        if gpu_temp is not None:
            temperatures.append({"label": gpu.get("primary_name") or "GPU", "kind": "gpu", "value_c": gpu_temp, "source": gpu.get("source")})
        fans = [{"name": f.get("name"), "speed_rpm": f.get("speed_rpm"), "source": f.get("source")} for f in thermal.get("fans", [])]

        # Processes
        try:
            top_processes = self.processes.top(10)
        except Exception:
            top_processes = {"by_cpu": [], "by_memory": [], "count": None, "sampled_at": now}

        try:
            boot = psutil.boot_time()
            uptime = max(0, now - boot)
        except Exception:
            uptime = None

        return {
            "ts": now,
            "iso": datetime.fromtimestamp(now, tz=timezone.utc).isoformat(),
            "uptime_seconds": int(uptime) if uptime is not None else None,
            "cpu": cpu,
            "memory": memory,
            "gpu": gpu,
            "disks": disks,
            "disk_io": disk_io,
            "network": network,
            "battery": battery,
            "temperatures": {"cpu_c": cpu_temp, "gpu_c": gpu_temp, "sensors": temperatures},
            "fans": fans,
            "process_count": top_processes.get("count"),
            "top_processes": top_processes,
        }
