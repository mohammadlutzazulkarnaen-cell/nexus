"""Hardware bottleneck detection. Findings need sustained evidence, not one spike."""
from __future__ import annotations

from typing import Any

from .helpers import fmt_bytes, fmt_number, history_stats, num, values

MIN_CPU_SAMPLES = 10
MIN_RAM_SAMPLES = 8
MIN_GPU_SAMPLES = 10


def _finding(key: str, component: str, title: str, status: str, severity: str, confidence: str,
             evidence: list[str], explanation: str, recommendation: str) -> dict[str, Any]:
    return {
        "key": key, "component": component, "title": title, "status": status, "severity": severity,
        "confidence": confidence, "evidence": evidence, "explanation": explanation, "recommendation": recommendation,
        "detected": status == "detected",
    }


def _cpu_check(telemetry: dict[str, Any], history: list[dict[str, Any]]) -> dict[str, Any]:
    vals = values(history, "cpu")
    n = len(vals)
    if n < MIN_CPU_SAMPLES:
        return _finding(
            "cpu_bottleneck", "CPU", "CPU SATURATION", "insufficient_data", "info", "Low",
            [f"Only {n} of the {MIN_CPU_SAMPLES} required samples are available."],
            "NEXUS needs at least 10 seconds of samples before it can judge sustained CPU saturation. Short spikes are not treated as bottlenecks.",
            "Keep NEXUS running for a longer observation window, then review this check again.",
        )
    avg = sum(vals) / n
    peak = max(vals)
    high = sum(1 for v in vals if v >= 85.0)
    high_frac = high / n
    detected = avg >= 85.0 or (avg >= 80.0 and high_frac >= 0.75)
    top_cpu = ((telemetry.get("top_processes") or {}).get("by_cpu") or [])[:3]
    top_text = ", ".join(f"{p.get('name')} ({p.get('cpu_percent')}%)" for p in top_cpu) if top_cpu else "top-process data unavailable"
    evidence = [f"CPU utilization averaged {avg:.1f}% over the last {n} samples; peak was {peak:.1f}%.", f"{high} of {n} samples ({high_frac * 100:.0f}%) were at or above 85%.", f"Top CPU processes at the latest sample: {top_text}."]
    if detected:
        return _finding(
            "cpu_bottleneck", "CPU", "CPU SATURATION", "detected", "warning", "Moderate", evidence,
            "The processor was persistently near full utilization during the observation window. This can limit responsiveness when many demanding tasks run at the same time.",
            f"Check the Process Manager for heavy consumers ({top_text}). Close unnecessary applications or move sustained heavy work to a time when the CPU is less busy. If this happens under your normal workload, a higher-core processor would help.",
        )
    return _finding(
        "cpu_bottleneck", "CPU", "CPU SATURATION", "not_detected", "info", "Moderate", evidence,
        f"CPU use averaged {avg:.1f}% over {n} samples. This is not sustained saturation; normal and transient utilization is not classified as a bottleneck.",
        "No action is needed for the current workload. Re-check after a long, CPU-heavy session.",
    )


def _ram_check(telemetry: dict[str, Any], history: list[dict[str, Any]]) -> dict[str, Any]:
    vals = values(history, "ram")
    n = len(vals)
    if n < MIN_RAM_SAMPLES:
        return _finding(
            "ram_bottleneck", "RAM", "MEMORY PRESSURE DETECTED", "insufficient_data", "info", "Low",
            [f"Only {n} of the {MIN_RAM_SAMPLES} required samples are available."],
            "NEXUS needs more samples to judge memory pressure reliably.",
            "Keep NEXUS running for a longer observation window, then review this check again.",
        )
    avg = sum(vals) / n
    peak = max(vals)
    low_samples = sum(1 for v in vals if (100.0 - v) <= 10.0)
    low_frac = low_samples / n
    detected = (avg >= 88.0 and low_frac >= 0.25) or (low_frac >= 0.5 and avg >= 80.0)
    mem = telemetry.get("memory") or {}
    evidence = [
        f"Memory use averaged {avg:.1f}% and peaked at {peak:.1f}% over the last {n} samples.",
        f"Available memory was at or below 10% in {low_samples} of {n} samples ({low_frac * 100:.0f}%).",
        f"Latest available memory: {fmt_bytes(mem.get('available_bytes'))} of {fmt_bytes(mem.get('total_bytes'))}.",
    ]
    if detected:
        top_mem = ((telemetry.get("top_processes") or {}).get("by_memory") or [])[:3]
        top_text = ", ".join(f"{p.get('name')} ({fmt_bytes(p.get('memory_bytes'))})" for p in top_mem) if top_mem else "top-process data unavailable"
        evidence.append(f"Top memory processes at the latest sample: {top_text}.")
        return _finding(
            "ram_bottleneck", "RAM", "MEMORY PRESSURE DETECTED", "detected", "warning", "Moderate", evidence,
            "Memory utilization repeatedly approached the available capacity during the observation window. This can cause paging, stalls, and application slowdowns.",
            f"Reduce unnecessary background applications (top consumers: {top_text}) or evaluate a RAM upgrade. Check the Hardware Comparison module before buying memory.",
        )
    return _finding(
        "ram_bottleneck", "RAM", "MEMORY PRESSURE DETECTED", "not_detected", "info", "Moderate", evidence,
        f"Memory use averaged {avg:.1f}% with a peak of {peak:.1f}%. Available memory stayed above the pressure threshold for most of the window.",
        "No action is needed now. Re-check after opening your heaviest set of applications.",
    )


def _gpu_check(telemetry: dict[str, Any], history: list[dict[str, Any]]) -> dict[str, Any]:
    gpu = telemetry.get("gpu") or {}
    if gpu.get("utilization_percent") is None:
        return _finding(
            "gpu_bottleneck", "GPU", "GPU LIMITATION", "insufficient_data", "info", "Low",
            [gpu.get("note") or "GPU utilization is not exposed by the current driver."],
            "GPU utilization telemetry is unavailable, so GPU-limited performance cannot be evaluated.",
            "Install the vendor driver (nvidia-smi for NVIDIA) or use a GPU that exposes Windows performance counters.",
        )
    vals = values(history, "gpu")
    n = len(vals)
    if n < MIN_GPU_SAMPLES:
        return _finding(
            "gpu_bottleneck", "GPU", "GPU LIMITATION", "insufficient_data", "info", "Low",
            [f"Only {n} of the {MIN_GPU_SAMPLES} required samples are available."],
            "NEXUS needs more samples to evaluate sustained GPU saturation.",
            "Keep NEXUS running during the workload you want to evaluate, then review this check again.",
        )
    avg = sum(vals) / n
    peak = max(vals)
    high = sum(1 for v in vals if v >= 95.0)
    high_frac = high / n
    used = num(gpu.get("dedicated_used_bytes"))
    total = num(gpu.get("dedicated_total_bytes"))
    vram_pct = (used / total * 100.0) if used is not None and total else None
    evidence = [f"GPU utilization averaged {avg:.1f}% and peaked at {peak:.1f}% over {n} samples; {high} samples were at or above 95%."]
    if vram_pct is not None:
        evidence.append(f"Dedicated memory in use: {fmt_bytes(used)} of {fmt_bytes(total)} ({vram_pct:.1f}%). Source: {gpu.get('source')}.")
    else:
        evidence.append("Dedicated GPU memory usage is unavailable; utilization alone cannot distinguish a GPU limit from a workload that simply uses the GPU fully.")
    detected = avg >= 95.0 and high_frac >= 0.85 and vram_pct is not None and vram_pct >= 90.0
    if detected:
        return _finding(
            "gpu_bottleneck", "GPU", "GPU LIMITATION", "detected", "warning", "Low", evidence,
            "The GPU was nearly fully utilized for the whole window while dedicated video memory was also near capacity. This suggests GPU-side limits for the workload that was running, but frame-time or application data is needed to confirm it.",
            "Lower game/render settings, texture resolution, or output resolution. Verify with in-application performance metrics before considering a GPU upgrade.",
        )
    if avg >= 95.0 and vram_pct is None:
        explanation = "The GPU was heavily used, but utilization alone is not evidence of a bottleneck and VRAM data is unavailable. NEXUS does not classify this as a confirmed limitation."
    else:
        explanation = f"GPU use averaged {avg:.1f}% without simultaneous near-capacity VRAM pressure. High utilization by itself is not classified as a bottleneck."
    return _finding(
        "gpu_bottleneck", "GPU", "GPU LIMITATION", "not_detected", "info", "Low" if avg >= 90 else "Moderate", evidence,
        explanation,
        "No GPU bottleneck is reported. Re-check while running the specific game or creative application that feels slow.",
    )


def _storage_check(inventory: dict[str, Any], telemetry: dict[str, Any]) -> dict[str, Any]:
    live_disks = telemetry.get("disks") or []
    drives: list[dict[str, Any]] = []
    if live_disks:
        for disk in live_disks:
            if num(disk.get("total_bytes")):
                drives.append({
                    "label": disk.get("letter") or disk.get("mountpoint") or "Disk",
                    "total": num(disk.get("total_bytes")), "free": num(disk.get("free_bytes")),
                    "percent": num(disk.get("percent")), "media": disk.get("media_type"),
                })
    if not drives:
        inv_drives = (inventory.get("storage") or {}).get("drives") or []
        for drive in inv_drives:
            usage = drive.get("usage") or {}
            total = num(usage.get("total")) or num(drive.get("capacity_bytes"))
            if total:
                drives.append({"label": drive.get("letter") or "Disk", "total": total, "free": num(usage.get("free")), "percent": num(usage.get("percent")), "media": drive.get("media_type")})
    if not drives:
        return _finding(
            "storage_bottleneck", "Storage", "STORAGE CAPACITY LIMITATION", "insufficient_data", "info", "Low",
            ["No storage capacity data is available."],
            "Storage capacity cannot be evaluated without drive usage data.",
            "Check that the Windows Storage service is running and refresh hardware detection.",
        )
    def free_pct(d: dict[str, Any]) -> float:
        if d.get("total") and d.get("free") is not None:
            return d["free"] / d["total"] * 100.0
        return 100.0 - (d.get("percent") or 0.0)

    worst = min(drives, key=free_pct)
    pct = free_pct(worst)
    free = worst.get("free")
    low = pct < 10.0 or (free is not None and free < 10 * 1024 ** 3)
    evidence = [
        f"{worst['label']} ({worst.get('media') or 'storage'}): {fmt_bytes(free)} free of {fmt_bytes(worst.get('total'))} ({pct:.1f}% free).",
    ]
    if len(drives) > 1:
        others = "; ".join(f"{d['label']}: {free_pct(d):.1f}% free" for d in drives if d is not worst)
        evidence.append(f"Other drives: {others}.")
    if low:
        severity = "critical" if (pct < 5.0 or (free is not None and free < 5 * 1024 ** 3)) else "warning"
        return _finding(
            "storage_bottleneck", "Storage", "STORAGE CAPACITY LIMITATION", "detected", severity, "High", evidence,
            f"{worst['label']} is low on free space. A nearly full system drive can slow updates, temporary files, page-file activity, and application installs, and it leaves little room for recovery.",
            f"Free space on {worst['label']} (for example with Windows Storage Sense or Disk Cleanup) or move large files to another drive. If this drive holds Windows, keep at least 10–15% free. Consider a larger SSD if the limit returns.",
        )
    return _finding(
        "storage_bottleneck", "Storage", "STORAGE CAPACITY LIMITATION", "not_detected", "info", "High", evidence,
        f"Free space stayed above the low-capacity threshold on all detected drives (lowest: {worst['label']} at {pct:.1f}% free).",
        "No storage capacity bottleneck is reported. Re-check if free space drops below 10%.",
    )


def _thermal_check(inventory: dict[str, Any], telemetry: dict[str, Any], history: list[dict[str, Any]]) -> dict[str, Any]:
    temps = telemetry.get("temperatures") or {}
    cpu_temp = num(temps.get("cpu_c"))
    gpu_temp = num(temps.get("gpu_c"))
    other = [s for s in (temps.get("sensors") or []) if s.get("kind") not in ("cpu", "gpu")]
    evidence: list[str] = []
    if cpu_temp is not None:
        evidence.append(f"CPU temperature: {cpu_temp:.1f} °C.")
    if gpu_temp is not None:
        evidence.append(f"GPU temperature: {gpu_temp:.1f} °C (source: {(telemetry.get('gpu') or {}).get('source') or 'GPU sensor'}).")
    for sensor in other:
        evidence.append(f"{sensor.get('label') or 'Thermal sensor'}: {sensor.get('value_c')} °C.")
    if not evidence:
        evidence.append("No temperature sensor was exposed by the firmware or a monitoring driver.")
    fans = telemetry.get("fans") or []
    if fans:
        evidence.extend(f"{f.get('name') or 'Fan'}: {f.get('speed_rpm')} RPM." for f in fans if f.get("speed_rpm"))

    cpu_hist = values(history, "cpu")
    cpu_freq_hist = values(history, "cpu_freq")
    base = num((inventory.get("cpu") or {}).get("base_frequency_mhz"))
    possible_clock_limit = False
    if len(cpu_hist) >= 8 and len(cpu_freq_hist) >= 8 and base:
        low_clock = 0
        for row in history[-20:]:
            load = num(row.get("cpu"))
            freq = num(row.get("cpu_freq"))
            if load is not None and freq is not None and load >= 70 and freq < base * 0.7:
                low_clock += 1
        if low_clock >= 4:
            possible_clock_limit = True
            evidence.append(f"Clock speed was below 70% of the rated {base:.0f} MHz in {low_clock} high-load samples. Power-management policy can also cause this, so it is only a possible limiting signal.")

    hot_cpu = cpu_temp is not None and cpu_temp >= 95.0
    hot_gpu = gpu_temp is not None and gpu_temp >= 90.0
    if hot_cpu or hot_gpu:
        severity = "critical" if ((cpu_temp or 0) >= 98.0 or (gpu_temp or 0) >= 95.0) else "warning"
        parts = []
        if hot_cpu:
            parts.append(f"CPU temperature is {cpu_temp:.1f} °C (threshold 95 °C)")
        if hot_gpu:
            parts.append(f"GPU temperature is {gpu_temp:.1f} °C (threshold 90 °C)")
        return _finding(
            "thermal_bottleneck", "Cooling", "THERMAL THROTTLING", "detected", severity, "Moderate", evidence,
            "; ".join(parts) + ". At these temperatures the processor or GPU may reduce clock speed to protect itself, which lowers performance.",
            "Improve airflow and keep vents clear. Clean dust from fans and heatsinks, use a cooling pad or stand for a laptop, and avoid blocking the exhaust. If temperatures stay this high at idle, consider professional servicing.",
        )
    if possible_clock_limit:
        return _finding(
            "thermal_bottleneck", "Cooling", "POSSIBLE THERMAL OR POWER LIMITING", "detected", "warning", "Low", evidence,
            "Clock speed dropped well below the rated frequency during high-load samples. This can come from thermal throttling, power limits, or battery/power-mode settings; NEXUS cannot confirm which from available sensors.",
            "Compare behavior on the plugged-in high-performance power plan with vents clear. Monitor temperatures and clock speed under load. If performance stays low, check cooling and firmware power limits.",
        )
    if cpu_temp is None:
        gpu_note = f" The available GPU sensor reads {gpu_temp:.1f} °C, which is within range." if gpu_temp is not None else ""
        return _finding(
            "thermal_bottleneck", "Cooling", "THERMAL THROTTLING", "insufficient_data", "info", "Low", evidence,
            f"No CPU temperature sensor is exposed by this system, so processor thermal throttling cannot be assessed.{gpu_note}",
            "Run a hardware monitoring driver (for example LibreHardwareMonitor) to expose CPU temperatures, or watch for sustained clock drops during heavy load.",
        )
    return _finding(
        "thermal_bottleneck", "Cooling", "THERMAL THROTTLING", "not_detected", "info", "Moderate", evidence,
        "Measured temperatures stayed below the throttling thresholds and no clock-limiting signal was observed.",
        "No thermal bottleneck is reported. Re-check during a long, heavy workload.",
    )


def detect_bottlenecks(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    tel = telemetry or {}
    findings = [
        _cpu_check(tel, history),
        _ram_check(tel, history),
        _gpu_check(tel, history),
        _storage_check(inventory, tel),
        _thermal_check(inventory, tel, history),
    ]
    detected = [f for f in findings if f["status"] == "detected"]
    insufficient = [f for f in findings if f["status"] == "insufficient_data"]
    if detected:
        summary = f"{len(detected)} bottleneck finding(s) confirmed by sustained evidence: " + "; ".join(f["title"].title() for f in detected) + "."
        if insufficient:
            summary += f" {len(insufficient)} check(s) have insufficient data."
    elif insufficient:
        summary = f"No bottleneck was confirmed. {len(insufficient)} check(s) have insufficient data or need a longer observation window."
    else:
        summary = "No bottleneck was confirmed. All checks had enough evidence and stayed below their thresholds."
    return {
        "summary": summary,
        "findings": findings,
        "detected_count": len(detected),
        "insufficient_count": len(insufficient),
        "observation_window_samples": len(history),
        "thresholds": {
            "cpu_sustained_avg_percent": 85, "ram_low_available_percent": 10,
            "gpu_sustained_util_percent": 95, "gpu_vram_percent": 90,
            "storage_low_free_percent": 10, "storage_low_free_gb": 10,
            "cpu_thermal_c": 95, "gpu_thermal_c": 90,
            "minimum_samples": {"cpu": MIN_CPU_SAMPLES, "ram": MIN_RAM_SAMPLES, "gpu": MIN_GPU_SAMPLES},
        },
    }
