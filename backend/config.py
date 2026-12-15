"""Backend configuration and defaults for NEXUS."""
from __future__ import annotations

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = BACKEND_DIR / "data"
DB_PATH = DATA_DIR / "nexus.db"
TOKEN_FILE = ROOT_DIR / ".nexus_token"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

HOST = "127.0.0.1"
PORT = 8000
AGENT_WS_URL = "ws://127.0.0.1:8765/ws"
BACKEND_VERSION = "1.0.0"

DEFAULT_SETTINGS: dict = {
    "theme": "nexus",
    "quality": "high",
    "animation_intensity": "medium",
    "refresh_rate_ms": 1000,
    "notifications": True,
    "notifications_critical_only": False,
    "auto_connect": True,
    "performance_mode": False,
    "workload_profile": "balanced",
    "report_owner": "",
    "history_retention_points": 3600,
}

SETTING_CHOICES = {
    "theme": ["nexus", "midnight", "contrast"],
    "quality": ["high", "medium", "low"],
    "animation_intensity": ["low", "medium", "high"],
    "refresh_rate_ms": [500, 1000, 2000, 5000],
    "workload_profile": ["relaxed", "balanced", "strict"],
    "history_retention_points": [600, 1800, 3600, 7200, 14400],
}

ACTION_ALLOWLIST = {
    "lock", "sleep", "restart", "shutdown",
    "open_explorer", "open_settings", "open_task_manager",
}
DISRUPTIVE_ACTIONS = {"lock", "sleep", "restart", "shutdown"}

LOG_CATEGORIES = {
    "agent", "monitoring", "hardware", "warning", "control",
    "process", "launcher", "config", "security", "system", "report",
}
LOG_SEVERITIES = {"info", "success", "warning", "error"}
