"""Local configuration for the NEXUS Desktop Agent."""
from __future__ import annotations

import os
from pathlib import Path

AGENT_VERSION = "1.0.0"
NEXUS_ROOT = Path(__file__).resolve().parents[2]
TOKEN_FILE = NEXUS_ROOT / ".nexus_token"

HOST = "127.0.0.1"
PORT = 8765
DEFAULT_INTERVAL_MS = 1000
MIN_INTERVAL_MS = 500
MAX_INTERVAL_MS = 5000
THERMAL_CACHE_SECONDS = 10


def load_or_create_token() -> str:
    """Return the shared local token. Create it on first run."""
    env_token = os.environ.get("NEXUS_TOKEN", "").strip()
    if env_token:
        return env_token

    if TOKEN_FILE.exists():
        token = TOKEN_FILE.read_text(encoding="utf-8").strip()
        if token:
            return token

    import secrets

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
