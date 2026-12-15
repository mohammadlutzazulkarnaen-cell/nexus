"""Parse Windows `powercfg /batteryreport` XML for design and full-charge capacity."""
from __future__ import annotations

import os
import subprocess
import tempfile
import uuid
import xml.etree.ElementTree as ET
from typing import Any

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _child_text(node: ET.Element, tag: str) -> str | None:
    for child in node.iter():
        if child.tag.split("}")[-1].lower() == tag.lower():
            return (child.text or "").strip()
    return None


def _number(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def read_battery_report() -> dict[str, Any]:
    """Return battery capacity data from the Windows battery report. Empty on failure."""
    if os.name != "nt":
        return {}
    path = os.path.join(tempfile.gettempdir(), f"nexus-battery-{uuid.uuid4().hex}.xml")
    try:
        subprocess.run(
            ["powercfg", "/batteryreport", "/xml", "/output", path],
            capture_output=True,
            timeout=25,
            creationflags=CREATE_NO_WINDOW,
        )
        if not os.path.exists(path):
            return {}
        tree = ET.parse(path)
        root = tree.getroot()

        batteries: list[dict[str, Any]] = []
        for node in root.iter():
            if node.tag.split("}")[-1].lower() != "battery":
                continue
            design = _number(_child_text(node, "DesignCapacity"))
            full = _number(_child_text(node, "FullChargeCapacity"))
            if design is None and full is None:
                continue
            cycles = _number(_child_text(node, "CycleCount"))
            batteries.append(
                {
                    "id": _child_text(node, "Id"),
                    "manufacturer": _child_text(node, "Manufacturer"),
                    "chemistry": _child_text(node, "Chemistry"),
                    "design_capacity_mwh": design,
                    "full_charge_capacity_mwh": full,
                    "cycle_count": int(cycles) if cycles is not None and cycles > 0 else None,
                }
            )
        if not batteries:
            return {}
        # Prefer the first battery with both capacities.
        batteries.sort(key=lambda b: (b["design_capacity_mwh"] is None, b["full_charge_capacity_mwh"] is None))
        return batteries[0]
    except Exception:
        return {}
    finally:
        try:
            if os.path.exists(path):
                os.remove(path)
        except OSError:
            pass
