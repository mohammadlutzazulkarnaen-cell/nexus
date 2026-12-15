"""Local rule-based system intelligence: alerts, recommendations, and summaries."""
from __future__ import annotations

from typing import Any

from .helpers import fmt_bytes, num, values

SEVERITY_RANK = {"critical": 0, "warning": 1, "recommendation": 2, "info": 3}


def _item(key: str, severity: str, category: str, title: str, message: str, evidence: list[str], recommendation: str) -> dict[str, Any]:
    return {
        "key": key, "severity": severity, "category": category, "title": title,
        "message": message, "evidence": [e for e in evidence if e], "recommendation": recommendation,
    }


def _disk_thresholds(drive: dict[str, Any]) -> tuple[float, float] | None:
    total = num(drive.get("total") or drive.get("total_bytes"))
    free = num(drive.get("free") if drive.get("free") is not None else drive.get("free_bytes"))
    if total and free is not None:
        return free / total * 100.0, free
    total = num(drive.get("capacity_bytes"))
    used_pct = num((drive.get("usage") or {}).get("percent"))
    if total and used_pct is not None:
        free = total * (100.0 - used_pct) / 100.0
        return 100.0 - used_pct, free
    return None


def build_insights(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]],
                   health: dict[str, Any], bottlenecks: dict[str, Any], readiness: dict[str, Any]) -> dict[str, Any]:
    tel = telemetry or {}
    items: list[dict[str, Any]] = []
    overall = health.get("overall") or {}
    comps = health.get("components") or {}

    # System summary (always available)
    measured_count = overall.get("measured_components")
    items.append(_item(
        "system_summary", "info", "summary", "System condition summary",
        overall.get("summary") or "System condition is not assessed yet.",
        [f"Condition index: {overall.get('score')}/100 ({overall.get('status')})." if overall.get("score") is not None else "No condition index is available.",
         f"Measured components: {measured_count}/{overall.get('total_components')}.",
         f"Bottlenecks confirmed: {bottlenecks.get('detected_count', 0)}; checks with insufficient data: {bottlenecks.get('insufficient_count', 0)}.",
         f"Future readiness: {(readiness.get('summary') or '').strip()}"],
        "Open My Laptop Future Report for the full assessment and recommendations.",
    ))

    # CPU high utilization (short-term)
    cpu_vals = values(history, "cpu")
    current_cpu = num((tel.get("cpu") or {}).get("usage_percent"))
    recent = cpu_vals[-6:]
    recent_avg = sum(recent) / len(recent) if recent else None
    if current_cpu is not None and recent_avg is not None and (current_cpu >= 95.0 or (len(recent) >= 4 and recent_avg >= 90.0 and current_cpu >= 85.0)):
        top = ((tel.get("top_processes") or {}).get("by_cpu") or [])[:3]
        top_text = ", ".join(f"{p.get('name')} ({p.get('cpu_percent')}%)" for p in top)
        items.append(_item(
            "cpu_high", "warning", "performance", "CPU utilization is unusually high",
            f"CPU utilization is {current_cpu:.1f}% and averaged {recent_avg:.1f}% over the last {len(recent)} samples.",
            [f"Current CPU utilization: {current_cpu:.1f}%.",
             f"Recent average over {len(recent)} samples: {recent_avg:.1f}% (peak {max(cpu_vals[-20:]) if cpu_vals else current_cpu:.1f}%).",
             f"Top CPU processes: {top_text}." if top_text else "Top CPU process data is unavailable.",
             "High utilization is a load signal, not evidence of hardware damage."],
            "Open Process Manager to identify heavy consumers. Close unnecessary applications or wait for the current task to finish. This alert clears when CPU activity returns to normal.",
        ))

    # Memory pressure
    ram_vals = values(history, "ram")
    current_ram = num((tel.get("memory") or {}).get("percent"))
    last8 = ram_vals[-8:]
    min_avail = min((100.0 - v for v in last8), default=None)
    avg8 = sum(last8) / len(last8) if last8 else None
    if current_ram is not None and ((current_ram >= 95.0) or (len(last8) >= 5 and avg8 is not None and avg8 >= 88.0 and min_avail is not None and min_avail <= 10.0)):
        mem = tel.get("memory") or {}
        top_mem = ((tel.get("top_processes") or {}).get("by_memory") or [])[:3]
        items.append(_item(
            "ram_pressure", "warning", "memory", "Memory pressure detected",
            "Memory utilization is approaching the available capacity, which can cause paging and slowdowns.",
            [f"Current memory utilization: {current_ram:.1f}%.",
             f"Average over the last {len(last8)} samples: {avg8:.1f}%." if avg8 is not None else "",
             f"Available memory: {fmt_bytes(mem.get('available_bytes'))} of {fmt_bytes(mem.get('total_bytes'))}." + (f" Lowest available in window: {max(0.0, min_avail):.1f}%." if min_avail is not None else ""),
             "Top memory processes: " + ", ".join(f"{p.get('name')} ({fmt_bytes(p.get('memory_bytes'))})" for p in top_mem) + "." if top_mem else ""],
            "Close background applications you do not need. If this alert returns during normal use, compare a memory upgrade in Hardware Comparison.",
        ))

    # Storage free space
    drives = [(d.get("letter") or "Disk", d) for d in (tel.get("disks") or []) if d.get("available")]
    if not drives:
        drives = [(d.get("letter") or "Disk", d) for d in ((inventory.get("storage") or {}).get("drives") or [])]
    for label, drive in drives:
        thresholds = _disk_thresholds(drive)
        if thresholds is None:
            continue
        pct, free = thresholds
        safe_key = "".join(ch for ch in label if ch.isalnum()) or "disk"
        total = num(drive.get("total") or drive.get("total_bytes") or drive.get("capacity_bytes"))
        if pct < 10.0 or free < 10 * 1024 ** 3:
            critical = pct < 5.0 or free < 5 * 1024 ** 3
            items.append(_item(
                f"storage_low_{safe_key}", "critical" if critical else "warning", "storage",
                f"Low storage space on {label}",
                f"{label} has only {fmt_bytes(free)} free ({pct:.1f}% of {fmt_bytes(total)}). A nearly full drive can slow updates and temporary-file activity.",
                [f"Free space: {fmt_bytes(free)} of {fmt_bytes(total)} ({pct:.1f}% free).", "Threshold: below 10% free or below 10 GB free."],
                "Free space with Storage Sense or Disk Cleanup, move large files to another drive, or upgrade to a larger SSD. Keep at least 10–15% free on the Windows drive.",
            ))
        elif pct < 15.0 or free < 20 * 1024 ** 3:
            items.append(_item(
                f"storage_filling_{safe_key}", "recommendation", "storage", f"Storage space is filling up on {label}",
                f"{label} has {fmt_bytes(free)} free ({pct:.1f}%). Planning ahead avoids low-space slowdowns.",
                [f"Free space: {fmt_bytes(free)} of {fmt_bytes(total)} ({pct:.1f}% free).", "Watch threshold: below 15% free or below 20 GB free."],
                "Review large downloads, caches, and old project files before the drive becomes low on space.",
            ))

    # Component health alerts
    storage_health = comps.get("storage") or {}
    if storage_health.get("status") in ("CAUTION", "CRITICAL"):
        items.append(_item(
            "storage_health", "critical" if storage_health["status"] == "CRITICAL" else "warning", "hardware",
            "Storage health needs attention",
            storage_health.get("summary") or "A storage device reported a health warning.",
            [e["text"] for e in (storage_health.get("evidence") or []) if e.get("type") in ("measured", "estimated")][:4],
            "Back up important files now. Check SMART details in Storage Monitor and plan a drive replacement if warnings persist or increase.",
        ))
    battery = inventory.get("battery") or {}
    battery_health = num(battery.get("health_percent"))
    if battery.get("available") and battery_health is not None and battery_health < 80.0:
        items.append(_item(
            "battery_degraded", "critical" if battery_health < 50.0 else "warning", "battery",
            "Battery capacity has decreased" + (" significantly" if battery_health < 50.0 else ""),
            f"Battery health is estimated at {battery_health:.1f}% of design capacity (wear {max(0.0, 100.0 - battery_health):.1f}%).",
            [f"Design capacity: {battery.get('design_capacity_mwh')} mWh; full-charge capacity: {battery.get('full_charge_capacity_mwh')} mWh.",
             f"Capacity source: {battery.get('capacity_source') or 'firmware'}.",
             "Health is calculated by comparing full-charge capacity with design capacity."],
            "Keep the laptop plugged in for long tasks and plan a battery replacement if runtime no longer meets your needs. Capacity readings can vary slightly with calibration.",
        ))

    # Temperatures
    temps = tel.get("temperatures") or {}
    cpu_temp = num(temps.get("cpu_c"))
    gpu_temp = num(temps.get("gpu_c"))
    if cpu_temp is not None and cpu_temp >= 90.0:
        items.append(_item(
            "cpu_temp_high", "critical" if cpu_temp >= 95.0 else "warning", "thermal", "High CPU temperature",
            f"The processor temperature sensor reads {cpu_temp:.1f} °C.",
            [f"CPU temperature: {cpu_temp:.1f} °C (warning at 90 °C, critical at 95 °C).", "Measured from an exposed processor temperature sensor."],
            "Save your work, close heavy applications, and check that vents and fans are not blocked. If temperatures stay high at idle, consider cleaning or servicing the cooling system.",
        ))
    if gpu_temp is not None and gpu_temp >= 85.0:
        items.append(_item(
            "gpu_temp_high", "critical" if gpu_temp >= 90.0 else "warning", "thermal", "High GPU temperature",
            f"The GPU temperature sensor reads {gpu_temp:.1f} °C.",
            [f"GPU temperature: {gpu_temp:.1f} °C from {(tel.get('gpu') or {}).get('source') or 'GPU sensor'} (warning at 85 °C, critical at 90 °C)."],
            "Reduce graphics load or game settings, improve airflow, and let the system cool. Persistent high GPU temperatures can cause clock reduction.",
        ))

    # RAM configuration recommendation
    memory = inventory.get("memory") or {}
    modules = memory.get("module_count") or len(memory.get("modules") or [])
    slots = memory.get("slots_total")
    if modules == 1 and slots and slots >= 2:
        items.append(_item(
            "ram_single_channel", "recommendation", "configuration", "Single memory module detected",
            f"One memory module is installed in a system with {slots} memory slots. Adding a matching module enables dual-channel operation.",
            [f"Detected {modules} module in {slots} slots; total memory {fmt_bytes(memory.get('total_bytes'))}.",
             f"Memory type: {memory.get('generation')}" + (f" at {memory.get('frequency_mts')} MT/s." if memory.get("frequency_mts") else ".")],
            "For higher memory bandwidth, consider adding a matching module (same generation, speed, and ideally capacity). Verify slot access and soldered memory in your device manual first.",
        ))

    if tel and (tel.get("network") or {}).get("available") and not (tel.get("network") or {}).get("connected"):
        items.append(_item(
            "network_disconnected", "recommendation", "network", "No active network link",
            "Windows reports no active network interface.",
            ["All detected network interfaces are currently down or disconnected."],
            "Check Wi-Fi or Ethernet if you expect to be online. NEXUS keeps working offline with local data.",
        ))

    items.sort(key=lambda i: (SEVERITY_RANK.get(i["severity"], 9), i["title"]))
    counts = {sev: sum(1 for i in items if i["severity"] == sev) for sev in ("critical", "warning", "recommendation", "info")}
    active_warnings = counts["critical"] + counts["warning"]
    summary = (
        f"{counts['critical']} critical alert(s), {counts['warning']} warning(s), and {counts['recommendation']} recommendation(s) are active."
        if active_warnings else
        f"No critical warnings. {counts['recommendation']} recommendation(s) and {counts['info']} informational insight(s) are available."
    )
    return {"items": items, "counts": counts, "summary": summary, "rules": "Local deterministic rule engine. No cloud AI or paid API is used."}
