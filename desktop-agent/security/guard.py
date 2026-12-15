"""Security guard for protected Windows processes and local tokens."""
from __future__ import annotations

import os
import secrets
from typing import Any

from config.settings import TOKEN_FILE

# Critical Windows processes that must never be terminated from NEXUS.
PROTECTED_NAMES = {
    "system",
    "system idle process",
    "registry",
    "memory compression",
    "secure system",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "lsaiso.exe",
    "lsm.exe",
    "svchost.exe",
    "dwm.exe",
    "fontdrvhost.exe",
    "spoolsv.exe",
    "sihost.exe",
    "ctfmon.exe",
    "taskhostw.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "searchhost.exe",
    "explorer.exe",
    "msmpeng.exe",
    "securityhealthservice.exe",
    "nissrv.exe",
    "wudfhost.exe",
    "winlogon.exe",
    "audiodg.exe",
    "powershell.exe",  # protects the agent's own PowerShell helpers
}

PROTECTED_PIDS = {0, 4}


def load_or_create_token() -> str:
    """Return the shared local token. Create it on first run."""
    env_token = os.environ.get("NEXUS_TOKEN", "").strip()
    if env_token:
        return env_token

    if TOKEN_FILE.exists():
        token = TOKEN_FILE.read_text(encoding="utf-8").strip()
        if token:
            return token

    token = secrets.token_urlsafe(32)
    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    try:
        with TOKEN_FILE.open("x", encoding="utf-8") as handle:
            handle.write(token)
        try:
            os.chmod(TOKEN_FILE, 0o600)
        except OSError:
            pass
        return token
    except FileExistsError:
        return TOKEN_FILE.read_text(encoding="utf-8").strip()


def protection_reason(pid: int, name: str, own_pid: int | None = None) -> str | None:
    """Return a reason when a process is protected, otherwise None."""
    if own_pid is None:
        own_pid = os.getpid()
    if pid in PROTECTED_PIDS or pid <= 4:
        return "Core Windows kernel or system process"
    if pid == own_pid:
        return "NEXUS Desktop Agent process"
    if pid == os.getppid():
        return "Parent process of the NEXUS Desktop Agent"
    lowered = (name or "").strip().lower()
    if lowered in PROTECTED_NAMES:
        return "Critical Windows or shell process protected by NEXUS"
    if lowered.startswith("unifiedpushservice") or lowered == "wmiapsrv.exe":
        return "Windows service process"
    return None


def validate_pid(pid: Any) -> int:
    if isinstance(pid, bool) or not isinstance(pid, (int, float, str)):
        raise ValueError("Process ID must be a whole number")
    try:
        value = int(pid)
    except (TypeError, ValueError) as exc:
        raise ValueError("Process ID must be a whole number") from exc
    if value != pid and str(value) != str(pid):
        raise ValueError("Process ID must be a whole number")
    if value <= 0 or value > 2**31 - 1:
        raise ValueError("Process ID is out of range")
    return value
