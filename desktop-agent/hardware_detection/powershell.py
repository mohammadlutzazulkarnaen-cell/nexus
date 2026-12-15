"""Small helpers to run Windows PowerShell / CIM queries safely."""
from __future__ import annotations

import base64
import json
import os
import subprocess
from typing import Any

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def run_ps(script: str, timeout: int = 35) -> str:
    """Run an inline PowerShell script without a window and return stdout."""
    if os.name != "nt":
        raise RuntimeError("This collector needs Windows PowerShell.")

    prefix = (
        "$ErrorActionPreference='SilentlyContinue';"
        "$ProgressPreference='SilentlyContinue';"
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;"
    )
    encoded = base64.b64encode((prefix + script).encode("utf-16-le")).decode("ascii")
    completed = subprocess.run(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-EncodedCommand",
            encoded,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=CREATE_NO_WINDOW,
    )
    return (completed.stdout or "").strip()


def run_ps_json(script: str, timeout: int = 35) -> Any:
    """Run a PowerShell script that prints JSON and parse its output."""
    raw = run_ps(script, timeout=timeout)
    if not raw:
        return None
    raw = raw.lstrip("\ufeff")
    starts = [idx for idx in (raw.find("{"), raw.find("[")) if idx >= 0]
    if not starts:
        return None
    start = min(starts)
    try:
        value, _ = json.JSONDecoder().raw_decode(raw[start:])
        return value
    except json.JSONDecodeError:
        return None
