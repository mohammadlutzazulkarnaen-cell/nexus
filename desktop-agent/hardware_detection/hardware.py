"""Hardware detection for the NEXUS Desktop Agent."""
from __future__ import annotations

import os
import re
import socket
from datetime import datetime, timezone
from typing import Any

import psutil

from .battery_report import read_battery_report
from .nvidia import query_nvidia
from .powershell import run_ps_json
from .ps_scripts import (
    BATTERY_WMI_SCRIPT,
    STORAGE_SCRIPT,
    SYSTEM_SCRIPT,
    THERMAL_SCRIPT,
)

MEMORY_TYPES = {
    20: "DDR", 21: "DDR2", 22: "DDR2 FB-DIMM", 24: "DDR3", 25: "FBD2",
    26: "DDR4", 27: "LPDDR", 28: "LPDDR2", 29: "LPDDR3", 30: "LPDDR4",
    31: "Non-volatile", 32: "HBM", 33: "HBM2", 34: "DDR5", 35: "LPDDR5", 36: "HBM3",
}
FORM_FACTORS = {8: "DIMM", 12: "SODIMM", 13: "SRIMM", 16: "FB-DIMM", 32: "Die"}
ARCHITECTURES = {0: "x86", 5: "ARM", 9: "x64", 12: "ARM64"}
LAPTOP_CHASSIS = {8, 9, 10, 11, 14}
DESKTOP_CHASSIS = {3, 4, 5, 6, 7, 15, 16}


def _clean(value: Any) -> str | None:
    if value is None:
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text or text.lower() in {"none", "null", "not applicable", "to be filled by o.e.m.", "unknown"}:
        return None
    return text


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value: Any) -> int | None:
    number = _num(value)
    return int(round(number)) if number is not None else None


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _as_list(value: Any) -> list[Any]:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _is_integrated_gpu(name: str) -> bool:
    lowered = name.lower()
    if "intel arc" in lowered:
        return False
    patterns = [
        r"intel.*(uhd|iris|hd) graphics", r"intel\(r\) graphics", r"microsoft basic display",
        r"radeon\(tm\) graphics\s*$", r"radeon graphics\s*$", r"vega \d+ graphics",
        r"amd radeon\(tm\) graphics", r"qualcomm adreno",
    ]
    return any(re.search(pattern, lowered) for pattern in patterns)


def _format_ip(addr: Any) -> str | None:
    if not addr:
        return None
    text = str(addr).strip()
    return text if text and text != "None" else None


def _build_cpu(processors: list[dict[str, Any]]) -> dict[str, Any]:
    if not processors:
        return {"available": False, "manufacturer": None, "model": None, "cores_physical": None,
                "cores_logical": None, "base_frequency_mhz": None, "max_frequency_mhz": None,
                "l2_cache_kb": None, "l3_cache_kb": None, "architecture": None, "socket": None,
                "virtualization": None}
    first = processors[0]
    raw_maker = _clean(first.get("Manufacturer")) or ""
    maker = "Intel" if "intel" in raw_maker.lower() else "AMD" if "amd" in raw_maker.lower() else (raw_maker or None)
    l2 = _int(first.get("L2CacheSize"))
    l3 = _int(first.get("L3CacheSize"))
    arch_code = _int(first.get("Architecture"))
    total_cores = sum(_int(p.get("NumberOfCores")) or 0 for p in processors) or _int(first.get("NumberOfCores"))
    total_threads = sum(_int(p.get("NumberOfLogicalProcessors")) or 0 for p in processors) or _int(first.get("NumberOfLogicalProcessors"))
    max_clock = _int(first.get("MaxClockSpeed"))
    return {
        "available": True,
        "manufacturer": maker,
        "manufacturer_raw": raw_maker or None,
        "model": _clean(first.get("Name")),
        "architecture": ARCHITECTURES.get(arch_code, f"Code {arch_code}" if arch_code is not None else None),
        "cores_physical": total_cores,
        "cores_logical": total_threads,
        "base_frequency_mhz": max_clock,
        "max_frequency_mhz": max_clock,
        "current_frequency_mhz": _int(first.get("CurrentClockSpeed")),
        "l2_cache_kb": l2 if l2 and l2 > 0 else None,
        "l3_cache_kb": l3 if l3 and l3 > 0 else None,
        "socket": _clean(first.get("SocketDesignation")),
        "virtualization": first.get("VirtualizationFirmwareEnabled"),
        "processor_count": len(processors),
    }


def _build_memory(data: dict[str, Any]) -> dict[str, Any]:
    raw_modules = _as_list(data.get("MemoryModules"))
    modules: list[dict[str, Any]] = []
    for item in raw_modules:
        capacity = _int(item.get("Capacity"))
        smbios = _int(item.get("SMBIOSMemoryType"))
        form = _int(item.get("FormFactor"))
        speed = _int(item.get("Speed"))
        configured = _int(item.get("ConfiguredClockSpeed"))
        modules.append({
            "slot": _clean(item.get("DeviceLocator")) or _clean(item.get("BankLabel")),
            "bank": _clean(item.get("BankLabel")),
            "manufacturer": _clean(item.get("Manufacturer")),
            "part_number": _clean(item.get("PartNumber")),
            "capacity_bytes": capacity,
            "speed_mts": speed,
            "configured_speed_mts": configured or speed,
            "memory_type": MEMORY_TYPES.get(smbios, "Unavailable" if smbios is None else f"Type {smbios}"),
            "form_factor": FORM_FACTORS.get(form, "Unavailable" if form is None else f"Code {form}"),
        })
    cs = data.get("ComputerSystem") or {}
    fallback_total = _int(cs.get("TotalPhysicalMemory"))
    total = sum(m["capacity_bytes"] or 0 for m in modules) or fallback_total
    if not total:
        try:
            total = int(psutil.virtual_memory().total)
        except Exception:
            total = None
    types = sorted({m["memory_type"] for m in modules if m["memory_type"] and m["memory_type"] != "Unavailable"})
    speeds = [m["configured_speed_mts"] for m in modules if m["configured_speed_mts"]]
    forms = sorted({m["form_factor"] for m in modules if m["form_factor"] and m["form_factor"] != "Unavailable"})
    arr = data.get("MemoryArray") or {}
    slots_total = _int(arr.get("Slots"))
    return {
        "available": total is not None and total > 0,
        "total_bytes": total,
        "generation": ", ".join(types) if types else "Unavailable",
        "frequency_mts": max(speeds) if speeds else None,
        "form_factor": ", ".join(forms) if forms else "Unavailable",
        "modules": modules,
        "module_count": len(modules),
        "slots_total": slots_total if slots_total and slots_total > 0 else None,
        "slots_used": len(modules) if modules else None,
        "layout_confirmed": bool(modules),
        "source": "Win32_PhysicalMemory (SMBIOS)" if modules else "Operating system total only",
    }


def _build_gpu(gpu_items: list[dict[str, Any]], system_memory_total: int | None, nvidia: dict[str, Any]) -> dict[str, Any]:
    adapters: list[dict[str, Any]] = []
    nv_list = nvidia.get("gpus", []) if nvidia.get("available") else []
    for item in gpu_items:
        name = _clean(item.get("Name")) or "Unnamed display adapter"
        maker = _clean(item.get("AdapterCompatibility"))
        raw_ram = _int(item.get("AdapterRAM"))
        integrated = _is_integrated_gpu(name)
        nv_match = None
        for candidate in nv_list:
            if candidate["name"].lower() in name.lower() or name.lower() in candidate["name"].lower():
                nv_match = candidate
                break
        if nv_match is None and nv_list and not integrated and "nvidia" in name.lower():
            nv_match = nv_list[0]
        dedicated = None
        vram_source = None
        if nv_match and nv_match.get("memory_total_bytes"):
            dedicated = int(nv_match["memory_total_bytes"])
            vram_source = "nvidia-smi"
        elif not integrated and raw_ram and raw_ram > 0:
            dedicated = raw_ram
            vram_source = "Win32_VideoController.AdapterRAM (may be capped by the driver)"
        shared = None
        if integrated:
            shared = system_memory_total
        adapters.append({
            "name": name,
            "manufacturer": maker,
            "integrated": integrated,
            "dedicated_memory_bytes": dedicated,
            "shared_memory_bytes": shared,
            "reported_adapter_ram_bytes": raw_ram,
            "vram_source": vram_source,
            "driver_version": _clean(item.get("DriverVersion")) or (nv_match or {}).get("driver_version"),
            "driver_date": _clean(item.get("DriverDate")),
            "video_processor": _clean(item.get("VideoProcessor")),
            "pnp_device_id": _clean(item.get("PNPDeviceID")),
            "status": _clean(item.get("Status")),
            "nvidia_smi_name": (nv_match or {}).get("name"),
        })
    discrete = [i for i, a in enumerate(adapters) if not a["integrated"] and not re.search(r"virtual|basic display", a["name"], re.I)]
    usable = discrete or [i for i, a in enumerate(adapters) if not re.search(r"virtual|basic display", a["name"], re.I)]
    primary_index = usable[0] if usable else (0 if adapters else None)
    return {
        "available": bool(adapters),
        "adapters": adapters,
        "primary_index": primary_index,
        "primary_name": adapters[primary_index]["name"] if primary_index is not None else None,
        "has_discrete": any(not a["integrated"] and not re.search(r"virtual|basic display", a["name"], re.I) for a in adapters),
        "telemetry_source": "nvidia-smi" if nv_list else None,
    }


def _build_network(adapter_items: list[dict[str, Any]]) -> dict[str, Any]:
    addrs = psutil.net_if_addrs()
    stats = psutil.net_if_stats()
    adapters: list[dict[str, Any]] = []
    used_interfaces: set[str] = set()
    for item in adapter_items:
        name = _clean(item.get("Name")) or _clean(item.get("Description")) or "Network adapter"
        mac = _clean(item.get("MACAddress"))
        iface_name = None
        for iface, iface_addrs in addrs.items():
            if iface in used_interfaces:
                continue
            if mac and any((a.address or "").lower() == mac.lower() for a in iface_addrs):
                iface_name = iface
                break
        if iface_name is None:
            lowered = name.lower()
            for iface in addrs:
                if iface in used_interfaces:
                    continue
                key = lowered.split("(")[0].strip()[:10]
                if key and key in iface.lower():
                    iface_name = iface
                    break
        if iface_name:
            used_interfaces.add(iface_name)
        ipv4 = None
        ipv6 = None
        if iface_name and iface_name in addrs:
            for addr in addrs[iface_name]:
                if addr.family == socket.AF_INET and not addr.address.startswith("127."):
                    ipv4 = addr.address
                elif addr.family == socket.AF_INET6 and not addr.address.startswith("fe80"):
                    if ipv6 is None:
                        ipv6 = addr.address.split("%")[0]
        speed = _int(item.get("Speed"))
        if speed is not None and (speed <= 0 or speed > 1_000_000_000_000):
            speed = None
        live = stats.get(iface_name) if iface_name else None
        conn_status = _int(item.get("NetConnectionStatus"))
        adapters.append({
            "name": name,
            "description": _clean(item.get("Description")),
            "interface": iface_name,
            "mac": mac,
            "ipv4": ipv4,
            "ipv6": ipv6,
            "speed_bps": speed,
            "is_up": bool(live.isup) if live else conn_status == 2,
            "connection_status": {0: "Disconnected", 1: "Connecting", 2: "Connected", 3: "Disconnecting", 4: "Hardware not present", 5: "Hardware disabled", 7: "Media disconnected"}.get(conn_status, "Unknown"),
            "adapter_type": _clean(item.get("AdapterType")),
        })
    return {"available": bool(adapters), "adapters": adapters}


def _mount_for_letter(letter: str | None) -> str | None:
    if not letter:
        return None
    letter = letter.upper().replace(":", "")
    if os.name == "nt" and len(letter) == 1:
        return f"{letter}:\\"
    return None


def _build_storage(storage_data: dict[str, Any], limitations: list[str]) -> dict[str, Any]:
    raw_disks = _as_list(storage_data.get("Disks"))
    fail_predict = storage_data.get("FailurePredict") if len(raw_disks) == 1 else None
    parts = []
    try:
        parts = psutil.disk_partitions(all=False)
    except Exception:
        parts = []
    part_by_letter = {}
    for part in parts:
        mp = part.mountpoint or ""
        if os.name == "nt" and len(mp) >= 2 and mp[1] == ":":
            part_by_letter[mp[0].upper()] = part

    drives: list[dict[str, Any]] = []
    represented_letters: set[str] = set()
    wear_unavailable: list[str] = []

    for disk in raw_disks:
        media_raw = (_clean(disk.get("MediaType")) or "Unspecified").upper()
        bus = _clean(disk.get("BusType")) or "Unknown"
        name = _clean(disk.get("FriendlyName")) or f"Disk {disk.get('DeviceId')}"
        if "SSD" in media_raw:
            media = "SSD"
        elif "HDD" in media_raw:
            media = "HDD"
        elif bus.upper() == "NVME" or re.search(r"\bSSD\b|NVMe", name, re.I):
            media = "SSD"
        else:
            media = "Unknown"

        rel = disk.get("Reliability") or {}
        wear = _int(rel.get("Wear"))
        temp = _num(rel.get("Temperature"))
        if temp is not None and (temp <= 0 or temp > 100):
            temp = None
        power_hours = _num(rel.get("PowerOnHours"))
        power_hours = int(power_hours) if power_hours is not None and power_hours >= 0 else None
        smart_any = any(rel.get(key) is not None for key in ("Wear", "Temperature", "PowerOnHours", "ReadErrorsTotal", "WriteErrorsTotal"))
        smart = {
            "available": bool(smart_any),
            "source": "Windows Storage Reliability Counter" if smart_any else None,
            "wear_percent": wear,
            "temperature_c": temp,
            "power_on_hours": power_hours,
            "read_errors_total": _int(rel.get("ReadErrorsTotal")),
            "read_errors_uncorrected": _int(rel.get("ReadErrorsUncorrected")),
            "write_errors_total": _int(rel.get("WriteErrorsTotal")),
            "write_errors_uncorrected": _int(rel.get("WriteErrorsUncorrected")),
            "start_stop_cycles": _int(rel.get("StartStopCycles")),
            "failure_predict": fail_predict,
        }
        if not smart_any:
            wear_unavailable.append(name)

        disk_size = _int(disk.get("Size"))
        disk_parts = _as_list(disk.get("Partitions"))
        valid_parts = [p for p in disk_parts if p.get("DriveLetter")]
        if not valid_parts and disk_parts and any(p.get("Size") for p in disk_parts):
            valid_parts = disk_parts[:1]

        entries = valid_parts or [{"DriveLetter": None, "FileSystem": None, "Size": disk_size, "SizeRemaining": None}]
        for partition in entries:
            letter_raw = _clean(partition.get("DriveLetter"))
            letter = f"{letter_raw.upper()}:" if letter_raw else None
            mount = _mount_for_letter(letter)
            if letter and mount and mount[0] not in part_by_letter:
                mount = None
            if mount is None and letter:
                # Still allow a real Windows drive letter path (e.g. C:\).
                mount = f"{letter[0]}:\\"
            fs = _clean(partition.get("FileSystem"))
            psutil_part = part_by_letter.get(letter[0]) if letter else None
            if psutil_part and psutil_part.fstype:
                fs = psutil_part.fstype
            capacity = _int(partition.get("Size")) or disk_size
            usage = None
            if mount:
                try:
                    u = psutil.disk_usage(mount)
                    usage = {"total": u.total, "used": u.used, "free": u.free, "percent": u.percent}
                except Exception:
                    usage = None
            if letter:
                represented_letters.add(letter[0])
            drives.append({
                "index": _int(disk.get("DeviceId")),
                "letter": letter,
                "mountpoint": mount,
                "model": name,
                "serial": _clean(disk.get("SerialNumber")),
                "firmware": _clean(disk.get("FirmwareVersion")),
                "media_type": media,
                "media_type_raw": media_raw if media_raw != "UNSPECIFIED" else None,
                "bus_type": bus,
                "filesystem": fs or "Unavailable",
                "capacity_bytes": capacity,
                "disk_size_bytes": disk_size,
                "health_status": _clean(disk.get("HealthStatus")) or "Unknown",
                "operational_status": [str(s) for s in _as_list(disk.get("OperationalStatus"))],
                "smart": smart,
                "usage": usage,
            })

    # Add any logical drives that Windows Storage did not enumerate.
    for part in parts:
        mp = part.mountpoint or ""
        if os.name == "nt" and len(mp) >= 2 and mp[1] == ":":
            letter = mp[0].upper()
            if letter in represented_letters:
                continue
            try:
                u = psutil.disk_usage(mp)
            except Exception:
                continue
            drives.append({
                "index": None, "letter": f"{letter}:", "mountpoint": mp, "model": part.device or f"Drive {letter}:",
                "serial": None, "firmware": None, "media_type": "Unknown", "media_type_raw": None,
                "bus_type": "Unknown", "filesystem": part.fstype or "Unavailable", "capacity_bytes": u.total,
                "disk_size_bytes": u.total, "health_status": "Unknown", "operational_status": [],
                "smart": {"available": False, "source": None, "wear_percent": None, "temperature_c": None,
                          "power_on_hours": None, "read_errors_total": None, "read_errors_uncorrected": None,
                          "write_errors_total": None, "write_errors_uncorrected": None, "start_stop_cycles": None,
                          "failure_predict": None},
                "usage": {"total": u.total, "used": u.used, "free": u.free, "percent": u.percent},
            })

    if wear_unavailable:
        limitations.append(
            "Drive wear / SMART reliability counters were not available for: " + ", ".join(wear_unavailable)
            + ". Windows Storage health status is still reported when present."
        )
    return {"available": bool(drives), "drives": drives, "io_source": "psutil system-wide disk counters"}


def _build_battery(batteries: list[dict[str, Any]], system_memory: dict[str, Any] | None, limitations: list[str]) -> dict[str, Any]:
    wmi = _as_list(batteries)
    report = read_battery_report()
    wmi_caps = run_ps_json(BATTERY_WMI_SCRIPT, timeout=15) or {}
    sensors = None
    try:
        sensors = psutil.sensors_battery()
    except Exception:
        sensors = None

    present = bool(wmi) or bool(report) or sensors is not None
    if not present:
        return {"available": False, "present": False, "manufacturer": None, "name": None, "chemistry": None,
                "design_capacity_mwh": None, "full_charge_capacity_mwh": None, "cycle_count": None,
                "capacity_source": None, "note": "No battery detected on this system."}

    design = _num(report.get("design_capacity_mwh")) or _num(wmi_caps.get("DesignedCapacity"))
    full = _num(report.get("full_charge_capacity_mwh")) or _num(wmi_caps.get("FullChargedCapacity"))
    cycles = _int(report.get("cycle_count")) or _int(wmi_caps.get("CycleCount"))
    if cycles is not None and cycles <= 0:
        cycles = None
    if design is not None and design <= 0:
        design = None
    if full is not None and full <= 0:
        full = None
    first_wmi = wmi[0] if wmi else {}
    manufacturer = _clean(report.get("manufacturer")) or _clean(first_wmi.get("Manufacturer"))
    if manufacturer and manufacturer.lower() == "notebook":
        manufacturer = "Notebook (reported by firmware)"
    chemistry = _clean(report.get("chemistry")) or None
    health = round((full / design) * 100.0, 1) if design and full else None
    sources = []
    if report:
        sources.append("powercfg battery report")
    if wmi_caps:
        sources.append("root\\wmi battery classes")
    if not design or not full:
        limitations.append("Battery design capacity or full-charge capacity was not exposed; battery health cannot be estimated.")
    return {
        "available": True,
        "present": True,
        "name": _clean(report.get("id")) or _clean(first_wmi.get("Name")),
        "manufacturer": manufacturer,
        "chemistry": chemistry,
        "design_capacity_mwh": int(design) if design else None,
        "full_charge_capacity_mwh": int(full) if full else None,
        "current_charge_percent": _int(first_wmi.get("EstimatedChargeRemaining")),
        "design_voltage_mv": _int(first_wmi.get("DesignVoltage")),
        "cycle_count": cycles,
        "health_percent": health,
        "wear_percent": round(max(0.0, 100.0 - health), 1) if health is not None else None,
        "capacity_source": ", ".join(sources) if sources else None,
        "note": None if health is not None else "Battery detected, but capacity data is incomplete.",
    }


def read_thermal() -> dict[str, Any]:
    """Read only real thermal sensors exposed by firmware or monitoring drivers."""
    data = run_ps_json(THERMAL_SCRIPT, timeout=15) or {}
    temperatures: list[dict[str, Any]] = []
    sources: list[str] = []
    for zone in _as_list(data.get("Zones")):
        value = _num(zone.get("TempC"))
        if value is None or value < -40 or value > 150:
            continue
        temperatures.append({"label": "ACPI thermal zone", "kind": "system", "value_c": round(value, 1), "source": "MSAcpi_ThermalZoneTemperature"})
        if "ACPI" not in sources:
            sources.append("ACPI")
    for sensor in _as_list(data.get("HardwareSensors")):
        value = _num(sensor.get("TempC"))
        name = _clean(sensor.get("Name")) or "Temperature sensor"
        if value is None or value < -40 or value > 150:
            continue
        lowered = name.lower()
        if "gpu" in lowered:
            kind = "gpu"
        elif any(word in lowered for word in ("cpu", "core", "package", "tctl", "tdie")):
            kind = "cpu"
        else:
            kind = "system"
        ns = _clean(sensor.get("Namespace")) or "hardware monitoring"
        temperatures.append({"label": name, "kind": kind, "value_c": round(value, 1), "source": ns})
        if ns not in sources:
            sources.append(ns)
    fans: list[dict[str, Any]] = []
    for fan in _as_list(data.get("Fans")):
        speed = _num(fan.get("Speed"))
        if speed is None or speed <= 0:
            continue
        fans.append({"name": _clean(fan.get("Name")) or "System fan", "speed_rpm": int(speed), "source": "Win32_Fan"})
        if "Win32_Fan" not in sources:
            sources.append("Win32_Fan")
    return {"temperatures": temperatures, "fans": fans, "sources": sources, "read_at": _iso_now()}


def _collect_network_io() -> dict[str, Any]:
    try:
        return psutil.net_io_counters()
    except Exception:
        return None


class HardwareDetector:
    """Collect static hardware identification with Windows CIM / PowerShell."""

    def detect_all(self) -> dict[str, Any]:
        limitations: list[str] = []
        system_raw = run_ps_json(SYSTEM_SCRIPT, timeout=45) or {}
        storage_raw = run_ps_json(STORAGE_SCRIPT, timeout=35) or {}
        thermal = read_thermal()
        nvidia = query_nvidia()

        cs = system_raw.get("ComputerSystem") or {}
        os_info = system_raw.get("OperatingSystem") or {}
        board = system_raw.get("BaseBoard") or {}
        bios = system_raw.get("Bios") or {}
        processors = _as_list(system_raw.get("Processors"))
        computers = system_raw.get("VideoControllers")
        vcontrollers = _as_list(computers)

        cpu = _build_cpu(processors)
        memory = _build_memory(system_raw)
        system_memory_total = memory.get("total_bytes")
        gpu = _build_gpu(vcontrollers, system_memory_total, nvidia)
        network = _build_network(_as_list(system_raw.get("NetworkAdapters")))
        storage = _build_storage(storage_raw, limitations)
        battery = _build_battery(_as_list(system_raw.get("Batteries")), memory, limitations)

        chassis_types = [int(c) for c in (_as_list(system_raw.get("ChassisTypes"))) if str(c).isdigit()]
        device_type = "Unknown"
        if any(c in LAPTOP_CHASSIS for c in chassis_types):
            device_type = "Laptop"
        elif any(c in DESKTOP_CHASSIS for c in chassis_types):
            device_type = "Desktop"
        elif battery.get("available"):
            device_type = "Laptop (inferred from battery presence)"
        elif cs:
            device_type = "Computer"

        temperatures = thermal.get("temperatures", [])
        fans = thermal.get("fans", [])
        cpu_temps = [t for t in temperatures if t["kind"] == "cpu"]
        gpu_temp_available = any((g.get("temperature_c") is not None) for g in nvidia.get("gpus", [])) if nvidia.get("available") else any(t["kind"] == "gpu" for t in temperatures)
        if not cpu_temps:
            limitations.append("CPU temperature was not exposed to NEXUS (the ACPI thermal zone was unavailable or access was denied).")
        if not fans:
            limitations.append("Fan speed is not exposed by the system firmware to Windows.")
        if not gpu.get("available"):
            limitations.append("No graphics adapter was reported by Windows.")
        if memory.get("module_count", 0) == 0:
            limitations.append("Memory module details were not exposed; only total memory capacity is available.")
        if not cpu.get("l3_cache_kb"):
            limitations.append("CPU L3 cache size was not reported by the firmware.")
        if not nvidia.get("available") and gpu.get("available"):
            limitations.append("GPU utilization and GPU temperature require nvidia-smi or supported Windows GPU performance counters; these metrics may be unavailable.")

        chipset_hints = [str(x) for x in _as_list(system_raw.get("ChipsetHints")) if x]
        cooling = {
            "available": bool(temperatures or fans or gpu_temp_available),
            "temperatures": temperatures,
            "fans": fans,
            "sources": thermal.get("sources", []),
            "cpu_temperature_available": bool(cpu_temps),
            "gpu_temperature_available": bool(gpu_temp_available),
            "fan_speed_available": bool(fans),
        }

        hostname = socket.gethostname()
        boot_iso = None
        try:
            boot_iso = datetime.fromtimestamp(psutil.boot_time(), tz=timezone.utc).isoformat()
        except Exception:
            pass

        inventory = {
            "generated_at": _iso_now(),
            "schema_version": 1,
            "source": "NEXUS Desktop Agent on Windows (CIM / PowerShell / psutil / nvidia-smi)",
            "system": {
                "hostname": hostname,
                "manufacturer": _clean(cs.get("Manufacturer")),
                "model": _clean(cs.get("Model")),
                "device_type": device_type,
                "chassis_types": chassis_types,
                "os_name": _clean(os_info.get("Caption")),
                "os_version": _clean(os_info.get("Version")),
                "os_build": _clean(os_info.get("BuildNumber")),
                "os_architecture": _clean(os_info.get("OSArchitecture")),
                "system_type": _clean(cs.get("SystemType")),
                "last_boot": boot_iso,
            },
            "cpu": cpu,
            "memory": memory,
            "gpu": gpu,
            "storage": storage,
            "motherboard": {
                "available": bool(board),
                "manufacturer": _clean(board.get("Manufacturer")),
                "model": _clean(board.get("Product")),
                "version": _clean(board.get("Version")),
                "bios_vendor": _clean(bios.get("Manufacturer")),
                "bios_version": _clean(bios.get("SMBIOSBIOSVersion")) or _clean(bios.get("Version")),
                "bios_date": _clean(bios.get("ReleaseDate")),
                "chipset": ", ".join(chipset_hints[:2]) if chipset_hints else None,
                "chipset_source": "CIM PnP device names (partial identification)" if chipset_hints else None,
            },
            "battery": battery,
            "cooling": cooling,
            "network": network,
            "nvidia": nvidia,
            "limitations": limitations,
        }
        return inventory
