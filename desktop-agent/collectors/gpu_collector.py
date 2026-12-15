"""Live GPU telemetry: NVIDIA via nvidia-smi, generic fallback via Windows counters."""
from __future__ import annotations

import time
from typing import Any

from hardware_detection.nvidia import query_nvidia
from hardware_detection.powershell import run_ps_json

FALLBACK_SCRIPT = r"""
$eng = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue)
$mem = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue)
$util = ($eng | Measure-Object -Property UtilizationPercentage -Sum).Sum
$ded = ($mem | Measure-Object -Property DedicatedUsage -Sum).Sum
$shr = ($mem | Measure-Object -Property SharedUsage -Sum).Sum
$hasEngine = $eng.Count -gt 0
$hasMem = $mem.Count -gt 0
[PSCustomObject]@{ HasEngine = $hasEngine; Utilization = $util; HasMemory = $hasMem; DedicatedUsage = $ded; SharedUsage = $shr } | ConvertTo-Json -Compress
"""


class GPUCollector:
    """Collect GPU utilization and memory. Never invents values."""

    def __init__(self, inventory: dict[str, Any]):
        gpu = inventory.get("gpu") or {}
        self.primary_name = gpu.get("primary_name")
        self.adapters = gpu.get("adapters") or []
        primary_index = gpu.get("primary_index")
        self.primary = self.adapters[primary_index] if primary_index is not None and primary_index < len(self.adapters) else {}
        self.has_nvidia = bool((inventory.get("nvidia") or {}).get("available"))
        self._fallback_cache: dict[str, Any] | None = None
        self._fallback_time = 0.0

    def _empty(self, source: str, note: str | None = None) -> dict[str, Any]:
        return {
            "available": False,
            "source": source,
            "note": note,
            "primary_name": self.primary_name,
            "utilization_percent": None,
            "dedicated_used_bytes": None,
            "dedicated_total_bytes": self.primary.get("dedicated_memory_bytes"),
            "shared_used_bytes": None,
            "shared_total_bytes": self.primary.get("shared_memory_bytes"),
            "temperature_c": None,
        }

    def _from_nvidia(self) -> dict[str, Any] | None:
        result = query_nvidia()
        if not result.get("available") or not result.get("gpus"):
            return None
        gpu = result["gpus"][0]
        return {
            "available": True,
            "source": "nvidia-smi",
            "note": "Discrete NVIDIA adapter telemetry. Integrated graphics utilization is not included.",
            "primary_name": gpu.get("name") or self.primary_name,
            "utilization_percent": _round(gpu.get("utilization_percent"), 1),
            "dedicated_used_bytes": gpu.get("memory_used_bytes"),
            "dedicated_total_bytes": gpu.get("memory_total_bytes") or self.primary.get("dedicated_memory_bytes"),
            "shared_used_bytes": None,
            "shared_total_bytes": None,
            "temperature_c": _round(gpu.get("temperature_c"), 1),
        }

    def _from_windows_counters(self) -> dict[str, Any]:
        now = time.monotonic()
        if self._fallback_cache is not None and now - self._fallback_time < 1.5:
            return self._fallback_cache
        raw = run_ps_json(FALLBACK_SCRIPT, timeout=8)
        if not raw:
            result = self._empty("Windows GPU performance counters unavailable", "GPU counters could not be read from Windows.")
        else:
            util = float(raw["Utilization"]) if raw.get("HasEngine") and raw.get("Utilization") is not None else None
            if util is not None:
                util = _round(min(100.0, max(0.0, util)), 1)
            dedicated_used = int(raw["DedicatedUsage"]) if raw.get("HasMemory") and raw.get("DedicatedUsage") is not None else None
            shared_used = int(raw["SharedUsage"]) if raw.get("HasMemory") and raw.get("SharedUsage") is not None else None
            if util is None and dedicated_used is None and shared_used is None:
                result = self._empty("Windows GPU performance counters returned no data", "The GPU driver does not expose usage counters to Windows.")
            else:
                result = {
                    "available": True,
                    "source": "Windows GPU performance counters",
                    "note": "Utilization is the sum of GPU engine counters reported by Windows. Temperature is not available from this source.",
                    "primary_name": self.primary_name,
                    "utilization_percent": util,
                    "dedicated_used_bytes": dedicated_used,
                    "dedicated_total_bytes": self.primary.get("dedicated_memory_bytes"),
                    "shared_used_bytes": shared_used,
                    "shared_total_bytes": self.primary.get("shared_memory_bytes"),
                    "temperature_c": None,
                }
        self._fallback_cache = result
        self._fallback_time = now
        return result

    def sample(self) -> dict[str, Any]:
        if self.has_nvidia:
            nv = self._from_nvidia()
            if nv is not None:
                return nv
        if self.primary_name:
            return self._from_windows_counters()
        return self._empty("No GPU detected", "Windows reported no graphics adapter.")


def _round(value: Any, digits: int = 1) -> float | None:
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None
