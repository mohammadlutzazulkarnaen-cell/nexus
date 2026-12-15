"""Hardware comparison and upgrade simulator.

Only rule-based projections are shown. No performance gain is guaranteed
without benchmark evidence, and laptop component upgradeability is never assumed.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .helpers import fmt_bytes, num
from .readiness import build_facts, evaluate_readiness

RATING_ORDER = {"LIMITED": 0, "MODERATE": 1, "GOOD": 2, "READY": 3, "INSUFFICIENT DATA": -1}


def _fmt_gb(value: Any) -> str:
    number = num(value)
    if number is None:
        return "Unavailable"
    return f"{number:g} GB"


def compare_hardware(inventory: dict[str, Any], telemetry: dict[str, Any] | None, profile: str, proposal: dict[str, Any]) -> dict[str, Any]:
    facts = build_facts(inventory, telemetry)
    system = inventory.get("system") or {}
    device_type = system.get("device_type") or "Unknown"
    is_laptop = "laptop" in device_type.lower()
    memory = inventory.get("memory") or {}
    gpu_inv = inventory.get("gpu") or {}
    adapters = gpu_inv.get("adapters") or []
    primary_gpu = adapters[gpu_inv.get("primary_index") or 0] if adapters else {}
    cpu_inv = inventory.get("cpu") or {}

    entered: dict[str, Any] = {}
    comparisons: list[dict[str, Any]] = []
    recommendations: list[str] = []
    warnings_all: list[str] = []
    overrides: dict[str, Any] = {}

    # ---------------- RAM ----------------
    ram_gb = num(proposal.get("ram_gb"))
    ram_type = (proposal.get("ram_type") or "").strip() or None
    if ram_gb is not None or ram_type:
        current_gb = num(facts.get("ram_gb"))
        current_type = facts.get("ram_generation") or "Unavailable"
        proposed_gb = ram_gb if ram_gb is not None else current_gb
        proposed_type = ram_type or current_type
        if ram_gb is not None:
            entered["ram_gb"] = ram_gb
            overrides["ram_gb"] = ram_gb
        if ram_type:
            entered["ram_type"] = ram_type
        differences: list[str] = []
        benefits: list[str] = []
        warnings: list[str] = []
        if ram_gb is not None and current_gb is not None and abs(ram_gb - current_gb) > 0.01:
            direction = "increase" if ram_gb > current_gb else "decrease"
            differences.append(f"Capacity: {_fmt_gb(current_gb)} → {_fmt_gb(ram_gb)} ({direction} of {_fmt_gb(abs(ram_gb - current_gb))}).")
            if direction == "increase":
                benefits.append("More memory capacity may reduce memory pressure when many applications are open. Actual improvement depends on your workload and is not predicted without benchmarks.")
            else:
                warnings.append("Reducing memory capacity is not recommended for modern workloads; it can increase memory pressure.")
        if ram_type and current_type and ram_type.lower() != current_type.lower():
            differences.append(f"Memory generation: {current_type} → {ram_type}.")
            warnings.append(f"Proposed memory generation ({ram_type}) differs from the detected generation ({current_type}). Changing memory generation usually requires a different motherboard and processor platform; verify compatibility before buying.")
        modules = memory.get("module_count") or len(memory.get("modules") or [])
        slots_total = memory.get("slots_total")
        if ram_gb is not None and current_gb is not None and ram_gb > current_gb:
            if slots_total and modules >= slots_total:
                warnings.append(f"All {slots_total} reported memory slots are already populated ({modules} module(s)); a higher-capacity kit may be required. Laptop memory may be soldered — confirm in the service manual.")
            elif slots_total:
                warnings.append(f"{modules} of {slots_total} reported memory slot(s) are populated. Laptop memory may be soldered or have restricted access — confirm slot availability and maximum capacity in the service manual.")
            else:
                warnings.append("Memory slot count is not exposed by Windows, and laptop memory may be soldered. Confirm upgradeability and maximum capacity in the service manual.")
        if not differences:
            differences.append("Proposed memory matches the detected configuration.")
        recommendation = ""
        if ram_gb is not None and current_gb is not None and ram_gb > current_gb:
            recommendation = "If you often experience memory pressure, increasing memory is the most direct upgrade. Verify slot/soldered status first; no performance gain is guaranteed without a benchmark."
        elif ram_type and current_type and ram_type.lower() != current_type.lower():
            recommendation = "Changing memory generation is normally a platform change, not a simple upgrade. Verify CPU and motherboard support first."
        else:
            recommendation = "The proposed memory change is minor. Confirm whether current memory pressure justifies it."
        comparisons.append({
            "component": "ram", "title": "Memory (RAM)", "changed": bool(differences and "matches" not in differences[0]),
            "current": f"{_fmt_gb(current_gb)} {current_type}" + (f", {modules} module(s)" + (f" of {slots_total} slots" if slots_total else "") if modules else ""),
            "proposed": f"{_fmt_gb(proposed_gb)} {proposed_type}", "differences": differences,
            "benefits": benefits, "warnings": warnings, "recommendation": recommendation,
            "confidence": "Rule-based projection; compatibility depends on unverified hardware details.",
        })
        recommendations.append(recommendation)
        warnings_all.extend(warnings)

    # ---------------- Storage ----------------
    storage_gb = num(proposal.get("storage_gb"))
    storage_type = (proposal.get("storage_type") or "").strip().upper() or None
    if storage_type not in (None, "SSD", "HDD"):
        storage_type = None
    if storage_gb is not None or storage_type:
        current_total = num(facts.get("storage_total_gb"))
        current_free = num(facts.get("storage_free_gb"))
        current_stype = facts.get("storage_type") or "Unknown"
        proposed_total = storage_gb if storage_gb is not None else current_total
        proposed_stype = storage_type or current_stype
        proposed_free = None
        if storage_gb is not None and current_total is not None and current_free is not None:
            used = max(0.0, current_total - current_free)
            proposed_free = max(0.0, storage_gb - used)
            entered["storage_gb"] = storage_gb
            overrides["storage_gb"] = storage_gb
        if storage_type:
            entered["storage_type"] = storage_type
            overrides["storage_type"] = storage_type
        drive = facts.get("system_drive_letter") or "system drive"
        differences = []
        benefits = []
        warnings = []
        if storage_gb is not None and current_total is not None and abs(storage_gb - current_total) > 0.01:
            direction = "increase" if storage_gb > current_total else "decrease"
            line = f"Capacity on {drive}: {_fmt_gb(current_total)} → {_fmt_gb(storage_gb)} ({direction} of {_fmt_gb(abs(storage_gb - current_total))})."
            if proposed_free is not None and current_free is not None:
                line += f" Estimated free space after keeping the same used data: {_fmt_gb(current_free)} → {_fmt_gb(proposed_free)}."
            differences.append(line)
            if direction == "increase":
                benefits.append("Additional capacity may relieve low-storage pressure and leave room for updates, caches, and project files. This is a capacity benefit, not a speed claim.")
            else:
                warnings.append("The proposed capacity is smaller than the current system drive and would reduce free space.")
        if storage_type and current_stype and storage_type != current_stype:
            differences.append(f"Drive type on {drive}: {current_stype} → {storage_type}.")
            if current_stype == "HDD" and storage_type == "SSD":
                benefits.append("Moving from a hard drive to an SSD usually improves boot, application launch, and file-loading responsiveness. NEXUS has not run a benchmark, so no speed increase is promised.")
            elif current_stype == "SSD" and storage_type == "HDD":
                warnings.append("Replacing an SSD with a hard drive is likely to reduce responsiveness. This is not recommended unless capacity is the only priority.")
        if not differences:
            differences.append("Proposed storage matches the detected system drive.")
        warnings.append("A free drive bay or M.2 slot is not verified. Replacing the Windows drive requires cloning or reinstalling Windows and a backup. Confirm interface (NVMe/SATA), slot size, and single/double-sided clearance in the service manual.")
        recommendation = ""
        if storage_gb is not None and current_total is not None and storage_gb > current_total:
            recommendation = f"More capacity would help, especially with {drive} low on free space. First free existing space if possible; if buying a drive, verify slot type and plan data migration or a clean Windows install."
        elif current_stype == "HDD" and storage_type == "SSD":
            recommendation = "An SSD is one of the most noticeable upgrades for an HDD-based system. Confirm the available slot/interface and plan migration."
        elif current_stype == "SSD" and storage_type == "HDD":
            recommendation = "Do not replace the SSD with an HDD unless you only need cheap capacity; an external or secondary drive is usually better."
        else:
            recommendation = "The proposed storage configuration has little effect. Verify the system drive and free-space situation before buying."
        comparisons.append({
            "component": "storage", "title": "Storage", "changed": bool(differences and "matches" not in differences[0]),
            "current": f"{_fmt_gb(current_total)} {current_stype}, {_fmt_gb(current_free)} free on {drive}",
            "proposed": f"{_fmt_gb(proposed_total)} {proposed_stype}" + (f", est. {_fmt_gb(proposed_free)} free" if proposed_free is not None else ""),
            "differences": differences, "benefits": benefits, "warnings": warnings,
            "recommendation": recommendation, "confidence": "Rule-based projection; slot availability and migration effort are not verifiable from software.",
        })
        recommendations.append(recommendation)
        warnings_all.extend(warnings)

    # ---------------- GPU ----------------
    gpu_name = (proposal.get("gpu_name") or "").strip() or None
    gpu_vram = num(proposal.get("gpu_vram_gb"))
    if gpu_name or gpu_vram is not None:
        current_name = primary_gpu.get("name") or "No GPU detected"
        current_vram = num(facts.get("gpu_vram_gb"))
        current_integrated = facts.get("gpu_integrated")
        proposed_name = gpu_name or current_name
        proposed_vram = gpu_vram if gpu_vram is not None else (current_vram if (gpu_name is None or gpu_name.strip().lower() == current_name.strip().lower()) else None)
        if gpu_name:
            entered["gpu_name"] = gpu_name
            overrides["gpu_name"] = gpu_name
        if gpu_vram is not None:
            entered["gpu_vram_gb"] = gpu_vram
            overrides["gpu_vram_gb"] = gpu_vram
        differences = []
        benefits = []
        warnings = []
        name_changed = gpu_name is not None and gpu_name.strip().lower() != current_name.strip().lower()
        vram_changed = gpu_vram is not None and (current_vram is None or abs(gpu_vram - current_vram) > 0.01)
        if name_changed:
            differences.append(f"Adapter: {current_name} → {proposed_name}.")
        elif gpu_name:
            differences.append("Proposed adapter name matches the current primary adapter.")
        if vram_changed:
            differences.append(f"Dedicated VRAM: {_fmt_gb(current_vram)} → {_fmt_gb(gpu_vram)}.")
        elif gpu_vram is not None:
            differences.append("Proposed dedicated VRAM matches the current adapter.")
        if not differences:
            differences.append("Proposed graphics configuration could not be compared in detail.")
        if name_changed or vram_changed:
            benefits.append("If the proposed GPU is genuinely faster or has more VRAM than the current adapter, GPU-heavy workloads may improve. NEXUS has no benchmark database and does not guarantee any percentage gain.")
            if vram_changed and gpu_vram is not None and (current_vram is None or gpu_vram > current_vram):
                benefits.append("More dedicated VRAM can help with higher texture settings, larger 3D scenes, and higher-resolution timelines when the application is VRAM-limited.")
            if vram_changed and gpu_vram is not None and current_vram is not None and gpu_vram < current_vram:
                warnings.append("The proposed GPU has less dedicated VRAM than the current adapter, which may reduce suitability for VRAM-heavy workloads.")
            if gpu_name and gpu_vram is None and name_changed:
                warnings.append("Dedicated VRAM for the proposed GPU was not entered. Workload projections treat VRAM as unknown, so no VRAM-based improvement is claimed.")
        if is_laptop:
            warnings.append("This computer is detected as a laptop. Laptop GPUs are usually soldered or use proprietary modules; do not assume this GPU can be installed. Verify board support, power delivery, and cooling with the manufacturer.")
        else:
            warnings.append("Verify PCIe slot availability, power-supply wattage, physical clearance, and cooling before changing a desktop GPU.")
        recommendation = "A GPU change can help only GPU-limited workloads. Verify physical/board compatibility and check independent benchmark reviews for the specific applications you use; NEXUS cannot guarantee gains."
        comparisons.append({
            "component": "gpu", "title": "Graphics (GPU)", "changed": bool(name_changed or vram_changed),
            "current": current_name + (f", {current_vram:.1f} GB VRAM" if current_vram is not None else (", integrated graphics" if current_integrated else "")),
            "proposed": proposed_name + (f", {proposed_vram:.1f} GB VRAM" if proposed_vram is not None else (", VRAM not specified" if not _looks_integrated(proposed_name) else ", integrated graphics")),
            "differences": differences, "benefits": benefits, "warnings": warnings,
            "recommendation": recommendation, "confidence": "Low for performance gains; no benchmark data was used.",
        })
        recommendations.append(recommendation)
        warnings_all.extend(warnings)

    # ---------------- CPU ----------------
    cpu_name = (proposal.get("cpu_name") or "").strip() or None
    cpu_cores = num(proposal.get("cpu_cores"))
    cpu_threads = num(proposal.get("cpu_threads"))
    cpu_base = num(proposal.get("cpu_base_ghz"))
    if cpu_name or cpu_cores is not None or cpu_threads is not None or cpu_base is not None:
        current_name = cpu_inv.get("model") or "Unavailable"
        current_cores, current_threads = cpu_inv.get("cores_physical"), cpu_inv.get("cores_logical")
        current_base = num(cpu_inv.get("base_frequency_mhz"))
        proposed_name = cpu_name or current_name
        proposed_cores = int(cpu_cores) if cpu_cores is not None else current_cores
        proposed_threads = int(cpu_threads) if cpu_threads is not None else current_threads
        proposed_base = cpu_base if cpu_base is not None else (current_base / 1000 if current_base else None)
        if cpu_name:
            entered["cpu_name"] = cpu_name
            overrides["cpu_name"] = cpu_name
        if cpu_cores is not None:
            entered["cpu_cores"] = int(cpu_cores)
            overrides["cpu_cores"] = int(cpu_cores)
        if cpu_threads is not None:
            entered["cpu_threads"] = int(cpu_threads)
            overrides["cpu_threads"] = int(cpu_threads)
        if cpu_base is not None:
            entered["cpu_base_ghz"] = cpu_base
        differences = []
        benefits = []
        warnings = []
        name_changed = cpu_name is not None and cpu_name.strip().lower() != (current_name or "").strip().lower()
        if name_changed:
            differences.append(f"Processor: {current_name} → {proposed_name}.")
        elif cpu_name:
            differences.append("Proposed processor name matches the current processor.")
        if cpu_cores is not None and current_cores is not None and int(cpu_cores) != current_cores:
            differences.append(f"Physical cores: {current_cores} → {int(cpu_cores)}.")
        if cpu_threads is not None and current_threads is not None and int(cpu_threads) != current_threads:
            differences.append(f"Logical threads: {current_threads} → {int(cpu_threads)}.")
        if cpu_base is not None and current_base is not None and abs(cpu_base - current_base / 1000) > 0.01:
            differences.append(f"Rated base clock: {current_base / 1000:.2f} GHz → {cpu_base:.2f} GHz (clock speed alone is not a benchmark).")
        if not differences:
            differences.append("Proposed processor configuration could not be compared in detail.")
        thread_gain = cpu_threads is not None and current_threads is not None and int(cpu_threads) > current_threads
        core_gain = cpu_cores is not None and current_cores is not None and int(cpu_cores) > current_cores
        if thread_gain or core_gain:
            benefits.append("More cores or threads may help sustained parallel workloads such as compilation, rendering, or heavy multitasking. Real gains depend on the application and are not predicted without benchmarks.")
        if cpu_threads is not None and current_threads is not None and int(cpu_threads) < current_threads:
            warnings.append("The proposed processor has fewer threads than the current processor, which may reduce parallel performance.")
        if is_laptop:
            warnings.append("This computer is detected as a laptop. Laptop processors are commonly soldered (BGA); verify whether the CPU is socketed, and check chipset, firmware, and cooling support before considering a change. Most laptop CPU upgrades are not practical.")
        else:
            warnings.append("Verify motherboard socket, chipset, BIOS support, cooler capacity, and power delivery before changing a desktop processor.")
        recommendation = "A processor change is only worthwhile if your workload is CPU-limited and the platform supports it. Verify socket/soldered status first; no performance gain is guaranteed without benchmarks."
        comparisons.append({
            "component": "cpu", "title": "Processor (CPU)", "changed": bool(name_changed or thread_gain or core_gain or (cpu_threads is not None and current_threads is not None and int(cpu_threads) != current_threads)),
            "current": f"{current_name}, {current_cores or '?'} cores / {current_threads or '?'} threads" + (f", {current_base / 1000:.2f} GHz rated" if current_base else ""),
            "proposed": f"{proposed_name}, {proposed_cores or '?'} cores / {proposed_threads or '?'} threads" + (f", {proposed_base:.2f} GHz base" if proposed_base else ""),
            "differences": differences, "benefits": benefits, "warnings": warnings,
            "recommendation": recommendation, "confidence": "Low for performance gains; no benchmark data was used.",
        })
        recommendations.append(recommendation)
        warnings_all.extend(warnings)

    # ---------------- Workload projection ----------------
    current_readiness = evaluate_readiness(inventory, telemetry, profile)
    current_ratings = {w["id"]: w for w in current_readiness["workloads"]}
    workload_impact: list[dict[str, Any]] = []
    improved = lowered = changed_count = 0
    if overrides:
        projected = evaluate_readiness(inventory, telemetry, profile, overrides=overrides)
        for w in projected["workloads"]:
            before = current_ratings.get(w["id"]) or {}
            before_rating, after_rating = before.get("rating"), w["rating"]
            if before_rating == "INSUFFICIENT DATA" or after_rating == "INSUFFICIENT DATA":
                direction = "unknown"
            else:
                delta = RATING_ORDER.get(after_rating, 0) - RATING_ORDER.get(before_rating, 0)
                direction = "improved" if delta > 0 else ("lowered" if delta < 0 else "unchanged")
            changed = direction in ("improved", "lowered")
            if direction == "improved":
                improved += 1
            elif direction == "lowered":
                lowered += 1
            if changed:
                changed_count += 1
            workload_impact.append({
                "id": w["id"], "name": w["name"], "current_rating": before_rating, "projected_rating": after_rating,
                "direction": direction, "changed": changed, "note": w.get("summary"),
            })
    if overrides:
        summary = (
            f"Projected rule-based readiness changes for {len(overrides)} changed input(s): {improved} workload(s) improve, "
            f"{lowered} decrease, {len(workload_impact) - changed_count} stay the same. "
            "These are rule-based projections using your entered specifications, not benchmark results or guaranteed gains."
        )
    else:
        summary = "No inputs that affect readiness were provided. Enter at least one memory, storage, GPU, or CPU change."
    if not recommendations:
        recommendations = ["Enter proposed memory, storage, graphics, or processor specifications to compare them with the detected hardware."]
    caveats = [
        "NEXUS has no benchmark database and does not guarantee performance gains, frame rates, or completion-time improvements.",
        "Laptop components may be soldered or use non-standard parts. Always verify upgradeability in the official service manual for this exact model.",
        "Proposed specifications are entered manually and have not been validated against real hardware.",
        "Thermal limits, power delivery, drivers, and the specific applications you use can change real-world results.",
    ]
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "device_type": device_type,
        "profile": current_readiness.get("profile", profile),
        "current": facts,
        "entered": entered,
        "has_changes": bool(overrides),
        "comparisons": comparisons,
        "workload_impact": workload_impact,
        "summary": summary,
        "recommendations": recommendations,
        "caveats": caveats,
        "warnings": list(dict.fromkeys(warnings_all)),
    }


def _looks_integrated(name: str) -> bool:
    import re
    return bool(re.search(r"intel.*(uhd|iris|hd) graphics|intel\(r\) graphics|radeon\(tm\) graphics\s*$|radeon graphics\s*$|vega \d+ graphics", (name or "").lower()))
