"""My Laptop Future Report: structured local report built from real findings."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .helpers import fmt_bytes, num

COMPONENT_ORDER = ["cpu", "ram", "gpu", "storage", "motherboard", "battery", "cooling", "network"]
READINESS_FOR_REPORT = ["productivity", "programming", "multitasking", "storage"]


def _dedupe(items: list[str]) -> list[str]:
    out: list[str] = []
    for item in items:
        text = (item or "").strip()
        if text and text not in out:
            out.append(text)
    return out


def _upgrade_advice(inventory: dict[str, Any], analysis: dict[str, Any]) -> tuple[list[str], str]:
    health = (analysis.get("health") or {}).get("components") or {}
    readiness = (analysis.get("readiness") or {}).get("workloads") or []
    insights = ((analysis.get("insights") or {}).get("items")) or []
    specs = (
        {c["key"]: c for c in ((analysis.get("components") or {}).values())}
        if isinstance(analysis.get("components"), dict) else {}
    )
    facts = (analysis.get("readiness") or {}).get("facts") or {}
    items: list[str] = []
    parts: list[str] = []
    storage_health = health.get("storage") or {}
    battery_health = health.get("battery") or {}
    ram_health = health.get("ram") or {}
    storage_insight = next((i for i in insights if str(i.get("key", "")).startswith("storage_low_")), None)
    if storage_insight:
        items.append("Free space on the nearly full drive, or upgrade to a larger SSD. " + (storage_insight.get("recommendation") or ""))
        parts.append("FREE SPACE OR UPGRADE STORAGE")
    elif storage_health.get("status") in ("CAUTION", "CRITICAL"):
        items.append("Storage health needs attention. Back up important files and plan a drive replacement.")
        parts.append("PLAN STORAGE REPLACEMENT")
    battery_pct = num(inventory.get("battery", {}).get("health_percent"))
    if inventory.get("battery", {}).get("available") and battery_pct is not None:
        if battery_pct < 50:
            items.append(f"Replace the battery when practical: estimated health is {battery_pct:.1f}% of design capacity. Keep the laptop plugged in for long tasks until then.")
            parts.append("REPLACE BATTERY")
        elif battery_pct < 80:
            items.append(f"Plan for battery replacement as runtime declines (estimated health {battery_pct:.1f}%).")
            parts.append("CONSIDER BATTERY REPLACEMENT")
    if ram_health.get("status") in ("FAIR", "CAUTION", "CRITICAL"):
        items.append("Memory pressure was observed. Close background applications or evaluate a RAM upgrade. " + (ram_health.get("summary") or ""))
        parts.append("CONSIDER RAM UPGRADE")
    module_count = (inventory.get("memory") or {}).get("module_count") or 0
    slots = (inventory.get("memory") or {}).get("slots_total")
    if module_count == 1 and slots and slots >= 2:
        items.append("Add a matching memory module to enable dual-channel memory bandwidth (one module is currently installed).")
    gaming = next((w for w in readiness if w.get("id") == "gaming"), None)
    rendering = next((w for w in readiness if w.get("id") == "rendering_3d"), None)
    gpu_weak = any(w and w.get("rating") == "LIMITED" for w in (gaming, rendering))
    if gpu_weak and inventory.get("gpu", {}).get("available"):
        items.append("Gaming or 3D rendering is rated LIMITED by the hardware rules. A faster GPU would help those workloads, but laptop GPUs are usually not upgradeable; verify before considering a new computer.")
        parts.append("GPU UPGRADE ONLY IF UPGRADEABLE")
    facts = facts or {}
    free = num(facts.get("storage_free_gb"))
    if free is not None and free < 10 and not storage_insight:
        items.append("System drive free space is below 10 GB. Free space before installing large updates or applications.")
    if not items:
        items.append("No hardware upgrade is required for the detected workloads. Keep the system updated, clean vents regularly, and maintain backups.")
        parts.append("NO UPGRADE REQUIRED NOW")
    items.append("Before buying memory or storage, confirm slot type, soldered components, and maximum supported capacity in the official service manual. NEXUS does not guarantee performance gains.")
    return _dedupe(items), " + ".join(parts[:3])


def _conclusion(inventory: dict[str, Any], analysis: dict[str, Any], readiness_by_id: dict[str, dict[str, Any]], upgrade_label: str) -> str:
    health = analysis.get("health") or {}
    overall = health.get("overall") or {}
    components = health.get("components") or {}
    bottlenecks = analysis.get("bottlenecks") or {}
    system = inventory.get("system") or {}
    cpu = inventory.get("cpu") or {}
    memory = inventory.get("memory") or {}
    gpu_inv = inventory.get("gpu") or {}
    primary_gpu = (gpu_inv.get("adapters") or [{}])[gpu_inv.get("primary_index") or 0] if gpu_inv.get("adapters") else {}
    battery = inventory.get("battery") or {}
    facts = (analysis.get("readiness") or {}).get("facts") or {}

    sentences: list[str] = []
    device = " ".join(x for x in (system.get("manufacturer"), system.get("model")) if x) or system.get("hostname") or "This computer"
    sentences.append(f"{device} is a {str(system.get('device_type') or 'computer').lower()} with {cpu.get('model') or 'an unidentified processor'}, {fmt_bytes(memory.get('total_bytes'))} of {memory.get('generation') or 'memory'}, and {primary_gpu.get('name') or 'no detected graphics adapter'}.")
    if overall.get("score") is not None:
        sentences.append(f"Overall hardware condition is rated {overall.get('status')} with a condition index of {overall.get('score')}/100, based on usable indicators from {overall.get('measured_components')} of {overall.get('total_components')} components.")
    else:
        sentences.append("Overall hardware condition cannot be scored because no component exposed enough usable health indicators.")
    strong = [name for key, name in (("storage", "storage"), ("gpu", "graphics"), ("ram", "memory"), ("cooling", "cooling")) if (components.get(key) or {}).get("status") in ("EXCELLENT", "GOOD")]
    if strong:
        sentences.append("Measured indicators are favorable for " + ", ".join(strong[:3]) + ".")
    battery_pct = num(battery.get("health_percent"))
    if battery.get("available") and battery_pct is not None and battery_pct < 50:
        sentences.append(f"The most serious measured issue is the battery: estimated health is {battery_pct:.1f}% of design capacity, which is below 50%.")
    elif battery.get("available") and battery_pct is not None and battery_pct < 80:
        sentences.append(f"Battery capacity has declined to {battery_pct:.1f}% of design capacity.")
    storage_low = next((i for i in ((analysis.get("insights") or {}).get("items") or []) if str(i.get("key", "")).startswith("storage_low_")), None)
    if storage_low:
        sentences.append(storage_low.get("message") or storage_low.get("title"))
    detected_bn = [f["title"].lower() for f in (bottlenecks.get("findings") or []) if f.get("status") == "detected"]
    if detected_bn:
        sentences.append("The bottleneck engine confirmed: " + "; ".join(detected_bn) + ".")
    else:
        sentences.append("No bottleneck was confirmed by the current observation window.")
    prod = readiness_by_id.get("productivity", {})
    prog = readiness_by_id.get("programming", {})
    multi = readiness_by_id.get("multitasking", {})
    if prod:
        readiness_info = analysis.get("readiness") or {}
        profile_name = (readiness_info.get("profile_info") or {}).get("name") or str(readiness_info.get("profile") or "balanced").title()
        sentences.append(
            f"Under the {profile_name} workload profile, daily productivity is {prod.get('rating', 'UNKNOWN')}, programming is {prog.get('rating', 'UNKNOWN')}, and multitasking is {multi.get('rating', 'UNKNOWN')}."
        )
    sentences.append(f"Recommended next step: {upgrade_label.lower()}.")
    sentences.append("Some sensors and SMART counters are unavailable on this system, so components without usable indicators remain UNKNOWN. These findings are local, rule-based estimates, not failure predictions or benchmark results.")
    return " ".join(sentences)


def build_report(inventory: dict[str, Any], telemetry: dict[str, Any] | None, analysis: dict[str, Any], settings: dict[str, Any]) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    health = analysis.get("health") or {}
    components = analysis.get("components") or {}
    readiness = analysis.get("readiness") or {}
    readiness_by_id = {w["id"]: w for w in readiness.get("workloads") or []}
    health_by_id = health.get("components") or {}
    upgrade_items, upgrade_label = _upgrade_advice(inventory, analysis)
    inventory_sections = []
    for key in COMPONENT_ORDER:
        comp = components.get(key) or {}
        specs = [{"label": spec["label"], "value": spec["value"]} for spec in (comp.get("specs") or []) if spec.get("available")]
        inventory_sections.append({"component": key, "title": comp.get("name") or key, "specs": specs})
    health_rows = []
    measured_all: list[str] = []
    estimated_all: list[str] = []
    unavailable_all: list[str] = []
    for key in COMPONENT_ORDER:
        comp = health_by_id.get(key)
        if not comp:
            continue
        health_rows.append({
            "key": key, "name": comp.get("name"), "status": comp.get("status"), "score": comp.get("score"),
            "confidence": comp.get("confidence"), "summary": comp.get("summary"), "method": comp.get("method"),
            "evidence": comp.get("evidence") or [],
        })
        measured_all.extend(comp.get("measured") or [])
        estimated_all.extend(comp.get("estimated") or [])
        unavailable_all.extend(comp.get("unavailable") or [])
    readiness_rows = []
    for wid, w in readiness_by_id.items():
        readiness_rows.append({
            "id": wid, "name": w.get("name"), "rating": w.get("rating"), "score": w.get("score"),
            "summary": w.get("summary"), "supporting": w.get("supporting") or [], "limitations": w.get("limitations") or [],
            "improvements": w.get("improvements") or [], "criteria": w.get("criteria") or [],
        })
    health_cards = {
        "overall_hardware_condition": {"status": (health.get("overall") or {}).get("status", "UNKNOWN"), "score": (health.get("overall") or {}).get("score")},
        "productivity_readiness": {"status": readiness_by_id.get("productivity", {}).get("rating", "INSUFFICIENT DATA")},
        "programming_readiness": {"status": readiness_by_id.get("programming", {}).get("rating", "INSUFFICIENT DATA")},
        "multitasking_readiness": {"status": readiness_by_id.get("multitasking", {}).get("rating", "INSUFFICIENT DATA")},
        "storage_condition": {"status": (health_by_id.get("storage") or {}).get("status", "UNKNOWN")},
        "battery_condition": {"status": (health_by_id.get("battery") or {}).get("status", "UNKNOWN")},
        "upgrade_recommendation": {"status": upgrade_label},
    }
    system = inventory.get("system") or {}
    cpu = inventory.get("cpu") or {}
    memory = inventory.get("memory") or {}
    gpu_inv = inventory.get("gpu") or {}
    adapters = gpu_inv.get("adapters") or []
    primary_gpu = adapters[gpu_inv.get("primary_index") or 0] if adapters else {}
    drives = (inventory.get("storage") or {}).get("drives") or []
    insights_payload = analysis.get("insights") or {}
    recommendations = [
        {"priority": i.get("severity"), "title": i.get("title"), "category": i.get("category"), "detail": i.get("message"),
         "evidence": i.get("evidence") or [], "recommendation": i.get("recommendation")}
        for i in (insights_payload.get("items") or []) if i.get("severity") != "info"
    ]
    tel = telemetry or {}
    device = {
        "hostname": system.get("hostname"), "manufacturer": system.get("manufacturer"), "model": system.get("model"),
        "device_type": system.get("device_type"), "os": " ".join(x for x in (system.get("os_name"), system.get("os_build")) if x) or None,
        "architecture": system.get("os_architecture"), "cpu": cpu.get("model"),
        "memory": f"{fmt_bytes(memory.get('total_bytes'))} {memory.get('generation') or ''}".strip() if memory.get("available") else None,
        "gpu": primary_gpu.get("name"),
        "storage": "; ".join(f"{d.get('letter') or 'Disk'} {d.get('model') or ''} ({d.get('media_type') or 'Unknown'}, {fmt_bytes(d.get('capacity_bytes'))})".strip() for d in drives) or None,
        "bios": f"{inventory.get('motherboard', {}).get('bios_vendor') or ''} {inventory.get('motherboard', {}).get('bios_version') or ''}".strip() or None,
    }
    report = {
        "title": "MY LAPTOP FUTURE REPORT",
        "subtitle": "Comprehensive local hardware assessment",
        "generated_at": now.isoformat(),
        "generated_at_display": now.strftime("%d %B %Y, %H:%M UTC"),
        "prepared_for": (settings.get("report_owner") or "").strip() or "This computer",
        "device": device,
        "overall_condition": health.get("overall") or {"status": "UNKNOWN", "score": None, "summary": "No health data."},
        "summary_cards": health_cards,
        "conclusion": _conclusion(inventory, analysis, readiness_by_id, upgrade_label),
        "upgrade_label": upgrade_label,
        "inventory": inventory_sections,
        "health": {"overall": health.get("overall") or {}, "components": health_rows},
        "performance": {
            "observed_at": tel.get("iso") if tel else None,
            "cpu_usage_percent": num((tel.get("cpu") or {}).get("usage_percent")),
            "memory_percent": num((tel.get("memory") or {}).get("percent")),
            "gpu_utilization_percent": num((tel.get("gpu") or {}).get("utilization_percent")),
            "cpu_temperature_c": num((tel.get("temperatures") or {}).get("cpu_c")),
            "gpu_temperature_c": num((tel.get("temperatures") or {}).get("gpu_c")),
            "disks": [{"letter": d.get("letter"), "percent": d.get("percent"), "free_bytes": d.get("free_bytes")} for d in (tel.get("disks") or [])],
            "battery_percent": num((tel.get("battery") or {}).get("percent")),
            "top_cpu_processes": [p.get("name") for p in ((tel.get("top_processes") or {}).get("by_cpu") or [])[:3]],
            "history_samples": analysis.get("history_samples", 0),
            "note": "Live snapshot at report generation. Utilization values are instantaneous load readings, not damage indicators.",
        },
        "bottlenecks": analysis.get("bottlenecks") or {},
        "longevity": analysis.get("longevity") or {},
        "readiness": readiness,
        "recommendations": recommendations,
        "upgrade_recommendations": upgrade_items,
        "data_quality": {
            "measured": _dedupe(measured_all)[:14],
            "estimated": _dedupe(estimated_all)[:10],
            "unavailable": _dedupe(unavailable_all + list(inventory.get("limitations") or []))[:16],
            "overall_confidence": (health.get("overall") or {}).get("confidence", "Low"),
            "disclaimer": "NEXUS is a local, rule-based analysis tool. It does not use cloud AI, does not predict exact failure dates, and does not guarantee performance or hardware lifetime. Missing sensors are shown as unavailable rather than estimated.",
        },
        "engine": "NEXUS local rule-based analysis engine. No paid API or cloud AI is used. All data stays on this computer.",
    }
    return report
