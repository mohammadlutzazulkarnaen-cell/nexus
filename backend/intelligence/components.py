"""Per-component intelligence for the 3D Hardware Explorer and detail panels."""
from __future__ import annotations

from typing import Any

from .helpers import fmt_bytes, fmt_number, fmt_rate, num

DISPLAY_NAMES = {
    "cpu": "Processor", "ram": "Memory", "gpu": "Graphics", "storage": "Storage",
    "battery": "Battery", "motherboard": "Motherboard", "cooling": "Cooling System", "network": "Network Adapter",
}
CATEGORIES = {
    "cpu": "COMPUTE", "ram": "MEMORY", "gpu": "GRAPHICS", "storage": "STORAGE",
    "battery": "POWER", "motherboard": "PLATFORM", "cooling": "THERMAL", "network": "CONNECTIVITY",
}


def _spec(label: str, value: Any) -> dict[str, Any]:
    if value is None or value == "":
        return {"label": label, "value": None, "available": False}
    return {"label": label, "value": str(value), "available": True}


def _mhz_text(mhz: float | None) -> str | None:
    if mhz is None:
        return None
    return f"{mhz / 1000:.2f} GHz ({mhz:.0f} MHz)"


def _dedupe(items: list[str]) -> list[str]:
    out: list[str] = []
    for item in items:
        text = (item or "").strip()
        if text and text not in out:
            out.append(text)
    return out


def _base(key: str, name: str, summary: str, specs: list[dict[str, Any]], performance: list[str], limitations: list[str],
          recommendations: list[str], health: dict[str, Any], longevity: dict[str, Any]) -> dict[str, Any]:
    return {
        "key": key, "name": name, "category": CATEGORIES[key], "summary": summary, "specs": specs,
        "performance": _dedupe(performance), "limitations": _dedupe(limitations),
        "recommendations": _dedupe(recommendations), "health": health, "longevity": longevity,
    }


def build_components(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any],
                     longevity: dict[str, Any], bottlenecks: dict[str, Any]) -> dict[str, dict[str, Any]]:
    tel = telemetry or {}
    hc = health.get("components") or {}
    li = longevity.get("items") or {}
    findings = {f["key"]: f for f in (bottlenecks.get("findings") or [])}
    cpu_inv = inventory.get("cpu") or {}
    cpu_tel = tel.get("cpu") or {}
    cpu_health = hc.get("cpu") or {}
    cpu_life = li.get("cpu") or {}
    cpu_limitations: list[str] = []
    cpu_recs: list[str] = []
    cpu_perf: list[str] = []
    if cpu_inv.get("available"):
        cores, threads, base = cpu_inv.get("cores_physical"), cpu_inv.get("cores_logical"), num(cpu_inv.get("base_frequency_mhz"))
        cpu_perf.append(
            f"{cores} physical cores and {threads} logical threads with a {base:.0f} MHz rated clock." if base else
            f"{cores} physical cores and {threads} logical threads."
        )
        if (threads or 0) >= 12:
            cpu_perf.append("High-throughput profile: suitable for compilation, multitasking, and parallel workloads. Single-core performance is not benchmarked by NEXUS.")
        elif (threads or 0) >= 8:
            cpu_perf.append("Mainstream profile: suitable for everyday productivity, programming, and moderate multitasking.")
        elif (threads or 0) >= 4:
            cpu_perf.append("Entry profile: suitable for everyday tasks. Heavy parallel workloads may feel slow.")
        else:
            cpu_perf.append("Basic profile: intended for light, everyday tasks.")
        if cpu_inv.get("l3_cache_kb"):
            cpu_perf.append(f"Cache: {cpu_inv['l2_cache_kb'] or 0:,} KB L2 and {cpu_inv['l3_cache_kb']:,} KB L3 reported by firmware.")
        else:
            cpu_limitations.append("L3 cache size was not reported by the firmware.")
        temp = num(cpu_tel.get("temperature_c"))
        if temp is not None:
            cpu_perf.append(f"Current temperature is {temp:.1f} °C. " + ("Thermal headroom looks normal." if temp <= 85 else "Temperature is elevated and should be watched."))
        else:
            cpu_limitations.append("CPU temperature is not exposed on this system; thermal behavior cannot be measured directly.")
            cpu_recs.append("Install a local hardware-monitoring driver such as LibreHardwareMonitor to expose CPU temperatures for thermal analysis.")
        if findings.get("cpu_bottleneck", {}).get("detected"):
            cpu_recs.append("Sustained CPU saturation was detected. Review the top CPU processes in Process Manager.")
        if findings.get("cpu_bottleneck", {}).get("status") == "insufficient_data":
            cpu_recs.append("Keep NEXUS running for at least 10 seconds to complete the CPU saturation check.")
        cpu_summary = (
            f"{cpu_inv.get('manufacturer') or ''} {cpu_inv.get('model') or 'Processor'} — {cores} cores / {threads} threads. "
            + ("A temperature sensor is not exposed, so health remains UNKNOWN." if cpu_health.get("status") == "UNKNOWN" else f"Condition is {cpu_health.get('status')}.")
        ).strip()
    else:
        cpu_summary = "Processor details were not detected."
        cpu_perf.append("Processor information is unavailable.")
    cpu_specs = [
        _spec("Manufacturer", cpu_inv.get("manufacturer")), _spec("Model", cpu_inv.get("model")),
        _spec("Architecture", cpu_inv.get("architecture")), _spec("Physical cores", cpu_inv.get("cores_physical")),
        _spec("Logical threads", cpu_inv.get("cores_logical")), _spec("Base / rated clock", _mhz_text(num(cpu_inv.get("base_frequency_mhz")))),
        _spec("Current clock", _mhz_text(num(cpu_tel.get("frequency_mhz")) or num(cpu_inv.get("current_frequency_mhz")))),
        _spec("Current utilization", f"{num(cpu_tel.get('usage_percent')):.1f}%" if num(cpu_tel.get("usage_percent")) is not None else None),
        _spec("Temperature", f"{num(cpu_tel.get('temperature_c')):.1f} °C" if num(cpu_tel.get("temperature_c")) is not None else None),
        _spec("L2 cache", f"{cpu_inv['l2_cache_kb']:,} KB" if cpu_inv.get("l2_cache_kb") else None),
        _spec("L3 cache", f"{cpu_inv['l3_cache_kb']:,} KB" if cpu_inv.get("l3_cache_kb") else None),
        _spec("Socket", cpu_inv.get("socket")),
    ]
    cpu = _base("cpu", "Processor", cpu_summary, cpu_specs, cpu_perf, cpu_limitations, cpu_recs, cpu_health, cpu_life)

    # ---------------- RAM ----------------
    mem_inv = inventory.get("memory") or {}
    mem_tel = tel.get("memory") or {}
    mem_health = hc.get("ram") or {}
    mem_life = li.get("ram") or {}
    total = num(mem_inv.get("total_bytes"))
    gb = total / 1024 ** 3 if total else None
    modules = mem_inv.get("modules") or []
    mem_perf: list[str] = []
    mem_limits: list[str] = []
    mem_recs: list[str] = []
    if mem_inv.get("available") and gb is not None:
        if modules:
            module_text = ", ".join(f"{fmt_bytes(m.get('capacity_bytes'))} {m.get('memory_type') or ''} {m.get('configured_speed_mts') or ''} MT/s".strip() for m in modules[:4])
            mem_perf.append(f"{len(modules)} module(s) detected: {module_text}.")
        if len(modules) >= 2:
            mem_perf.append("Multi-module configuration is present (dual-channel capable when populated symmetrically).")
        elif len(modules) == 1:
            mem_perf.append("Single module detected; memory runs in single-channel mode unless another module is added.")
        if gb >= 16:
            mem_perf.append(f"{fmt_bytes(total)} capacity is suitable for everyday multitasking, programming, and moderate creative work. Heavy virtual machines or 8K media work benefit from more.")
        elif gb >= 8:
            mem_perf.append(f"{fmt_bytes(total)} capacity handles everyday tasks, but heavy multitasking or large projects will benefit from 16 GB or more.")
        else:
            mem_perf.append(f"{fmt_bytes(total)} capacity is limited for modern multitasking.")
        avg_used = num(mem_tel.get("percent"))
        if avg_used is not None:
            mem_perf.append(f"Current utilization is {avg_used:.1f}% ({fmt_bytes(mem_tel.get('available_bytes'))} available).")
        if mem_health.get("status") in ("FAIR", "CAUTION"):
            mem_recs.append("Memory pressure was observed. Close unnecessary background applications or evaluate a RAM upgrade.")
        if len(modules) == 1 and (mem_inv.get("slots_total") or 0) >= 2:
            mem_recs.append("Add a matching module in the free slot to enable dual-channel bandwidth.")
        if gb < 16:
            mem_recs.append(f"Consider upgrading toward 16 GB for comfortable multitasking (current: {fmt_bytes(total)}). Check soldered memory and slot availability first.")
        elif gb >= 16 and mem_health.get("status") not in ("FAIR", "CAUTION"):
            mem_recs.append("Capacity is adequate for typical workloads; no memory upgrade is needed unless your observed memory pressure increases.")
        if not modules:
            mem_limits.append("Individual module details are not exposed; only total capacity is known.")
        mem_limits.append("Maximum supported memory capacity is not exposed by Windows; check the device manual before upgrading.")
        mem_summary = f"{fmt_bytes(total)} {mem_inv.get('generation') or 'memory'}" + (f" at {mem_inv.get('frequency_mts')} MT/s" if mem_inv.get("frequency_mts") else "") + f" in {len(modules) or 'an unknown number of'} module(s). Condition: {mem_health.get('status', 'UNKNOWN')} (operating-condition estimate)."
    else:
        mem_summary = "Memory details were not detected."
        mem_perf.append("Memory information is unavailable.")
    mem_specs = [
        _spec("Total capacity", fmt_bytes(total) if total else None), _spec("Memory generation", mem_inv.get("generation") if mem_inv.get("generation") != "Unavailable" else None),
        _spec("Frequency", f"{mem_inv.get('frequency_mts')} MT/s" if mem_inv.get("frequency_mts") else None),
        _spec("Form factor", mem_inv.get("form_factor") if mem_inv.get("form_factor") != "Unavailable" else None),
        _spec("Module configuration", f"{len(modules)} × module(s)" if modules else None),
        _spec("Slots used / total", f"{mem_inv.get('slots_used')} / {mem_inv.get('slots_total')}" if mem_inv.get("slots_used") and mem_inv.get("slots_total") else None),
        _spec("Current utilization", f"{num(mem_tel.get('percent')):.1f}%" if num(mem_tel.get("percent")) is not None else None),
        _spec("Available memory", fmt_bytes(mem_tel.get("available_bytes")) if mem_tel.get("available_bytes") is not None else None),
        _spec("Swap / page file", f"{num(mem_tel.get('swap_percent')):.1f}% used" if num(mem_tel.get("swap_percent")) is not None and (mem_tel.get("swap_total_bytes") or 0) > 0 else None),
        _spec("Module details", "; ".join(f"{m.get('manufacturer') or 'Unknown'} {m.get('part_number') or ''}".strip() for m in modules[:2]) if modules else None),
    ]
    ram = _base("ram", "Memory", mem_summary, mem_specs, mem_perf, mem_limits, mem_recs, mem_health, mem_life)
    return {"cpu": cpu, "ram": ram, **build_components_part2(inventory, telemetry, health, longevity, bottlenecks)}


def _gpu_component(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any], bottlenecks: dict[str, Any]) -> dict[str, Any]:
    tel = telemetry or {}
    hc = (health.get("components") or {}).get("gpu") or {}
    life = (longevity.get("items") or {}).get("gpu") or {}
    finding = next((f for f in (bottlenecks.get("findings") or []) if f["key"] == "gpu_bottleneck"), None)
    gpu_inv = inventory.get("gpu") or {}
    adapters = gpu_inv.get("adapters") or []
    gpu_tel = tel.get("gpu") or {}
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    if not adapters:
        return _base("gpu", "Graphics", "No graphics adapter was detected.", [_spec("Adapter", None)], ["GPU information is unavailable."], ["No graphics adapter was reported by Windows."], [], hc, life)
    idx = gpu_inv.get("primary_index") or 0
    primary = adapters[idx] if idx < len(adapters) else adapters[0]
    name = primary.get("name") or "Graphics adapter"
    integrated = bool(primary.get("integrated"))
    vram = num(primary.get("dedicated_memory_bytes"))
    vram_gb = vram / 1024 ** 3 if vram else None
    util = num(gpu_tel.get("utilization_percent"))
    temp = num(gpu_tel.get("temperature_c"))
    if integrated:
        perf.append(f"{name} is integrated graphics that shares system memory ({fmt_bytes(primary.get('shared_memory_bytes'))} system RAM). It has no dedicated VRAM.")
        perf.append("Gaming suitability: limited to older, lightweight, or low-setting titles. General display, office work, and lightweight design tasks are suitable.")
        perf.append("Photo editing is workable with sufficient RAM. Video editing is limited to simple 1080p projects. Heavy 3D rendering is not suitable.")
        recs.append("Keep memory in dual-channel mode and reserve RAM for graphics if you rely on integrated graphics.")
    else:
        perf.append(f"{name} is a discrete graphics adapter" + (f" with {vram_gb:.1f} GB of dedicated VRAM ({primary.get('vram_source') or 'Windows'})." if vram_gb is not None else "; dedicated VRAM could not be determined."))
        vram_score = vram_gb or 0
        if vram_score >= 8:
            perf.append("Gaming suitability: strong for modern titles at 1080p and capable at higher resolutions in many titles. Frame rates are not benchmarked by NEXUS.")
            perf.append("Design and photo editing: strong. Video editing: well suited to 1080p and practical for many 4K projects. 3D rendering: suitable for moderate scenes; very large scenes benefit from more VRAM.")
        elif vram_score >= 6:
            perf.append("Gaming suitability: suitable for modern titles at 1080p with moderate or tuned settings; heavy ray tracing and maximum textures may need lower settings or more VRAM.")
            perf.append("Design and photo editing: good. Video editing: good for 1080p and moderate 4K timelines. 3D rendering: entry to moderate; larger scenes may exceed 6 GB VRAM.")
        elif vram_score >= 4:
            perf.append("Gaming suitability: covers many modern titles at 1080p with low-to-moderate settings. Design is suitable; video editing is fine for 1080p. 3D rendering is limited to small or moderate scenes.")
        else:
            perf.append("Gaming suitability: older or lighter titles at reduced settings. Design and photo editing are workable; video editing and 3D rendering are limited by the small VRAM budget.")
    if gpu_tel.get("available"):
        perf.append(f"Live telemetry source: {gpu_tel.get('source')}." + (f" Current utilization is {util:.1f}% with {fmt_bytes(gpu_tel.get('dedicated_used_bytes'))} dedicated memory in use." if util is not None else ""))
        if gpu_tel.get("note"):
            limits.append(gpu_tel["note"])
    else:
        limits.append(gpu_tel.get("note") or "Live GPU utilization is unavailable.")
    if temp is None:
        limits.append("GPU temperature is not available from the active telemetry source.")
    limits.append("NEXUS does not use a benchmark database, so graphics performance statements are capability guidance rather than measured frame rates.")
    if len(adapters) > 1:
        others = ", ".join(a.get("name") for i, a in enumerate(adapters) if i != idx)
        perf.append(f"Additional display adapter(s): {others}. Utilization telemetry covers the primary adapter.")
    if finding and finding.get("detected"):
        recs.append("A possible GPU limitation was detected under load. Lower texture or resolution settings and confirm with in-app metrics.")
    if not integrated and vram_gb is not None and vram_gb <= 4:
        recs.append("Prefer lower texture settings in games to stay within the 4 GB VRAM budget.")
    if hc.get("status") in ("FAIR", "CAUTION", "CRITICAL"):
        recs.append("Improve airflow and reduce sustained load until GPU temperatures return to normal.")
    if integrated:
        recs.append("For gaming, video editing, or 3D rendering, a discrete GPU is the main upgrade. Laptop GPUs are usually soldered, so verify before considering an upgrade.")
    specs = [
        _spec("Primary adapter", name), _spec("Manufacturer", primary.get("manufacturer")),
        _spec("Type", "Integrated (shared memory)" if integrated else "Discrete"),
        _spec("Dedicated memory", f"{vram_gb:.1f} GB" if vram_gb is not None else None),
        _spec("Shared memory", fmt_bytes(primary.get("shared_memory_bytes")) if primary.get("shared_memory_bytes") else None),
        _spec("Architecture", primary.get("video_processor")),
        _spec("Utilization", f"{util:.1f}%" if util is not None else None),
        _spec("Temperature", f"{temp:.1f} °C" if temp is not None else None),
        _spec("Dedicated memory in use", fmt_bytes(gpu_tel.get("dedicated_used_bytes")) if gpu_tel.get("dedicated_used_bytes") is not None else None),
        _spec("Driver version", primary.get("driver_version")), _spec("Driver date", primary.get("driver_date")),
        _spec("Device status", primary.get("status")),
    ]
    summary = f"{name} — {'integrated graphics' if integrated else 'discrete GPU'}" + (f" with {vram_gb:.1f} GB dedicated VRAM" if vram_gb is not None else "") + f". Condition: {hc.get('status', 'UNKNOWN')}."
    return _base("gpu", "Graphics", summary, specs, perf, limits, recs, hc, life)


def _storage_component(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any], health_placeholder: Any = None) -> dict[str, Any]:
    tel = telemetry or {}
    hc = (health.get("components") or {}).get("storage") or {}
    life = (longevity.get("items") or {}).get("storage") or {}
    drives = (inventory.get("storage") or {}).get("drives") or []
    live_by_letter = {d.get("letter"): d for d in (tel.get("disks") or []) if d.get("letter")}
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    specs: list[dict[str, Any]] = []
    if not drives:
        return _base("storage", "Storage", "No storage device was detected.", [_spec("Drive", None)], ["Storage information is unavailable."], ["No drive was detected by Windows Storage."], [], hc, life)
    for drive in drives:
        label = drive.get("letter") or "Disk"
        smart = drive.get("smart") or {}
        live = live_by_letter.get(label) or {}
        total = live.get("total_bytes") or (drive.get("usage") or {}).get("total") or drive.get("capacity_bytes")
        free = live.get("free_bytes") if live.get("available") else (drive.get("usage") or {}).get("free")
        used_pct = live.get("percent") if live.get("percent") is not None else (drive.get("usage") or {}).get("percent")
        smart_available = bool(smart.get("available"))
        specs.extend([
            _spec(f"{label} drive", f"{drive.get('model') or 'Unknown'} ({drive.get('media_type') or 'Unknown'}, {drive.get('bus_type') or 'interface unknown'})"),
            _spec(f"{label} capacity", f"{fmt_bytes(total)} total" + (f", {fmt_bytes(free)} free ({100 - (used_pct or 0):.1f}%)" if free is not None and used_pct is not None else "")),
            _spec(f"{label} filesystem", drive.get("filesystem") if drive.get("filesystem") != "Unavailable" else None),
            _spec(f"{label} health status", drive.get("health_status") if drive.get("health_status") != "Unknown" else None),
            _spec(f"{label} wear", f"{smart.get('wear_percent')}% endurance used" if smart.get("wear_percent") is not None else None),
            _spec(f"{label} power-on hours", f"{int(smart['power_on_hours']):,} h" if smart.get("power_on_hours") is not None else None),
            _spec(f"{label} temperature", f"{smart.get('temperature_c')} °C" if smart.get("temperature_c") is not None else None),
            _spec(f"{label} firmware", drive.get("firmware") if drive.get("firmware") else None),
        ])
        media = drive.get("media_type") or "Unknown"
        if media == "SSD":
            perf.append(f"{label}: {drive.get('model') or 'SSD'} is a {drive.get('bus_type') or 'SSD'} solid-state drive" + (f" with {fmt_bytes(total)} capacity and {fmt_bytes(free)} free ({used_pct:.1f}% used)." if free is not None and used_pct is not None and total else "."))
            perf.append(f"{label}: SSDs have no moving parts and are well suited to the operating system and active projects. Actual read/write speed is not benchmarked by NEXUS.")
        elif media == "HDD":
            perf.append(f"{label}: mechanical hard drive" + (f" with {fmt_bytes(total)} capacity and {fmt_bytes(free)} free ({used_pct:.1f}% used)." if free is not None and used_pct is not None and total else ".") + " Slower random access can limit boot time and application loading compared with an SSD.")
        else:
            perf.append(f"{label}: storage media type is not confirmed by Windows.")
        if smart_available:
            bits = []
            if smart.get("wear_percent") is not None:
                bits.append(f"wear {smart['wear_percent']}%")
            if smart.get("power_on_hours") is not None:
                bits.append(f"{int(smart['power_on_hours']):,} power-on hours")
            perf.append(f"{label}: SMART reliability counters available — " + ", ".join(bits) + ".")
        else:
            limits.append(f"{label}: detailed SMART wear and error counters are not exposed by Windows for this drive. Only the Windows Storage health status is available.")
        if drive.get("health_status") == "Healthy":
            perf.append(f"{label}: Windows Storage reports health status Healthy and operational status {'/'.join(drive.get('operational_status') or []) or 'OK'}.")
        if used_pct is not None and (used_pct >= 90 or (free is not None and free < 10 * 1024 ** 3)):
            recs.append(f"Free space on {label}: it is {used_pct:.0f}% full" + (f" with only {fmt_bytes(free)} free" if free is not None else "") + ". Move large files, use Disk Cleanup or Storage Sense, or upgrade to a larger drive.")
        elif used_pct is not None and used_pct >= 85:
            recs.append(f"Watch free space on {label} ({used_pct:.0f}% used); plan cleanup before it becomes low.")
    if not any("Free space" in r or "Watch free space" in r for r in recs):
        recs.append("Free space is adequate on detected drives. Keep at least 10–15% free on the Windows drive and keep backups of important files.")
    if hc.get("status") in ("CAUTION", "CRITICAL"):
        recs.insert(0, "Storage health needs attention. Back up important data now and plan a drive replacement if the warning persists.")
    if hc.get("status") == "GOOD" and any(not (d.get("smart") or {}).get("available") for d in drives):
        recs.append("Windows reports Healthy, but wear is unknown. Keep regular backups because detailed SMART endurance data is unavailable.")
    summary = hc.get("summary") or "Storage condition is unavailable."
    return _base("storage", "Storage", summary, specs, perf, limits, recs, hc, life)


def _battery_component(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any]) -> dict[str, Any]:
    bat = inventory.get("battery") or {}
    live = (telemetry or {}).get("battery") or {}
    hc = (health.get("components") or {}).get("battery") or {}
    life = (longevity.get("items") or {}).get("battery") or {}
    if not bat.get("available"):
        return _base("battery", "Battery", "No battery is detected. This system appears to run from AC power only.", [_spec("Battery", "Not detected")], ["No battery is present, so battery performance and longevity do not apply."], [], [], hc, life)
    health_pct = num(bat.get("health_percent"))
    design = num(bat.get("design_capacity_mwh"))
    full = num(bat.get("full_charge_capacity_mwh"))
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    if health_pct is not None:
        perf.append(f"Estimated capacity health: {health_pct:.1f}% of design ({max(0.0, 100.0 - health_pct):.1f}% wear). This is calculated from firmware capacity readings.")
        if health_pct < 50:
            perf.append("Battery capacity is below 50% of design capacity. Mobile runtime is likely much shorter than when new.")
            recs.append("Plan a battery replacement, especially if you need unplugged runtime. Keep the laptop plugged in for long or heavy tasks.")
        elif health_pct < 80:
            perf.append("Battery capacity is below the common 80% replacement guideline; runtime is reduced but the battery remains usable.")
            recs.append("Consider a battery replacement when unplugged runtime no longer meets your needs.")
        else:
            perf.append("Battery health is at or above the 80% replacement guideline.")
    if live.get("present"):
        perf.append(f"Current charge: {live.get('percent')}% — {live.get('status') or 'status unknown'}.")
    if bat.get("cycle_count") is not None:
        perf.append(f"Cycle count reported by firmware: {bat['cycle_count']}.")
    else:
        limits.append("Cycle count is not exposed by the battery firmware.")
    limits.append("Capacity readings depend on battery firmware calibration and can vary with charge level, temperature, and recent use.")
    if health_pct is not None and health_pct >= 80:
        recs.append("If you usually use the laptop plugged in, enable the manufacturer's battery charge limit or conservation mode when available to slow further wear.")
    specs = [
        _spec("Manufacturer", bat.get("manufacturer")), _spec("Battery name", bat.get("name")), _spec("Chemistry", bat.get("chemistry")),
        _spec("Design capacity", f"{design:,.0f} mWh ({design / 1000:.1f} Wh)" if design else None),
        _spec("Full-charge capacity", f"{full:,.0f} mWh ({full / 1000:.1f} Wh)" if full else None),
        _spec("Current charge", f"{live.get('percent')}%" if live.get("percent") is not None else None),
        _spec("Charging status", live.get("status")),
        _spec("Estimated health", f"{health_pct:.1f}%" if health_pct is not None else None),
        _spec("Estimated wear", f"{bat.get('wear_percent')}%" if bat.get("wear_percent") is not None else None),
        _spec("Cycle count", bat.get("cycle_count")), _spec("Capacity source", bat.get("capacity_source")),
    ]
    summary = (hc.get("summary") or "Battery condition is unavailable.") + (f" Current charge is {live.get('percent')}% ({live.get('status')})." if live.get("present") and live.get("percent") is not None else "")
    return _base("battery", "Battery", summary, specs, perf, limits, recs, hc, life)


def _motherboard_component(inventory: dict[str, Any], health: dict[str, Any], longevity: dict[str, Any]) -> dict[str, Any]:
    board = inventory.get("motherboard") or {}
    memory = inventory.get("memory") or {}
    cpu = inventory.get("cpu") or {}
    storage = inventory.get("storage") or {}
    sysinfo = inventory.get("system") or {}
    hc = (health.get("components") or {}).get("motherboard") or {}
    life = (longevity.get("items") or {}).get("motherboard") or {}
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    if board.get("available"):
        perf.append(f"System board identified as {board.get('manufacturer') or 'Unknown manufacturer'} {board.get('model') or ''}".strip() + f" in a {sysinfo.get('manufacturer') or 'Unknown'} {sysinfo.get('model') or 'system'}.")
        perf.append(f"BIOS: {board.get('bios_vendor') or 'Unknown vendor'} {board.get('bios_version') or ''} ({board.get('bios_date') or 'date unavailable'}).".replace("  ", " "))
        if board.get("chipset"):
            perf.append(f"Partial chipset/platform identification from PnP devices: {board['chipset']}.")
            limits.append("Chipset identification is derived from Windows PnP device names and may be incomplete.")
        else:
            limits.append("The motherboard chipset model is not exposed by standard Windows interfaces.")
    else:
        limits.append("Motherboard identification was not available.")
    if memory.get("available"):
        perf.append(f"Memory compatibility observed: {memory.get('generation')} {memory.get('form_factor')}" + (f", {memory.get('module_count')} of {memory.get('slots_total')} slots populated" if memory.get("slots_total") else "") + f", {memory.get('frequency_mts') or 'unknown'} MT/s.")
    if cpu.get("socket"):
        perf.append(f"Processor socket designation reported by firmware: {cpu['socket']} ({cpu.get('model') or 'CPU'}).")
    drives = storage.get("drives") or []
    if drives:
        perf.append("Storage interfaces observed: " + ", ".join(sorted({f"{d.get('bus_type') or 'unknown bus'} ({d.get('media_type') or 'unknown media'})" for d in drives})) + ".")
    limits.append("Windows exposes no motherboard voltage, capacitor, or fault telemetry, so physical condition remains UNKNOWN.")
    recs.append("Use only firmware and chipset updates from the device manufacturer for this exact model. If a BIOS update is offered, follow the vendor instructions and keep AC power connected.")
    recs.append("Before upgrading memory or storage, confirm slot type, soldered components, and maximum capacity in the official service manual.")
    specs = [
        _spec("Manufacturer", board.get("manufacturer")), _spec("Model", board.get("model")), _spec("Board version", board.get("version")),
        _spec("BIOS vendor", board.get("bios_vendor")), _spec("BIOS version", board.get("bios_version")), _spec("BIOS date", board.get("bios_date")),
        _spec("Chipset / platform", board.get("chipset")), _spec("System", f"{sysinfo.get('manufacturer') or ''} {sysinfo.get('model') or ''}".strip() or None),
        _spec("Device type", sysinfo.get("device_type")), _spec("Memory form factor", memory.get("form_factor") if memory.get("form_factor") != "Unavailable" else None),
    ]
    return _base("motherboard", "Motherboard", hc.get("summary") or "Motherboard identified; physical condition cannot be scored.", specs, perf, limits, recs, hc, life)


def _cooling_component(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any]) -> dict[str, Any]:
    tel = telemetry or {}
    temps = tel.get("temperatures") or {}
    sensors = temps.get("sensors") or []
    fans = tel.get("fans") or []
    hc = (health.get("components") or {}).get("cooling") or {}
    life = (longevity.get("items") or {}).get("cooling") or {}
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    cpu_temp = num(temps.get("cpu_c"))
    gpu_temp = num(temps.get("gpu_c"))
    if sensors:
        perf.append("Available temperature readings: " + "; ".join(f"{s.get('label') or 'Sensor'} {s.get('value_c')} °C ({s.get('source') or 'sensor'})" for s in sensors) + ".")
    if fans:
        perf.append("Fan readings: " + "; ".join(f"{f.get('name') or 'Fan'} {f.get('speed_rpm')} RPM ({f.get('source') or 'firmware'})" for f in fans) + ".")
    if cpu_temp is None:
        limits.append("CPU temperature is not exposed by the firmware or a monitoring driver on this system. No value is estimated.")
        perf.append("CPU thermal throttling cannot be confirmed because no CPU temperature sensor is exposed.")
    if gpu_temp is None:
        limits.append("GPU temperature is not exposed by the active graphics driver or tool.")
    if not fans:
        limits.append("Fan speed is not exposed by the system firmware to Windows. No fan RPM value is estimated.")
    if (cpu_temp is not None and cpu_temp >= 95) or (gpu_temp is not None and gpu_temp >= 90):
        perf.append("Thermal throttling indicator: a measured temperature has reached or exceeded the warning threshold (CPU 95 °C / GPU 90 °C).")
        recs.append("Reduce load, keep vents clear, and let the system cool. Persistent high temperatures can reduce performance and component life.")
    elif sensors:
        perf.append("Thermal throttling indicator: no measured sensor has reached the warning threshold (CPU 95 °C / GPU 90 °C).")
    if cpu_temp is None:
        recs.append("Install LibreHardwareMonitor or an equivalent local monitoring driver to expose CPU temperature sensors.")
    recs.append("Keep vents and fan intakes free of dust and obstructions. For a laptop, a stand or cooling pad can improve airflow during heavy loads.")
    specs = [
        _spec("CPU temperature", f"{cpu_temp:.1f} °C" if cpu_temp is not None else None),
        _spec("GPU temperature", f"{gpu_temp:.1f} °C" if gpu_temp is not None else None),
        _spec("Temperature sensors", f"{len(sensors)} reporting" if sensors else None),
        _spec("Fan speed", "; ".join(f"{f.get('speed_rpm')} RPM" for f in fans) if fans else None),
        _spec("CPU thermal throttling indicator", ("Threshold reached" if cpu_temp is not None and cpu_temp >= 95 else ("No sensor exposed" if cpu_temp is None else "Below threshold"))),
        _spec("GPU thermal throttling indicator", ("Threshold reached" if gpu_temp is not None and gpu_temp >= 90 else ("No sensor exposed" if gpu_temp is None else "Below threshold"))),
        _spec("Thermal sources", ", ".join(sorted({s.get("source") for s in sensors if s.get("source")})) or None),
    ]
    return _base("cooling", "Cooling System", hc.get("summary") or "Thermal sensor data is unavailable.", specs, perf, limits, recs, hc, life)


def _network_component(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any]) -> dict[str, Any]:
    tel = telemetry or {}
    net_inv = inventory.get("network") or {}
    adapters = net_inv.get("adapters") or []
    net_tel = tel.get("network") or {}
    hc = (health.get("components") or {}).get("network") or {}
    life = (longevity.get("items") or {}).get("network") or {}
    if not adapters:
        return _base("network", "Network Adapter", "No network adapter was detected.", [_spec("Adapter", None)], ["Network adapter information is unavailable."], ["Windows reported no physical network adapter."], [], hc, life)
    perf: list[str] = []
    limits: list[str] = []
    recs: list[str] = []
    active_ifaces = [i for i in (net_tel.get("interfaces") or []) if i.get("is_up") and "loopback" not in (i.get("name") or "").lower()]
    if net_tel.get("available"):
        perf.append("Connection status: " + ("connected — active interface(s): " + ", ".join(i.get("name") or "interface" for i in active_ifaces) if net_tel.get("connected") else "no active network link reported."))
        perf.append(f"Current throughput: download {fmt_rate(net_tel.get('download_bps'))}, upload {fmt_rate(net_tel.get('upload_bps'))}.")
        perf.append(f"Session totals since boot: received {fmt_bytes(net_tel.get('total_recv_bytes'))}, sent {fmt_bytes(net_tel.get('total_sent_bytes'))}.")
    for adapter in adapters:
        speed = num(adapter.get("speed_bps"))
        perf.append(f"{adapter.get('name')}: {adapter.get('connection_status') or ('up' if adapter.get('is_up') else 'down')}" + (f", link speed {speed / 1_000_000:.0f} Mbps" if speed else ", link speed not reported") + (f", IPv4 {adapter.get('ipv4')}" if adapter.get("ipv4") else "") + ".")
    limits.append("NEXUS reads interface byte counters only. It does not inspect packet contents.")
    limits.append("Link-error, CRC-error, and retransmission counters are not collected, so adapter degradation cannot be scored.")
    if not net_tel.get("connected"):
        recs.append("Check Wi-Fi or Ethernet if you expect to be online. No adapter fault can be inferred from a disconnected link.")
    else:
        recs.append("For large local transfers or stable latency, a wired Ethernet connection is preferable when available.")
    specs: list[dict[str, Any]] = []
    for adapter in adapters[:4]:
        speed = num(adapter.get("speed_bps"))
        specs.extend([
            _spec(f"{adapter.get('name')} type", adapter.get("adapter_type") or adapter.get("description")),
            _spec(f"{adapter.get('name')} status", adapter.get("connection_status") or ("up" if adapter.get("is_up") else None)),
            _spec(f"{adapter.get('name')} link speed", f"{speed / 1_000_000:.0f} Mbps" if speed else None),
            _spec(f"{adapter.get('name')} IPv4 / MAC", ", ".join(x for x in (adapter.get("ipv4"), adapter.get("mac")) if x) or None),
        ])
    summary = ("Connected via active network interface." if net_tel.get("connected") else "Adapters detected; no active link.") + f" Condition: {hc.get('status', 'UNKNOWN')} (connectivity check, not signal quality)."
    return _base("network", "Network Adapter", summary, specs, perf, limits, recs, hc, life)


def build_components_part2(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any], longevity: dict[str, Any], bottlenecks: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        "gpu": _gpu_component(inventory, telemetry, health, longevity, bottlenecks),
        "storage": _storage_component(inventory, telemetry, health, longevity),
        "battery": _battery_component(inventory, telemetry, health, longevity),
        "motherboard": _motherboard_component(inventory, health, longevity),
        "cooling": _cooling_component(inventory, telemetry, health, longevity),
        "network": _network_component(inventory, telemetry, health, longevity),
    }
