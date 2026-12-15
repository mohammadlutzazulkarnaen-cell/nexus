"""Read real NVIDIA GPU telemetry from the bundled nvidia-smi tool."""
from __future__ import annotations

import shutil
import subprocess
from typing import Any

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

FIELDS = [
    "name",
    "memory.total",
    "memory.used",
    "utilization.gpu",
    "temperature.gpu",
    "driver_version",
]


def query_nvidia() -> dict[str, Any]:
    """Return a dict with available/source/gpus, or available=False."""
    exe = shutil.which("nvidia-smi")
    if not exe:
        return {"available": False, "source": "nvidia-smi not found", "gpus": []}
    try:
        completed = subprocess.run(
            [
                exe,
                f"--query-gpu={','.join(FIELDS)}",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=4,
            creationflags=CREATE_NO_WINDOW,
        )
    except Exception as exc:
        return {"available": False, "source": f"nvidia-smi failed: {exc}", "gpus": []}

    if completed.returncode != 0:
        return {"available": False, "source": "nvidia-smi returned an error", "gpus": []}

    gpus: list[dict[str, Any]] = []
    for line in (completed.stdout or "").splitlines():
        parts = [part.strip() for part in line.split(",")]
        if len(parts) < 6:
            continue

        def to_float(index: int, scale: float = 1.0) -> float | None:
            try:
                return float(parts[index]) * scale
            except (TypeError, ValueError):
                return None

        total_mib = to_float(1)
        used_mib = to_float(2)
        gpus.append(
            {
                "name": parts[0],
                "memory_total_bytes": int(total_mib * 1024 * 1024) if total_mib is not None else None,
                "memory_used_bytes": int(used_mib * 1024 * 1024) if used_mib is not None else None,
                "utilization_percent": to_float(3),
                "temperature_c": to_float(4),
                "driver_version": parts[5] or None,
            }
        )

    if not gpus:
        return {"available": False, "source": "nvidia-smi returned no GPU rows", "gpus": []}
    return {"available": True, "source": "nvidia-smi", "gpus": gpus}
