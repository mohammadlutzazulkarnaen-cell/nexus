"""Hardware Future Readiness: explainable rule-based workload ratings."""
from __future__ import annotations

import math
import os
import re
from typing import Any

from .helpers import num

READY_THRESHOLD = 0.90
GOOD_THRESHOLD = 0.65
MODERATE_THRESHOLD = 0.40

# Weights sum to 1.0 per workload. Values are minimum / recommended.
BASE_REQUIREMENTS: dict[str, dict[str, Any]] = {
    "productivity": {
        "name": "Daily Productivity", "description": "Browsing, documents, spreadsheets, video calls, and everyday office work.",
        "cpu_threads": {"min": 2, "rec": 4, "weight": 0.15}, "ram_gb": {"min": 8, "rec": 8, "weight": 0.30},
        "gpu_vram_gb": {"min": 0, "rec": 0, "weight": 0.15}, "storage_free_gb": {"min": 10, "rec": 20, "weight": 0.25},
        "storage_ssd": {"weight": 0.15},
    },
    "programming": {
        "name": "Programming", "description": "Code editing, local builds, containers, and running several developer tools.",
        "cpu_threads": {"min": 4, "rec": 8, "weight": 0.25}, "ram_gb": {"min": 8, "rec": 16, "weight": 0.25},
        "gpu_vram_gb": {"min": 0, "rec": 0, "weight": 0.05}, "storage_free_gb": {"min": 15, "rec": 30, "weight": 0.25},
        "storage_ssd": {"weight": 0.20},
    },
    "multitasking": {
        "name": "Multitasking", "description": "Many browser tabs, communication apps, and documents open at the same time.",
        "cpu_threads": {"min": 4, "rec": 8, "weight": 0.20}, "ram_gb": {"min": 8, "rec": 16, "weight": 0.45},
        "gpu_vram_gb": {"min": 0, "rec": 0, "weight": 0.05}, "storage_free_gb": {"min": 10, "rec": 20, "weight": 0.20},
        "storage_ssd": {"weight": 0.10},
    },
    "graphic_design": {
        "name": "Graphic Design", "description": "Layout, vector illustration, and interface design tools.",
        "cpu_threads": {"min": 4, "rec": 8, "weight": 0.20}, "ram_gb": {"min": 8, "rec": 16, "weight": 0.25},
        "gpu_vram_gb": {"min": 1, "rec": 4, "weight": 0.20}, "storage_free_gb": {"min": 15, "rec": 30, "weight": 0.20},
        "storage_ssd": {"weight": 0.15},
    },
    "photo_editing": {
        "name": "Photo Editing", "description": "High-resolution photo retouching, layers, and batch export.",
        "cpu_threads": {"min": 4, "rec": 8, "weight": 0.20}, "ram_gb": {"min": 8, "rec": 16, "weight": 0.30},
        "gpu_vram_gb": {"min": 2, "rec": 4, "weight": 0.15}, "storage_free_gb": {"min": 20, "rec": 40, "weight": 0.20},
        "storage_ssd": {"weight": 0.15},
    },
    "video_editing": {
        "name": "Video Editing", "description": "1080p and some 4K timeline editing, effects, and exports.",
        "cpu_threads": {"min": 8, "rec": 12, "weight": 0.25}, "ram_gb": {"min": 16, "rec": 32, "weight": 0.25},
        "gpu_vram_gb": {"min": 4, "rec": 6, "weight": 0.20}, "storage_free_gb": {"min": 30, "rec": 60, "weight": 0.15},
        "storage_ssd": {"weight": 0.15},
    },
    "gaming": {
        "name": "Gaming", "description": "Modern 3D games at 1080p with moderate to high settings.",
        "cpu_threads": {"min": 6, "rec": 8, "weight": 0.20}, "ram_gb": {"min": 16, "rec": 16, "weight": 0.20},
        "gpu_vram_gb": {"min": 4, "rec": 6, "weight": 0.30}, "storage_free_gb": {"min": 30, "rec": 60, "weight": 0.15},
        "storage_ssd": {"weight": 0.15},
    },
    "rendering_3d": {
        "name": "3D Rendering", "description": "Modeling, GPU or CPU rendering, and working with 3D scenes.",
        "cpu_threads": {"min": 8, "rec": 12, "weight": 0.25}, "ram_gb": {"min": 16, "rec": 32, "weight": 0.25},
        "gpu_vram_gb": {"min": 4, "rec": 8, "weight": 0.25}, "storage_free_gb": {"min": 30, "rec": 60, "weight": 0.10},
        "storage_ssd": {"weight": 0.15},
    },
}
WORKLOAD_ORDER = ["productivity", "programming", "multitasking", "graphic_design", "photo_editing", "video_editing", "gaming", "rendering_3d"]

PROFILE_FACTORS = {
    "relaxed": {"name": "Relaxed", "factor": 0.8, "description": "Requirements reduced by 20% for users with lighter expectations."},
    "balanced": {"name": "Balanced", "factor": 1.0, "description": "Default requirements for mainstream workloads."},
    "strict": {"name": "Strict", "factor": 1.25, "description": "Requirements raised by 25% for extra headroom and longer useful life."},
}


def requirements_for(workload_id: str, profile: str = "balanced") -> dict[str, Any]:
    base = BASE_REQUIREMENTS[workload_id]
    profile = profile if profile in PROFILE_FACTORS else "balanced"
    factor = PROFILE_FACTORS[profile]["factor"]
    result: dict[str, Any] = {"name": base["name"], "description": base["description"], "profile": profile}
    for key, value in base.items():
        if key in ("name", "description"):
            continue
        if key == "storage_ssd":
            result[key] = {"weight": value["weight"], "recommended": "SSD", "minimum": "Any drive"}
            continue
        entry: dict[str, Any] = {"weight": value["weight"], "base_min": value["min"], "base_rec": value["rec"]}
        if value["min"] == 0 and value["rec"] == 0:
            entry["min"], entry["rec"] = 0, 0
        else:
            rec_raw = value["rec"] * factor
            min_raw = value["min"] * factor
            step = 0.5 if key == "gpu_vram_gb" else 1
            entry["rec"] = max(step, round(rec_raw / step) * step)
            entry["min"] = max(step, round(min_raw / step) * step)
            entry["min"] = min(entry["min"], entry["rec"])
        result[key] = entry
    return result


def _integrated_name(name: str) -> bool:
    lowered = (name or "").lower()
    if "intel arc" in lowered:
        return False
    return bool(re.search(r"intel.*(uhd|iris|hd) graphics|intel\(r\) graphics|radeon\(tm\) graphics\s*$|radeon graphics\s*$|vega \d+ graphics|microsoft basic display", lowered))


def _system_drive(inventory: dict[str, Any], telemetry: dict[str, Any] | None) -> dict[str, Any]:
    system_letter = (os.environ.get("SystemDrive") or "C:").upper()
    live = ((telemetry or {}).get("disks") or [])
    for disk in live:
        if disk.get("available") and isinstance(disk.get("letter"), str) and disk.get("letter").upper() == system_letter:
            return {
                "letter": system_letter, "total_bytes": disk.get("total_bytes"), "free_bytes": disk.get("free_bytes"),
                "filesystem": disk.get("filesystem"), "media_type": disk.get("media_type"),
            }
    inv_drives = (inventory.get("storage") or {}).get("drives") or []
    candidate = None
    for drive in inv_drives:
        if (drive.get("letter") or "").upper() == system_letter and drive.get("mountpoint"):
            candidate = drive
            break
    if candidate is None and inv_drives:
        candidate = next((d for d in inv_drives if d.get("usage")), inv_drives[0])
    if candidate is None:
        return {"letter": None, "total_bytes": None, "free_bytes": None, "filesystem": None, "media_type": None}
    usage = candidate.get("usage") or {}
    return {
        "letter": candidate.get("letter"), "total_bytes": usage.get("total") or candidate.get("capacity_bytes"),
        "free_bytes": usage.get("free"), "filesystem": candidate.get("filesystem"), "media_type": candidate.get("media_type"),
    }


def build_facts(inventory: dict[str, Any], telemetry: dict[str, Any] | None, overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    cpu = inventory.get("cpu") or {}
    memory = inventory.get("memory") or {}
    gpu = inventory.get("gpu") or {}
    adapters = gpu.get("adapters") or []
    primary = adapters[gpu.get("primary_index") or 0] if adapters else {}
    drives = (inventory.get("storage") or {}).get("drives") or []
    sysdrive = _system_drive(inventory, telemetry)
    total_free_bytes = 0
    total_capacity_bytes = 0
    for drive in drives:
        usage = drive.get("usage") or {}
        total_free_bytes += int(usage.get("free") or 0)
        total_capacity_bytes += int(usage.get("total") or drive.get("capacity_bytes") or 0)
    facts: dict[str, Any] = {
        "cpu_name": cpu.get("model"), "cpu_cores": cpu.get("cores_physical"), "cpu_threads": cpu.get("cores_logical"),
        "ram_gb": round(num(memory.get("total_bytes")) / 1024 ** 3, 2) if num(memory.get("total_bytes")) else None,
        "ram_generation": memory.get("generation"),
        "gpu_name": primary.get("name") if primary else None, "gpu_present": bool(primary),
        "gpu_integrated": bool(primary.get("integrated")) if primary else None,
        "gpu_vram_gb": round(num(primary.get("dedicated_memory_bytes")) / 1024 ** 3, 2) if primary and num(primary.get("dedicated_memory_bytes")) else None,
        "gpu_has_discrete": bool(gpu.get("has_discrete")),
        "system_drive_letter": sysdrive.get("letter"), "storage_type": sysdrive.get("media_type") or "Unknown",
        "storage_free_gb": round(sysdrive["free_bytes"] / 1024 ** 3, 2) if sysdrive.get("free_bytes") is not None else None,
        "storage_total_gb": round(sysdrive["total_bytes"] / 1024 ** 3, 2) if sysdrive.get("total_bytes") is not None else None,
        "total_storage_free_gb": round(total_free_bytes / 1024 ** 3, 2) if total_free_bytes else None,
        "total_storage_capacity_gb": round(total_capacity_bytes / 1024 ** 3, 2) if total_capacity_bytes else None,
    }
    if not facts["cpu_threads"]:
        facts["cpu_threads"] = None
    overrides = overrides or {}
    if overrides.get("ram_gb") is not None:
        facts["ram_gb"] = float(overrides["ram_gb"])
    if overrides.get("cpu_threads") is not None:
        facts["cpu_threads"] = int(overrides["cpu_threads"])
    if overrides.get("cpu_cores") is not None:
        facts["cpu_cores"] = int(overrides["cpu_cores"])
    if overrides.get("cpu_name"):
        facts["cpu_name"] = str(overrides["cpu_name"])
    if overrides.get("gpu_name"):
        name = str(overrides["gpu_name"])
        same_gpu = (facts.get("gpu_name") or "").strip().lower() == name.strip().lower()
        facts["gpu_name"] = name
        facts["gpu_present"] = True
        integrated = _integrated_name(name)
        facts["gpu_integrated"] = integrated
        facts["gpu_has_discrete"] = not integrated
        if overrides.get("gpu_vram_gb") is not None:
            facts["gpu_vram_gb"] = float(overrides["gpu_vram_gb"])
        elif integrated or not same_gpu:
            facts["gpu_vram_gb"] = None
    if overrides.get("storage_gb") is not None and facts["storage_total_gb"] is not None and facts["storage_free_gb"] is not None:
        used_gb = max(0.0, facts["storage_total_gb"] - facts["storage_free_gb"])
        new_total = float(overrides["storage_gb"])
        facts["storage_total_gb"] = new_total
        facts["storage_free_gb"] = round(max(0.0, new_total - used_gb), 2)
    if overrides.get("storage_type"):
        facts["storage_type"] = str(overrides["storage_type"])
    return facts


def _num_text(value: float | None, unit: str = "") -> str:
    if value is None:
        return "Unavailable"
    rounded = int(value) if float(value).is_integer() else round(float(value), 1)
    return f"{rounded}{(' ' + unit) if unit else ''}"


def _credit(actual: float | None, minimum: float, recommended: float) -> tuple[float, str]:
    if recommended <= 0 and minimum <= 0:
        return 1.0, "recommended"
    if actual is None:
        return 0.5, "unknown"
    if actual >= recommended:
        return 1.0, "recommended"
    if actual >= minimum:
        return 0.65, "minimum"
    return 0.0, "below"


def _criterion(key: str, label: str, actual_display: str, actual_value: float | str | None, minimum: Any, recommended: Any,
               weight: float, unit: str, credit: float, meets: str, note: str | None = None) -> dict[str, Any]:
    return {
        "key": key, "label": label, "actual": actual_display, "actual_value": actual_value, "unit": unit,
        "minimum": minimum, "recommended": recommended, "weight": weight, "credit": round(credit, 3),
        "meets": meets, "note": note,
    }


def evaluate_workload(workload_id: str, facts: dict[str, Any], profile: str = "balanced") -> dict[str, Any]:
    req = requirements_for(workload_id, profile)
    missing: list[str] = []
    if facts.get("cpu_threads") is None:
        missing.append("processor thread count")
    if facts.get("ram_gb") is None:
        missing.append("total memory capacity")
    if facts.get("storage_free_gb") is None:
        missing.append("system drive free space")
    if missing:
        return {
            "id": workload_id, "name": req["name"], "description": req["description"], "rating": "INSUFFICIENT DATA",
            "score": None, "summary": "Required hardware information is missing: " + ", ".join(missing) + ".",
            "criteria": [], "supporting": [], "limitations": ["Missing data: " + ", ".join(missing) + "."],
            "improvements": [], "requirements_used": req, "profile": profile,
        }

    criteria: list[dict[str, Any]] = []
    # CPU threads
    c_req = req["cpu_threads"]
    c_credit, c_meets = _credit(num(facts.get("cpu_threads")), c_req["min"], c_req["rec"])
    criteria.append(_criterion("cpu_threads", "Processor threads", f"{int(facts['cpu_threads'])} threads", facts["cpu_threads"], c_req["min"], c_req["rec"], c_req["weight"], "threads", c_credit, c_meets))
    # RAM
    r_req = req["ram_gb"]
    r_credit, r_meets = _credit(num(facts.get("ram_gb")), r_req["min"], r_req["rec"])
    criteria.append(_criterion("ram_gb", "Memory capacity", f"{_num_text(facts.get('ram_gb'))} GB", facts["ram_gb"], r_req["min"], r_req["rec"], r_req["weight"], "GB", r_credit, r_meets))
    # GPU
    g_req = req["gpu_vram_gb"]
    gpu_name = facts.get("gpu_name") or "No GPU detected"
    if g_req["rec"] <= 0 and g_req["min"] <= 0:
        g_credit, g_meets, g_actual, g_display, g_note = 1.0, "recommended", None, "Not required", "This workload has no dedicated-GPU requirement."
    elif not facts.get("gpu_present"):
        g_credit, g_meets, g_actual, g_display, g_note = 0.0, "below", None, "No graphics adapter detected", None
    elif facts.get("gpu_integrated"):
        if g_req["min"] <= 2:
            g_credit, g_meets, g_note = 0.65, "minimum", "Integrated graphics shares system memory and has no dedicated VRAM. It can handle light work in this category."
        else:
            g_credit, g_meets, g_note = 0.0, "below", "Integrated graphics shares system memory and does not meet the dedicated-VRAM requirement."
        g_actual, g_display = None, f"Integrated graphics ({gpu_name})"
    else:
        g_actual = num(facts.get("gpu_vram_gb"))
        g_credit, g_meets = _credit(g_actual, g_req["min"], g_req["rec"])
        g_display = f"{_num_text(g_actual)} GB dedicated VRAM ({gpu_name})" if g_actual is not None else f"VRAM unavailable ({gpu_name})"
        g_note = None
    criteria.append(_criterion("gpu_vram_gb", "Graphics (dedicated VRAM)", g_display, g_actual, g_req["min"], g_req["rec"], g_req["weight"], "GB", g_credit, g_meets, g_note))
    # Storage free
    s_req = req["storage_free_gb"]
    s_actual = num(facts.get("storage_free_gb"))
    s_credit, s_meets = _credit(s_actual, s_req["min"], s_req["rec"])
    drive_label = facts.get("system_drive_letter") or "System drive"
    criteria.append(_criterion("storage_free_gb", f"Free space on {drive_label}", f"{_num_text(s_actual)} GB free of {_num_text(num(facts.get('storage_total_gb')))} GB", s_actual, s_req["min"], s_req["rec"], s_req["weight"], "GB", s_credit, s_meets))
    # Storage type
    t_req = req["storage_ssd"]
    storage_type = facts.get("storage_type") or "Unknown"
    if storage_type == "SSD":
        t_credit, t_meets = 1.0, "recommended"
    elif storage_type == "HDD":
        t_credit, t_meets = 0.65, "minimum"
    else:
        t_credit, t_meets = 0.5, "unknown"
    criteria.append(_criterion("storage_ssd", "System drive type", f"{storage_type}", storage_type, "Any drive", "SSD", t_req["weight"], "", t_credit, t_meets))

    weight_total = sum(c["weight"] for c in criteria) or 1.0
    score = sum(c["credit"] * c["weight"] for c in criteria) / weight_total
    if score >= READY_THRESHOLD:
        rating = "READY"
    elif score >= GOOD_THRESHOLD:
        rating = "GOOD"
    elif score >= MODERATE_THRESHOLD:
        rating = "MODERATE"
    else:
        rating = "LIMITED"

    supporting: list[str] = []
    limitations: list[str] = []
    improvements: list[str] = []
    for c in criteria:
        key = c["key"]
        if c["meets"] == "recommended":
            if key == "cpu_threads":
                supporting.append(f"{int(facts['cpu_threads'])} processor threads meet the recommended {c['recommended']}.")
            elif key == "ram_gb":
                supporting.append(f"{_num_text(facts.get('ram_gb'))} GB of RAM meets the recommended {c['recommended']} GB.")
            elif key == "gpu_vram_gb" and c["actual_value"] is not None:
                supporting.append(f"{_num_text(facts.get('gpu_vram_gb'))} GB of dedicated VRAM meets the recommended {c['recommended']} GB.")
            elif key == "gpu_vram_gb":
                supporting.append("No dedicated GPU is required for this workload.")
            elif key == "storage_free_gb":
                supporting.append(f"{_num_text(s_actual)} GB free on {drive_label} meets the recommended {c['recommended']} GB.")
            elif key == "storage_ssd":
                supporting.append(f"The system drive is an {storage_type}, as recommended.")
        else:
            if c["meets"] == "below":
                limitations.append(f"{c['label']} is {c['actual']}, below the minimum requirement ({_num_text(c['minimum'], c['unit']) if isinstance(c['minimum'], (int, float)) else c['minimum']}).")
            elif c["meets"] == "minimum":
                limitations.append(f"{c['label']} is {c['actual']}; it meets the minimum but is below the recommended {_num_text(c['recommended'], c['unit']) if isinstance(c['recommended'], (int, float)) else c['recommended']}.")
            else:
                limitations.append(f"{c['label']} could not be evaluated ({c['actual']}).")
            if c.get("note"):
                limitations.append(c["note"])
            if key == "cpu_threads":
                improvements.append(f"Use a processor with at least {c['minimum']} threads (recommended: {c['recommended']} threads; current: {facts['cpu_threads']}).")
            elif key == "ram_gb":
                improvements.append(f"Upgrade memory to at least {c['minimum']} GB (recommended: {c['recommended']} GB; current: {_num_text(facts.get('ram_gb'))} GB).")
            elif key == "gpu_vram_gb":
                if facts.get("gpu_integrated"):
                    improvements.append(f"A discrete GPU with at least {c['minimum']} GB of dedicated VRAM is the minimum for this workload (recommended: {c['recommended']} GB).")
                else:
                    improvements.append(f"A GPU with at least {c['minimum']} GB of dedicated VRAM is the minimum (recommended: {c['recommended']} GB; current: {_num_text(facts.get('gpu_vram_gb'))} GB).")
            elif key == "storage_free_gb":
                needed = max(0.0, float(c["recommended"]) - float(s_actual or 0))
                improvements.append(f"Free at least {math.ceil(needed)} GB more space on {drive_label} to reach the recommended {c['recommended']} GB (currently {_num_text(s_actual)} GB free).")
            elif key == "storage_ssd":
                improvements.append("Move Windows and active projects to an SSD; a hard drive slows loading and can limit responsiveness.")

    if rating == "READY":
        summary = f"READY — the detected hardware meets the recommended requirements for {req['name'].lower()}."
        if limitations:
            summary += " Minor note: " + limitations[0]
    elif rating in ("GOOD", "MODERATE"):
        summary = f"{rating} — the computer is suitable for {req['name'].lower()} with the current profile."
        if supporting:
            summary += " " + supporting[0]
        if limitations:
            summary += " Main limitation: " + limitations[0]
    else:
        summary = f"LIMITED — the computer is below the minimum requirements for {req['name'].lower()} under the {profile} profile."
        if limitations:
            summary += " " + limitations[0]
    if not supporting and rating != "LIMITED":
        supporting.append("No criterion fully met the recommended level.")
    if not limitations and rating != "READY":
        limitations.append("Some criteria only meet the minimum level.")
    return {
        "id": workload_id, "name": req["name"], "description": req["description"], "rating": rating,
        "score": round(score * 100, 1), "score_fraction": round(score, 3), "summary": summary,
        "criteria": criteria, "supporting": supporting, "limitations": limitations,
        "improvements": improvements, "requirements_used": req, "profile": profile,
    }


def evaluate_readiness(inventory: dict[str, Any], telemetry: dict[str, Any] | None, profile: str = "balanced", overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    profile = profile if profile in PROFILE_FACTORS else "balanced"
    facts = build_facts(inventory, telemetry, overrides)
    workloads = [evaluate_workload(wid, facts, profile) for wid in WORKLOAD_ORDER]
    ratings = [w["rating"] for w in workloads]
    ready = ratings.count("READY")
    good = ratings.count("GOOD")
    moderate = ratings.count("MODERATE")
    limited = ratings.count("LIMITED")
    insufficient = ratings.count("INSUFFICIENT DATA")
    summary = (
        f"{ready} workload(s) READY, {good} GOOD, {moderate} MODERATE, {limited} LIMITED"
        + (f", {insufficient} with INSUFFICIENT DATA" if insufficient else "")
        + f", using the {PROFILE_FACTORS[profile]['name'].lower()} requirements profile."
    )
    return {
        "profile": profile, "profile_info": PROFILE_FACTORS[profile], "summary": summary,
        "workloads": workloads, "facts": facts,
        "counts": {"READY": ready, "GOOD": good, "MODERATE": moderate, "LIMITED": limited, "INSUFFICIENT DATA": insufficient},
        "note": "Ratings come from configurable rule-based hardware requirements, not from a universal benchmark ranking.",
        "disclaimer": "Readiness describes suitability under the stated requirements. It is not a guarantee of performance in every application.",
    }
