"""Hardware Longevity Estimation: useful performance lifespan, not failure dates."""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any

from .helpers import fmt_bytes, num

CURRENT_YEAR = datetime.now(timezone.utc).year
INTEL_YEARS = {
    1: 2010, 2: 2011, 3: 2012, 4: 2013, 5: 2014, 6: 2015, 7: 2016,
    8: 2017, 9: 2018, 10: 2020, 11: 2021, 12: 2022, 13: 2023, 14: 2024, 15: 2025,
}
RYZEN_YEARS = {1: 2017, 2: 2018, 3: 2019, 4: 2020, 5: 2021, 6: 2022, 7: 2023, 8: 2024, 9: 2025}
DISPLAY_NAMES = {
    "cpu": "Processor useful performance estimate", "ram": "Memory useful performance estimate",
    "gpu": "Graphics useful performance estimate", "storage": "Storage useful life estimate",
    "battery": "Battery useful runtime estimate", "cooling": "Cooling useful life estimate",
    "motherboard": "Motherboard useful life estimate", "network": "Network adapter useful life estimate",
}
DISCLAIMER = "This is a useful-performance estimate, not a prediction of a physical failure date. Hardware can fail at any time, and future workload requirements are unknown."


def _label(lo: float, hi: float) -> str:
    def clean(v: float) -> str:
        return str(int(v)) if float(v).is_integer() else f"{v:.1f}"
    return f"{clean(lo)}–{clean(hi)} years"


def _estimated(key: str, lo: float, hi: float, confidence: str, evidence: list[str], assumptions: list[str],
               limitations: list[str], explanation: str) -> dict[str, Any]:
    return {
        "key": key, "title": DISPLAY_NAMES[key], "status": "ESTIMATED",
        "range_years": [lo, hi], "range_label": _label(lo, hi), "confidence": confidence,
        "evidence": evidence, "assumptions": assumptions, "limitations": limitations + [DISCLAIMER],
        "explanation": explanation,
    }


def _insufficient(key: str, reason: str, evidence: list[str] | None = None) -> dict[str, Any]:
    return {
        "key": key, "title": DISPLAY_NAMES[key], "status": "INSUFFICIENT_DATA",
        "range_years": None, "range_label": "INSUFFICIENT DATA", "confidence": "Not estimated",
        "evidence": (evidence or []) + [reason], "assumptions": [],
        "limitations": ["No numeric estimate is shown because the required indicators are missing or not reliable enough."],
        "explanation": reason,
    }


def _infer_cpu_year(model: str) -> tuple[int | None, str | None]:
    match = re.search(r"core\(tm\)\s+i[3579][- ](\d{4,5})", model, re.I) or re.search(r"i[3579][- ](\d{4,5})", model, re.I)
    if match:
        digits = match.group(1)
        generation = int(digits[:2]) if len(digits) == 5 else int(digits[0])
        year = INTEL_YEARS.get(generation)
        return year, f"Intel {generation}th generation" if generation not in (1, 2, 3) else f"Intel {generation} generation"
    match = re.search(r"ryzen\s+\d\s+(\d)\d{3}", model, re.I)
    if match:
        series = int(match.group(1))
        return RYZEN_YEARS.get(series), f"AMD Ryzen {series}000 series"
    if re.search(r"core\(tm\)\s+ultra", model, re.I):
        match = re.search(r"ultra\s+([579])\s+(\d{3})", model, re.I)
        if match:
            series = int(match.group(1))
            year = {5: 2024, 7: 2023, 9: 2024}.get(series)
            return year, f"Intel Core Ultra {series}"
    return None, None


def _cpu_longevity(inventory: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    cpu = inventory.get("cpu") or {}
    model = cpu.get("model")
    if not model or not cpu.get("available"):
        return _insufficient("cpu", "Processor model information is missing.")
    threads = cpu.get("cores_logical")
    cores = cpu.get("cores_physical")
    base = num(cpu.get("base_frequency_mhz"))
    if not threads:
        return _insufficient("cpu", "Logical core count is missing, so a capability tier cannot be determined.")
    year, platform = _infer_cpu_year(model)
    if threads >= 12 or (cores or 0) >= 8:
        lo, hi, tier = 4, 6, "high-throughput"
        if base and base >= 3000:
            hi = 7
    elif threads >= 8:
        lo, hi, tier = 3, 5, "mainstream"
    elif threads >= 4:
        lo, hi, tier = 2, 4, "entry"
    else:
        lo, hi, tier = 1, 2, "basic"
    evidence = [
        f"Detected {cores or 'unknown'} physical cores, {threads} logical threads, and a rated clock of {base:.0f} MHz." if base else f"Detected {cores or 'unknown'} physical cores and {threads} logical threads; rated clock is unavailable.",
    ]
    age = None
    if year:
        age = max(0, CURRENT_YEAR - year)
        evidence.append(f"Platform generation inferred from the model name: {platform}, approximately {year} ({age} year(s) ago). Generation inference is approximate.")
        if age >= 7:
            lo, hi = max(1, lo - 2), max(1, hi - 2)
        elif age >= 4:
            lo, hi = max(1, lo - 1), max(1, hi - 1)
    else:
        evidence.append("Platform generation could not be inferred from the model name; age was not used in the estimate.")
    cpu_health = health.get("cpu") or {}
    if cpu_health.get("status") in ("CAUTION", "CRITICAL"):
        hi = max(lo, hi - 1)
        evidence.append(f"Processor thermal health is {cpu_health['status']}, so the upper bound was reduced by one year.")
    else:
        evidence.append(f"Processor health status is {cpu_health.get('status', 'UNKNOWN')}; utilization alone was not used to reduce useful life.")
    explanation = (
        f"The processor's {cores or 'unknown'} cores / {threads} threads place it in NEXUS's {tier} tier for general use. "
        f"With the stated workload assumptions, its useful performance range is estimated at {_label(lo, hi)} from now. "
        "This reflects suitability for typical workloads only; it does not predict when the hardware will fail."
    )
    return _estimated(
        "cpu", lo, hi, "Moderate" if base else "Low", evidence,
        ["General productivity, web browsing, and software development under typical workloads.",
         "Current operating system and mainstream application requirements remain similar in scope."],
        ["No benchmark database is used; single-core performance and sustained boost behavior are not directly measured.",
         "Future application requirements, thermal design, and workload changes may shorten or extend this estimate.",
         "If platform generation was inferred from the model name, the release year is approximate."],
        explanation,
    )


def _ram_longevity(inventory: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    memory = inventory.get("memory") or {}
    total = num(memory.get("total_bytes"))
    if not total:
        return _insufficient("ram", "Total memory capacity is unavailable.")
    gb = total / (1024 ** 3)
    if gb >= 64:
        lo, hi = 6, 8
    elif gb >= 32:
        lo, hi = 5, 7
    elif gb >= 24:
        lo, hi = 4, 6
    elif gb >= 16:
        lo, hi = 3, 5
    elif gb >= 12:
        lo, hi = 2, 4
    elif gb >= 8:
        lo, hi = 1, 3
    elif gb >= 4:
        lo, hi = 1, 2
    else:
        lo, hi = 0, 1
    generation = memory.get("generation") or "Unavailable"
    modules = memory.get("module_count") or len(memory.get("modules") or [])
    slots_total = memory.get("slots_total")
    frequency = memory.get("frequency_mts")
    evidence = [f"Detected {fmt_bytes(total)} of {generation} memory" + (f" at {frequency} MT/s" if frequency else "") + "."]
    if modules:
        evidence.append(f"Module layout: {modules} module(s) detected" + (f" in {slots_total} slot(s)" if slots_total else "") + (", dual-channel configuration." if modules >= 2 else ", single-module configuration."))
    else:
        evidence.append("Memory module layout is unavailable; only total capacity is known.")
    if "DDR3" in generation or "LPDDR3" in generation:
        lo, hi = min(lo, 1), min(hi, 2)
        evidence.append("The memory generation (DDR3/LPDDR3) limits suitability for future memory-heavy workloads.")
    elif "DDR2" in generation or "DDR" == generation.strip():
        lo, hi = 0, 1
        evidence.append("The older memory generation strongly limits future suitability.")
    else:
        evidence.append(f"Memory generation is {generation}; no generation-based reduction was applied.")
    ram_health = health.get("ram") or {}
    if ram_health.get("status") in ("FAIR", "CAUTION", "CRITICAL"):
        old_lo, old_hi = lo, hi
        lo = max(1, lo - 1)
        hi = max(lo, hi - 1)
        evidence.append(f"Memory health/condition is {ram_health['status']} because of observed memory pressure; the range was reduced from {_label(old_lo, old_hi)} to {_label(lo, hi)}.")
    else:
        evidence.append(f"Memory condition is {ram_health.get('status', 'UNKNOWN')}; no sustained pressure was observed in the current window.")
    explanation = (
        f"With {fmt_bytes(total)} of {generation} memory" + (f" in a {modules}-module configuration" if modules else "") +
        f", NEXUS estimates {_label(lo, hi)} of useful performance for everyday multitasking and software development. "
        + ("Observed memory pressure reduces the estimate, and a RAM upgrade would extend it more than any other change." if ram_health.get("status") in ("FAIR", "CAUTION", "CRITICAL") else "Heavier workloads such as virtual machines or large media projects may need more capacity sooner.")
    )
    return _estimated(
        "ram", lo, hi, "Moderate" if modules else "Low", evidence,
        ["Everyday multitasking, web browsing, and software development with the current operating system.",
         "Capacity is the limiting property; memory bandwidth and latency are not benchmarked."],
        ["No benchmark database is used. Performance also depends on CPU, storage, and the number and type of open applications.",
         "Memory pressure varies with usage; observed pressure reflects only the NEXUS observation window."],
        explanation,
    )


def _gpu_longevity(inventory: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    gpu = inventory.get("gpu") or {}
    adapters = gpu.get("adapters") or []
    if not adapters:
        return _insufficient("gpu", "No graphics adapter was detected.")
    primary = adapters[gpu.get("primary_index") or 0]
    name = primary.get("name") or "Graphics adapter"
    integrated = bool(primary.get("integrated"))
    vram = num(primary.get("dedicated_memory_bytes"))
    vram_gb = vram / (1024 ** 3) if vram else None
    evidence = [f"Primary adapter: {name} ({'integrated' if integrated else 'discrete'})."]
    if vram_gb is not None:
        evidence.append(f"Dedicated video memory: {vram_gb:.1f} GB (source: {primary.get('vram_source') or 'Windows'}).")
    elif integrated:
        shared = num(primary.get("shared_memory_bytes"))
        evidence.append("Integrated graphics uses shared system memory" + (f" (system RAM {fmt_bytes(shared)})." if shared else ".") + " Dedicated VRAM is not applicable.")
    if integrated:
        lo, hi, confidence, tier = 2, 4, "Low", "integrated-graphics"
    else:
        lowered = name.lower()
        modern = bool(re.search(r"rtx\s*(20|30|40|50)|rx\s*(5|6|7|9)\d{3}|arc\s*(a|b)\d{3}|gtx\s*16", lowered))
        older = bool(re.search(r"gtx\s*(9|10)|rx\s*(4|5)\d{0,2}\b|r9\s|mx\s*\d|quadro|geforce\s*8|geforce\s*7", lowered))
        if modern and vram_gb is not None:
            tier, confidence = "modern-discrete", "Moderate"
            if vram_gb >= 8:
                lo, hi = 4, 6
            elif vram_gb >= 6:
                lo, hi = 3, 5
            elif vram_gb >= 4:
                lo, hi = 2, 4
            else:
                lo, hi = 1, 3
            evidence.append(f"The model name matches a modern discrete GPU family, and dedicated VRAM is {vram_gb:.1f} GB.")
        elif older:
            tier, confidence = "older-discrete", "Low"
            lo, hi = (2, 3) if (vram_gb or 0) >= 6 else (1, 3)
            evidence.append("The model name matches an older discrete GPU family; the estimate is conservative and has low confidence.")
        elif vram_gb is not None:
            tier, confidence = "discrete-generic", "Low"
            lo, hi = (3, 5) if vram_gb >= 6 else (2, 4)
            evidence.append("The GPU family was not classified reliably from the model name; dedicated VRAM was used for a conservative range.")
        else:
            return _insufficient("gpu", "Dedicated VRAM could not be determined for this discrete GPU.", evidence)
    gpu_health = health.get("gpu") or {}
    if gpu_health.get("status") in ("CAUTION", "CRITICAL"):
        old = _label(lo, hi)
        lo = max(1, lo - 1)
        hi = max(lo, hi - 1)
        evidence.append(f"GPU thermal health is {gpu_health['status']}; the range was reduced from {old} to {_label(lo, hi)}.")
    else:
        evidence.append(f"GPU health status is {gpu_health.get('status', 'UNKNOWN')}; GPU utilization is not treated as wear.")
    if integrated:
        explanation = (
            f"The {name} integrated graphics is suitable for general display output, office work, photo editing, and light creative tasks. "
            f"NEXUS estimates {_label(lo, hi)} of useful performance for those workloads. Dedicated VRAM is not available, so modern games and heavy 3D work are outside the assumption."
        )
    else:
        explanation = (
            f"The {name} is a {tier.replace('-', ' ')} adapter" + (f" with {vram_gb:.1f} GB of dedicated VRAM" if vram_gb is not None else "") +
            f". NEXUS estimates {_label(lo, hi)} of useful performance for 1080p gaming at moderate settings and general creative work. "
            "This is a capability heuristic, not a benchmark-based ranking."
        )
    return _estimated(
        "gpu", lo, hi, confidence, evidence,
        ["1080p gaming at moderate settings and general creative workloads (photo editing, light video work).",
         "Integrated graphics assumption: general display, office, and light creative use only." if integrated else "No 4K gaming, maximum ray tracing, or heavy 3D rendering is assumed."],
        ["No benchmark database is used. Actual performance depends on the specific game or application, driver support, power limits, and cooling.",
         "Future titles and software may raise VRAM and feature requirements sooner than the estimate."],
        explanation,
    )


def _storage_longevity(inventory: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    drives = (inventory.get("storage") or {}).get("drives") or []
    if not drives:
        return _insufficient("storage", "No storage device was detected.")
    evidence_all: list[str] = []
    reasons: list[str] = []
    for drive in drives:
        label = f"{drive.get('letter') or 'Disk'} {drive.get('model') or ''}".strip()
        smart = drive.get("smart") or {}
        wear = num(smart.get("wear_percent"))
        poh = num(smart.get("power_on_hours"))
        media = drive.get("media_type") or "Unknown"
        if wear is not None and wear > 0 and poh is not None and poh >= 100:
            rate = wear / max(poh / 8760.0, 0.25)
            if wear >= 80:
                lo, hi, years_to_80 = 0, 1, 0.0
            else:
                years_to_80 = max(0.0, (80.0 - wear) / max(rate, 0.05))
                lo = max(1, int(math.floor(years_to_80 * 0.6)))
                hi = min(15, int(math.ceil(years_to_80 * 1.2)))
                if hi <= lo:
                    hi = lo + 1
            evidence = [
                f"{label}: SMART wear is {wear:.0f}% used after {int(poh):,} power-on hours; annualized wear rate is about {rate:.2f}% per year.",
                f"Media type: {media}; Windows Storage health: {drive.get('health_status') or 'Unknown'}.",
            ]
            explanation = (
                f"Assuming the observed average wear rate ({rate:.2f}% per year) continues linearly, {label} would reach 80% endurance used in roughly {years_to_80:.0f} years. "
                f"NEXUS therefore estimates a useful endurance range of {_label(lo, hi)}. This is a wear-trend estimate, not a failure date."
            )
            return _estimated(
                "storage", lo, hi, "Low", evidence,
                ["The observed average wear rate continues and 80% endurance used is the practical replacement threshold.",
                 "Write workload and drive health remain broadly stable."],
                ["SMART wear values are rounded by firmware, and the trend is extrapolated from a single snapshot of total power-on hours.",
                 "Sudden failures, firmware defects, and thermal stress are not predicted by this trend."],
                explanation,
            )
        health_text = drive.get("health_status") or "Unknown"
        if wear == 0:
            reasons.append(f"{label}: wear is reported as 0%, so an annual wear rate cannot be derived from a rounded zero; no endurance trend can be calculated yet.")
            evidence_all.append(f"{label}: media {media}, Windows health {health_text}, SMART wear 0%" + (f" after {int(poh):,} power-on hours." if poh is not None else "."))
        elif media == "HDD":
            reasons.append(f"{label}: mechanical drives do not expose an endurance wear percentage; no reliable lifetime trend is available from Windows.")
            evidence_all.append(f"{label}: HDD, Windows health {health_text}; SMART wear trend unavailable.")
        elif wear is None:
            reasons.append(f"{label}: SMART wear counters are not exposed by Windows, so a wear trend cannot be calculated.")
            evidence_all.append(f"{label}: media {media}, Windows health {health_text}; detailed reliability counters unavailable.")
        else:
            reasons.append(f"{label}: wear data exists, but power-on hours are unavailable, so a wear rate cannot be calculated.")
            evidence_all.append(f"{label}: SMART wear {wear:.0f}%, power-on hours unavailable.")
    result = _insufficient("storage", " ".join(reasons), evidence_all)
    result["assumptions"] = ["A storage endurance estimate needs a nonzero wear value and power-on hours from the drive reliability counters."]
    return result


def _battery_longevity(inventory: dict[str, Any], health: dict[str, Any]) -> dict[str, Any]:
    battery = inventory.get("battery") or {}
    health_pct = num(battery.get("health_percent"))
    if not battery.get("available") or health_pct is None:
        return _insufficient("battery", "Battery design or full-charge capacity is unavailable, so battery longevity cannot be estimated.")
    cycles = battery.get("cycle_count")
    if health_pct >= 80:
        lo, hi = (1, 3) if (cycles is not None and cycles >= 300) else (2, 4)
        confidence = "Moderate" if cycles is not None else "Low"
    elif health_pct >= 65:
        lo, hi = 1, 3
        confidence = "Low"
    elif health_pct >= 50:
        lo, hi = 1, 2
        confidence = "Low"
    else:
        lo, hi = 0, 1
        confidence = "Low"
    full_wh = num(battery.get("full_charge_capacity_mwh"))
    design_wh = num(battery.get("design_capacity_mwh"))
    capacity_note = f" ({full_wh / 1000:.1f} Wh full charge versus {design_wh / 1000:.1f} Wh design)" if full_wh and design_wh else ""
    evidence = [f"Estimated battery health is {health_pct:.1f}% of design capacity{capacity_note}."]
    if cycles is not None:
        evidence.append(f"Cycle count reported by firmware: {cycles}.")
    else:
        evidence.append("Cycle count is not exposed by the firmware; time-based range relies on a typical usage assumption.")
    battery_health = health.get("battery") or {}
    evidence.append(f"Battery condition status is {battery_health.get('status', 'UNKNOWN')}.")
    if health_pct < 50:
        explanation = (
            f"Battery health is {health_pct:.1f}% of design capacity, which is below the 50% condition threshold. "
            "NEXUS estimates about 0–1 years of useful mobile runtime at this capacity level. Replacement is recommended; this is a capacity trend estimate, not a failure date."
        )
    else:
        explanation = (
            f"Battery health is {health_pct:.1f}% of design capacity. Under typical mobile use, NEXUS estimates about {_label(lo, hi)} of useful runtime before capacity becomes a practical limitation. "
            "This is a capacity estimate, not a failure date."
        )
    return _estimated(
        "battery", lo, hi, confidence, evidence,
        ["Typical mobile use of roughly 0.5–1 charge cycle per day, or continued similar usage to the current pattern.",
         "The 80% capacity level is treated as the practical threshold for comfortable mobile runtime."],
        ["Capacity readings depend on battery firmware calibration and can vary with charge level and temperature.",
         "Actual runtime also depends on workload, screen brightness, and power settings. Cycle count may be unavailable."],
        explanation,
    )


def _temperature_evidence(telemetry: dict[str, Any] | None) -> list[str]:
    tel = telemetry or {}
    temps = tel.get("temperatures") or {}
    items: list[str] = []
    for sensor in temps.get("sensors") or []:
        items.append(f"{sensor.get('label') or 'Sensor'}: {sensor.get('value_c')} °C.")
    for fan in tel.get("fans") or []:
        if fan.get("speed_rpm"):
            items.append(f"{fan.get('name') or 'Fan'}: {fan.get('speed_rpm')} RPM.")
    return items


def estimate_longevity(inventory: dict[str, Any], telemetry: dict[str, Any] | None, health: dict[str, Any]) -> dict[str, Any]:
    components = health.get("components") or {}
    cooling_evidence = _temperature_evidence(telemetry)
    cooling = _insufficient(
        "cooling",
        "Windows exposes no fan-wear or cooling-degradation trend, so a useful-life range cannot be calculated. Current temperatures are used for the live health assessment instead.",
        cooling_evidence,
    )
    cooling["assumptions"] = ["A cooling longevity estimate would need fan-speed history and a thermal-performance trend over time."]
    board_evidence = []
    board = inventory.get("motherboard") or {}
    if board.get("manufacturer") or board.get("model"):
        board_evidence.append(f"Board: {board.get('manufacturer') or 'Unknown'} {board.get('model') or ''}".strip() + ".")
    if board.get("bios_version"):
        board_evidence.append(f"BIOS {board.get('bios_version')} ({board.get('bios_date') or 'date unavailable'}).")
    motherboard = _insufficient(
        "motherboard",
        "Motherboard condition cannot be projected because Windows exposes no degradation or voltage telemetry for it.",
        board_evidence,
    )
    motherboard["assumptions"] = ["A motherboard estimate would need board-level diagnostics that are not available through standard Windows interfaces."]
    adapters = (inventory.get("network") or {}).get("adapters") or []
    network = _insufficient(
        "network",
        "Network adapters do not expose wear or error-rate history to NEXUS, so no useful-life range can be calculated.",
        [f"Detected adapter: {a.get('name')}." for a in adapters[:4]],
    )
    network["assumptions"] = ["A network-adapter estimate would need link-error and retransmission history."]
    items = {
        "cpu": _cpu_longevity(inventory, components),
        "ram": _ram_longevity(inventory, components),
        "gpu": _gpu_longevity(inventory, components),
        "storage": _storage_longevity(inventory, components),
        "battery": _battery_longevity(inventory, components),
        "cooling": cooling,
        "motherboard": motherboard,
        "network": network,
    }
    return {
        "items": items,
        "order": ["cpu", "ram", "gpu", "storage", "battery", "cooling", "motherboard", "network"],
        "disclaimer": DISCLAIMER,
        "concepts": {
            "physical_lifespan": "How long the physical component may continue to function. NEXUS does not predict failure dates.",
            "useful_performance_lifespan": "How long the component may remain suitable for the stated workload assumptions.",
            "reliability": "An assessment based on available health indicators such as SMART wear, battery capacity, or temperature.",
        },
    }
