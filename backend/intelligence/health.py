"""Evidence-based hardware health assessment.

Condition statuses come from measured indicators where available. Missing
sensors produce UNKNOWN instead of a guessed score. High utilization is never
treated as hardware damage.
"""
from __future__ import annotations

from typing import Any

from .helpers import (
    STATUS_RANK,
    cap_status,
    estimated,
    fmt_bytes,
    history_stats,
    measured,
    num,
    reference,
    status_at_least,
    status_from_score,
    unavailable,
    values,
)

WEIGHTS = {
    "storage": 0.22, "cpu": 0.18, "battery": 0.16, "cooling": 0.16,
    "gpu": 0.12, "ram": 0.10, "network": 0.06,
}
COMPONENT_NAMES = {
    "cpu": "Processor", "ram": "Memory (RAM)", "gpu": "Graphics (GPU)",
    "storage": "Storage", "battery": "Battery", "motherboard": "Motherboard",
    "cooling": "Cooling System", "network": "Network Adapter",
}


def _result(key: str, status: str, score: float | None, confidence: str, method: str,
            summary: str, evidence: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "key": key,
        "name": COMPONENT_NAMES[key],
        "status": status,
        "score": round(score, 1) if score is not None else None,
        "confidence": confidence,
        "method": method,
        "summary": summary,
        "evidence": evidence,
        "measured": [e["text"] for e in evidence if e["type"] == "measured"],
        "estimated": [e["text"] for e in evidence if e["type"] == "estimated"],
        "unavailable": [e["text"] for e in evidence if e["type"] == "unavailable"],
    }


def _assess_cpu(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    cpu_inv = inventory.get("cpu") or {}
    tel_cpu = (telemetry or {}).get("cpu") or {}
    stats = history_stats(history, "cpu")
    freq_stats = history_stats(history, "cpu_freq")
    evidence: list[dict[str, str]] = []
    current_temp = num(tel_cpu.get("temperature_c"))
    temp_values = values(history, "cpu_temp")
    peak_temp = max(temp_values) if temp_values else current_temp
    base = num(cpu_inv.get("base_frequency_mhz"))
    if stats["latest"] is not None:
        evidence.append(measured(
            f"CPU utilization is {stats['latest']:.1f}% now with an average of {stats['avg']:.1f}% over {stats['count']} samples. "
            "Utilization is a load metric, not evidence of hardware damage."
        ))
    possible_throttle = False
    if freq_stats["count"] >= 8 and base and stats["avg"] is not None and stats["avg"] >= 70:
        low_clock = 0
        for row in history[-20:]:
            load = num(row.get("cpu"))
            freq = num(row.get("cpu_freq"))
            if load is not None and freq is not None and load >= 70 and base > 0 and freq < base * 0.7:
                low_clock += 1
        if low_clock >= 4:
            possible_throttle = True
            evidence.append(estimated(
                f"Observed clock speed stayed below 70% of the {base:.0f} MHz rated clock during {low_clock} high-load samples. "
                "This can indicate power or thermal limiting, but power-management policies can also cause it."
            ))
    if current_temp is None:
        evidence.append(unavailable("CPU temperature was not exposed by the system firmware or a monitoring driver."))
        return _result(
            "cpu", "UNKNOWN", None, "Not assessed", "Thermal assessment requires a measured processor temperature.",
            "Processor condition cannot be assessed because no CPU temperature sensor is exposed. Load levels are reported above but are not used as a health penalty.",
            evidence,
        )
    if peak_temp is not None:
        evidence.append(measured(f"CPU temperature is {current_temp:.1f} °C now; highest sample in the observation window is {peak_temp:.1f} °C."))
    if current_temp <= 72 and (peak_temp or 0) <= 82:
        score, summary = 96, f"Measured processor temperatures are well within a normal operating range ({current_temp:.1f} °C now)."
    elif current_temp <= 82 and (peak_temp or 0) <= 90:
        score, summary = 85, f"Measured processor temperatures are in a healthy operating range ({current_temp:.1f} °C now)."
    elif current_temp <= 90 and (peak_temp or 0) <= 95:
        score, summary = 65, f"Processor temperature is elevated ({current_temp:.1f} °C now). Cooling and sustained-load behavior should be watched."
    elif current_temp <= 97:
        score, summary = 42, f"Processor temperature is high ({current_temp:.1f} °C now). Thermal headroom is limited under load."
    else:
        score, summary = 18, f"Processor temperature is critically high ({current_temp:.1f} °C now). Thermal throttling or shutdown protection is likely."
    if possible_throttle:
        score = max(0, score - 12)
        summary += " Possible clock limiting was observed during load."
    status = status_from_score(score)
    confidence = "High" if len(temp_values) >= 5 else "Moderate"
    evidence.append(unavailable("No processor error-counter (WHEA) telemetry is collected, so this assessment covers thermal behavior only."))
    return _result("cpu", status, score, confidence, "Measured CPU temperature and observed clock behavior under load.", summary, evidence)


def _assess_ram(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    mem_inv = inventory.get("memory") or {}
    mem_tel = (telemetry or {}).get("memory") or {}
    stats = history_stats(history, "ram")
    evidence: list[dict[str, str]] = []
    if not mem_tel and not stats["count"]:
        return _result("ram", "UNKNOWN", None, "Not assessed", "Observed memory pressure requires telemetry.", "Memory condition cannot be assessed without telemetry.", [unavailable("No memory telemetry is available.")])
    avg_used = stats["avg"] if stats["avg"] is not None else num(mem_tel.get("percent"))
    peak_used = stats["peak"] if stats["peak"] is not None else num(mem_tel.get("percent"))
    ram_values = values(history, "ram")
    min_available = round(100.0 - max(ram_values), 1) if ram_values else round(100.0 - float(peak_used or 0), 1)
    low_samples = sum(1 for v in ram_values if (100.0 - v) < 10.0)
    count = stats["count"]
    total = mem_inv.get("total_bytes") or mem_tel.get("total_bytes")
    evidence.append(measured(
        f"Memory use averaged {avg_used:.1f}% (peak {peak_used:.1f}%) over {count or 1} samples; lowest available memory was {max(0.0, min_available):.1f}% of {fmt_bytes(total)}."
    ))
    evidence.append(unavailable("Consumer Windows does not expose ECC or memory-error diagnostics to NEXUS; no physical memory fault data is collected."))
    evidence.append(reference("Observed memory pressure describes performance conditions, not physical damage."))
    if count >= 8 and avg_used is not None and avg_used >= 92 and low_samples >= 2:
        status, score = "CAUTION", 42
        summary = "Memory was under sustained pressure during the observation window. This affects responsiveness but does not show physical damage."
        confidence = "Moderate"
    elif (count >= 5 and avg_used is not None and avg_used >= 85) or low_samples >= 2 or (peak_used is not None and peak_used >= 95):
        status, score = "FAIR", 62
        summary = "Memory pressure was observed. Condition is rated FAIR as a performance indicator; physical RAM health cannot be measured without error telemetry."
        confidence = "Moderate" if count >= 5 else "Low"
    else:
        status, score = "GOOD", 82
        summary = "No sustained memory exhaustion was observed. Physical RAM condition is not measurable on this platform, so this reflects operating condition only."
        confidence = "Low" if count < 5 else "Moderate"
    evidence.append(estimated("Condition score is estimated from observed memory pressure, not from a physical memory diagnostic."))
    return _result("ram", status, score, confidence, "Observed memory pressure over the recent sample window; no physical error counters available.", summary, evidence)


def _assess_gpu(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    gpu_inv = inventory.get("gpu") or {}
    adapters = gpu_inv.get("adapters") or []
    gpu_tel = (telemetry or {}).get("gpu") or {}
    evidence: list[dict[str, str]] = []
    if not adapters:
        return _result("gpu", "UNKNOWN", None, "Not assessed", "No graphics adapter was reported.", "No GPU is available to assess.", [unavailable("Windows reported no graphics adapter.")])
    primary = adapters[gpu_inv.get("primary_index") or 0]
    temp_stats = history_stats(history, "gpu_temp")
    temp = num(gpu_tel.get("temperature_c"))
    if temp is None:
        temp = temp_stats["latest"]
    device_status = (primary.get("status") or "").upper()
    evidence.append(measured(f"Windows device status for {primary.get('name')} is '{primary.get('status') or 'not reported'}'."))
    if temp is None:
        evidence.append(unavailable("GPU temperature is not exposed by the current driver or tool."))
        if device_status and device_status != "OK":
            return _result("gpu", "CAUTION", 45, "Low", "Windows device status only; no thermal sensor available.", f"Windows reports a non-OK device status for the GPU ({primary.get('status')}).", evidence)
        return _result(
            "gpu", "GOOD", 78, "Low", "Windows device status only; thermal sensor unavailable.",
            "Windows reports the graphics adapter as working normally. No GPU temperature sensor is exposed, so thermal condition is not assessed.",
            evidence,
        )
    peak = temp_stats["peak"] if temp_stats["peak"] is not None else temp
    evidence.append(measured(f"GPU temperature is {temp:.1f} °C now; highest sample in the observation window is {peak:.1f} °C (source: {gpu_tel.get('source') or 'GPU sensor'})."))
    if temp <= 72 and peak <= 82:
        score, summary = 96, f"Measured GPU temperatures are well within a normal operating range ({temp:.1f} °C now)."
    elif temp <= 82 and peak <= 88:
        score, summary = 85, f"Measured GPU temperatures are in a healthy operating range ({temp:.1f} °C now)."
    elif temp <= 88 and peak <= 93:
        score, summary = 65, f"GPU temperature is elevated ({temp:.1f} °C now). Sustained heavy loads should be monitored."
    elif temp <= 93:
        score, summary = 45, f"GPU temperature is high ({temp:.1f} °C now). Thermal headroom is limited."
    else:
        score, summary = 20, f"GPU temperature is critically high ({temp:.1f} °C now). Thermal throttling is likely."
    if device_status and device_status != "OK":
        score = min(score, 45)
        summary += " Windows also reports a non-OK device status."
    evidence.append(unavailable("GPU error counters and VRAM error diagnostics are not collected; this assessment covers temperature and device status."))
    return _result("gpu", status_from_score(score), score, "High" if temp_stats["count"] >= 5 else "Moderate", "Measured GPU temperature and Windows device status.", summary, evidence)


def _drive_label(drive: dict[str, Any]) -> str:
    letter = drive.get("letter") or "Disk"
    return f"{letter} ({drive.get('media_type') or 'Unknown'} {drive.get('model') or ''})".strip()


def _assess_drive(drive: dict[str, Any]) -> dict[str, Any]:
    label = _drive_label(drive)
    health = str(drive.get("health_status") or "").strip()
    health_l = health.lower()
    smart = drive.get("smart") or {}
    wear = num(smart.get("wear_percent"))
    temp = num(smart.get("temperature_c"))
    failure = smart.get("failure_predict")
    read_unc = num(smart.get("read_errors_uncorrected")) or 0
    write_unc = num(smart.get("write_errors_uncorrected")) or 0
    uncorrected = read_unc + write_unc
    evidence: list[dict[str, str]] = []
    if health:
        evidence.append(measured(f"{label}: Windows Storage health status is '{health}'."))
    if smart.get("power_on_hours") is not None:
        evidence.append(reference(f"{label}: {int(smart['power_on_hours']):,} power-on hours reported. Age alone is not treated as damage."))
    if failure is True:
        evidence.append(measured(f"{label}: SMART failure prediction is active."))
        return _result("storage", "CRITICAL", 10, "High", "SMART failure prediction and Windows Storage health.", f"{label} reports an active SMART failure prediction. Back up important data now.", evidence)
    if failure is False:
        evidence.append(measured(f"{label}: SMART failure prediction is not active."))
    if uncorrected > 0:
        evidence.append(measured(f"{label}: {int(uncorrected)} uncorrected read/write error(s) reported by the storage reliability counter."))
    if wear is not None:
        evidence.append(measured(f"{label}: Reported wear is {wear:.0f}% of rated endurance used."))
    else:
        evidence.append(unavailable(f"{label}: Wear / SMART endurance indicators are not exposed by Windows for this drive."))
    if smart.get("source"):
        evidence.append(reference(f"{label}: Reliability source is {smart['source']}."))
    if health_l == "unhealthy":
        return _result("storage", "CRITICAL", 15, "High", "Windows Storage health status.", f"{label} is reported as Unhealthy by Windows Storage.", evidence)
    if health_l == "warning":
        return _result("storage", "CAUTION", 45, "High", "Windows Storage health status.", f"{label} is reported with Warning health status by Windows Storage.", evidence)
    if wear is not None:
        score = max(0.0, 100.0 - wear)
        method = "SMART wear indicator (endurance used) and Windows Storage health status."
        confidence = "Moderate"
        if uncorrected > 0:
            score = min(score, 45)
        if score >= 85:
            summary = f"{label} reports low wear ({wear:.0f}%) and Windows reports Healthy."
        elif score >= 70:
            summary = f"{label} reports moderate wear ({wear:.0f}%) and Windows reports Healthy."
        elif score >= 50:
            summary = f"{label} reports {wear:.0f}% endurance used; plan for replacement in the future."
        elif score >= 35:
            summary = f"{label} reports high wear ({wear:.0f}% endurance used). Consider replacing the drive."
        else:
            summary = f"{label} reports critical wear ({wear:.0f}% endurance used). Replace the drive and keep backups."
        if temp is not None and temp >= 80:
            score = min(score, 45)
            summary += f" Drive temperature is also high ({temp:.0f} °C)."
            if not any("temperature" in e["text"].lower() for e in evidence):
                evidence.append(measured(f"{label}: Drive temperature is {temp:.0f} °C, above the 80 °C warning threshold."))
        return _result("storage", status_from_score(score), score, confidence, method, summary, evidence)
    if health_l == "healthy":
        if uncorrected > 0:
            return _result("storage", "CAUTION", 45, "Moderate", "Windows Storage health status and error counters.", f"{label} is marked Healthy, but uncorrected storage errors were reported.", evidence)
        return _result(
            "storage", "GOOD", 78, "Low", "Windows Storage health status only; wear counters unavailable.",
            f"{label} is reported Healthy by Windows Storage. Detailed wear indicators are unavailable, so confidence is low.", evidence,
        )
    return _result("storage", "UNKNOWN", None, "Not assessed", "No storage health indicator is available.", f"No usable health indicator was exposed for {label}.", evidence)


def _assess_storage(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    drives = (inventory.get("storage") or {}).get("drives") or []
    if not drives:
        return _result("storage", "UNKNOWN", None, "Not assessed", "No drives were detected.", "Storage health cannot be assessed because no drive was detected.", [unavailable("No storage device was reported by Windows.")])
    results = [(drive, _assess_drive(drive)) for drive in drives]
    measured_results = [(d, r) for d, r in results if r["status"] != "UNKNOWN"]
    if not measured_results:
        evidence = []
        for drive in drives:
            evidence.extend(_assess_drive(drive)["evidence"])
        return _result("storage", "UNKNOWN", None, "Not assessed", "No usable health indicator was exposed.", "No drive exposed a usable health indicator.", evidence)
    worst_drive, worst = max(measured_results, key=lambda pair: (STATUS_RANK.get(pair[1]["status"], -1), -(pair[1]["score"] if pair[1]["score"] is not None else 0)))
    evidence = list(worst["evidence"])
    if len(results) > 1:
        others = "; ".join(f"{_drive_label(d)}: {r['status']}" for d, r in results if d is not worst_drive)
        evidence.append(reference(f"Other drives: {others}. The worst measured drive determines the aggregate storage status."))
    summary = worst["summary"]
    if len(results) > 1:
        summary += f" Aggregate status reflects the weakest drive ({_drive_label(worst_drive)})."
    return _result("storage", worst["status"], worst["score"], worst["confidence"], worst["method"], summary, evidence)


def _assess_battery(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    battery = inventory.get("battery") or {}
    if not battery.get("available"):
        return _result("battery", "UNKNOWN", None, "Not assessed", "No battery detected.", "No battery is present on this system.", [unavailable("No battery device was detected.")])
    health = num(battery.get("health_percent"))
    design = num(battery.get("design_capacity_mwh"))
    full = num(battery.get("full_charge_capacity_mwh"))
    evidence: list[dict[str, str]] = []
    if design:
        evidence.append(measured(f"Design capacity: {design:,.0f} mWh ({battery.get('capacity_source') or 'firmware report'})."))
    if full:
        evidence.append(measured(f"Full-charge capacity: {full:,.0f} mWh."))
    if health is None:
        evidence.append(unavailable("Design capacity or full-charge capacity is missing, so battery health cannot be calculated."))
        return _result("battery", "UNKNOWN", None, "Not assessed", "Battery health requires both design and full-charge capacity.", "Battery is present, but capacity data is incomplete. Health and wear are not estimated.", evidence)
    evidence.append(estimated(f"Estimated health is {health:.1f}% of design capacity (wear {max(0.0, 100.0 - health):.1f}%). Capacity readings depend on firmware reporting and calibration."))
    if battery.get("cycle_count") is not None:
        evidence.append(measured(f"Battery cycle count reported by firmware: {battery['cycle_count']}."))
    else:
        evidence.append(unavailable("Battery cycle count is not exposed by the firmware."))
    if health >= 90:
        score, status, summary = 100, "EXCELLENT", f"Battery retains {health:.1f}% of design capacity."
    elif health >= 80:
        score, status, summary = 85, "GOOD", f"Battery retains {health:.1f}% of design capacity, above the 80% replacement guideline."
    elif health >= 65:
        score, status, summary = 65, "FAIR", f"Battery retains {health:.1f}% of design capacity. Runtime is noticeably reduced."
    elif health >= 50:
        score, status, summary = 45, "CAUTION", f"Battery retains {health:.1f}% of design capacity. Expect shorter runtime and plan for replacement."
    else:
        score, status, summary = 20, "CRITICAL", f"Battery retains only {health:.1f}% of design capacity. Replacement is recommended."
    return _result("battery", status, score, "Moderate", "Full-charge capacity compared with design capacity (estimated from firmware readings).", summary, evidence)


def _assess_motherboard(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    board = inventory.get("motherboard") or {}
    evidence: list[dict[str, str]] = []
    if board.get("manufacturer") or board.get("model"):
        evidence.append(measured(f"Board identification: {board.get('manufacturer') or 'Unknown manufacturer'} {board.get('model') or ''}".strip() + "."))
    if board.get("bios_version"):
        evidence.append(measured(f"BIOS {board.get('bios_version')} dated {board.get('bios_date') or 'unknown date'} ({board.get('bios_vendor') or 'unknown vendor'})."))
    evidence.append(unavailable("Windows does not expose motherboard degradation, voltage, or component-fault telemetry to NEXUS."))
    return _result(
        "motherboard", "UNKNOWN", None, "Not assessed", "Identification only; no health telemetry is exposed.",
        "The motherboard is identified from firmware data. Its physical condition cannot be scored from available indicators.", evidence,
    )


def _assess_cooling(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    tel = telemetry or {}
    temps = tel.get("temperatures") or {}
    sensors = temps.get("sensors") or []
    fans = tel.get("fans") or []
    evidence: list[dict[str, str]] = []
    if not sensors and not fans:
        evidence.append(unavailable("No temperature or fan-speed sensors were exposed by the system firmware or a monitoring driver."))
        return _result("cooling", "UNKNOWN", None, "Not assessed", "Thermal sensors and fan-speed telemetry are unavailable.", "Cooling condition cannot be assessed because no thermal or fan sensor data is exposed.", evidence)
    values_c = [num(s.get("value_c")) for s in sensors if num(s.get("value_c")) is not None]
    for sensor in sensors:
        evidence.append(measured(f"{sensor.get('label') or 'Thermal sensor'}: {sensor.get('value_c')} °C ({sensor.get('source') or 'sensor'})."))
    for fan in fans:
        if num(fan.get("speed_rpm")) is not None:
            evidence.append(measured(f"{fan.get('name') or 'Fan'}: {int(fan['speed_rpm'])} RPM ({fan.get('source') or 'firmware'})."))
    cpu_temp_present = temps.get("cpu_c") is not None
    if not sensors:
        score = 78
        return _result("cooling", "GOOD", score, "Low", "Fan-speed readings only; no temperature sensor available.", "Fans are reporting speed, but temperatures are not exposed, so thermal condition is only partially assessed.", evidence)
    max_temp = max(v for v in values_c if v is not None)
    if max_temp <= 72:
        score, summary = 95, "Available thermal sensors are within a normal operating range."
    elif max_temp <= 82:
        score, summary = 85, "Available thermal sensors are within a healthy operating range."
    elif max_temp <= 88:
        score, summary = 65, "A thermal sensor is reporting an elevated temperature. Cooling performance should be watched under load."
    elif max_temp <= 94:
        score, summary = 42, "A thermal sensor is reporting a high temperature. Thermal headroom is limited."
    else:
        score, summary = 18, "A thermal sensor is reporting a critically high temperature. Throttling or protective shutdown is likely."
    cpu_temp = num(temps.get("cpu_c"))
    gpu_temp = num(temps.get("gpu_c"))
    if not cpu_temp_present:
        score = min(score, 84)
        summary += " No CPU temperature sensor is exposed, so this covers only the available sensors (GPU and/or system sensors)."
        confidence = "Low"
    else:
        confidence = "High" if len(values_c) >= 2 else "Moderate"
    if cpu_temp is not None and cpu_temp >= 95:
        score = min(score, 18)
        summary += " CPU temperature is at or above 95 °C."
    if gpu_temp is not None and gpu_temp >= 90:
        score = min(score, 42)
        summary += " GPU temperature is at or above 90 °C."
    if cpu_temp is None:
        evidence.append(unavailable("CPU temperature was not exposed; CPU thermal throttling cannot be confirmed from sensors."))
    if not fans:
        evidence.append(unavailable("Fan speed is not exposed by the system firmware."))
    return _result("cooling", status_from_score(score), score, confidence, "Measured temperature and fan-speed indicators where exposed.", summary, evidence)


def _assess_network(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    adapters = (inventory.get("network") or {}).get("adapters") or []
    net = (telemetry or {}).get("network") or {}
    evidence: list[dict[str, str]] = []
    if not adapters:
        return _result("network", "UNKNOWN", None, "Not assessed", "No network adapter was reported.", "Network adapter health cannot be assessed because no adapter was detected.", [unavailable("Windows reported no physical network adapter.")])
    connected = bool(net.get("connected")) if telemetry else any(a.get("is_up") for a in adapters)
    for adapter in adapters[:4]:
        state = "up" if adapter.get("is_up") else (adapter.get("connection_status") or "not connected")
        evidence.append(measured(f"{adapter.get('name')}: {state}; link speed {adapter.get('speed_bps') / 1_000_000:.0f} Mbps." if adapter.get("speed_bps") else f"{adapter.get('name')}: {state}; link speed not reported."))
    evidence.append(unavailable("Bit-error, CRC-error, and retransmission counters are not collected from Windows."))
    if connected:
        return _result("network", "GOOD", 82, "Moderate", "Operational link status and adapter enumeration; no error-rate telemetry.", "At least one network adapter has an active link. This reflects connectivity, not detailed signal quality.", evidence)
    return _result("network", "FAIR", 55, "Moderate", "Operational link status and adapter enumeration; no error-rate telemetry.", "Network adapters are present, but no active link is currently reported. This is a connectivity state, not evidence of hardware damage.", evidence)


def assess_health(inventory: dict[str, Any], telemetry: dict[str, Any] | None, history: list[dict[str, Any]]) -> dict[str, Any]:
    components = {
        "cpu": _assess_cpu(inventory, telemetry, history),
        "ram": _assess_ram(inventory, telemetry, history),
        "gpu": _assess_gpu(inventory, telemetry, history),
        "storage": _assess_storage(inventory, telemetry, history),
        "battery": _assess_battery(inventory, telemetry, history),
        "motherboard": _assess_motherboard(inventory, telemetry, history),
        "cooling": _assess_cooling(inventory, telemetry, history),
        "network": _assess_network(inventory, telemetry, history),
    }
    measured_components = {k: v for k, v in components.items() if v["score"] is not None}
    if not measured_components:
        overall = {
            "status": "UNKNOWN", "score": None, "confidence": "Not assessed",
            "summary": "No component exposed enough measured indicators for a health index.",
            "method": "Weighted condition index from available measured indicators.",
            "measured_components": 0, "total_components": len(components), "limiting_component": None,
        }
    else:
        weight_total = sum(WEIGHTS.get(k, 0.05) for k in measured_components)
        score = sum(float(v["score"]) * WEIGHTS.get(k, 0.05) for k, v in measured_components.items()) / weight_total
        status = status_from_score(score)
        criticals = [k for k, v in measured_components.items() if v["status"] == "CRITICAL"]
        cautions = [k for k, v in measured_components.items() if v["status"] == "CAUTION"]
        if len(criticals) >= 2:
            status = cap_status(status, "CAUTION")
        elif criticals:
            status = cap_status(status, "FAIR")
        elif cautions:
            status = cap_status(status, "GOOD")
        elif any(v["status"] == "FAIR" for v in measured_components.values()):
            status = cap_status(status, "GOOD")
        limiting = min(measured_components.items(), key=lambda pair: (STATUS_RANK.get(pair[1]["status"], 9) * -1, pair[1]["score"] if pair[1]["score"] is not None else 0))
        worst_key = max(measured_components.items(), key=lambda pair: (STATUS_RANK.get(pair[1]["status"], -1), -(pair[1]["score"] or 0)))[0]
        count = len(measured_components)
        confidence = "High" if count >= 5 else ("Moderate" if count >= 3 else "Low")
        summary = (
            f"Condition index {score:.0f}/100 from {count} of {len(components)} components with usable indicators. "
            f"The weakest measured component is {COMPONENT_NAMES[worst_key]} ({components[worst_key]['status']}). "
            + ("Components without usable indicators remain UNKNOWN and do not reduce the index." if count < len(components) else "All components provided at least one usable indicator.")
        )
        overall = {
            "status": status, "score": round(score, 1), "confidence": confidence, "summary": summary,
            "method": "Weighted condition index from available measured indicators. Any CRITICAL component caps the overall status at FAIR; CAUTION or FAIR components cap it at GOOD.",
            "measured_components": count, "total_components": len(components), "limiting_component": worst_key,
        }
    return {"overall": overall, "components": components}

