"""Shared local token helper for backend <-> Desktop Agent authentication."""
from __future__ import annotations

import os
import secrets

from config import TOKEN_FILE


def load_or_create_token() -> str:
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
