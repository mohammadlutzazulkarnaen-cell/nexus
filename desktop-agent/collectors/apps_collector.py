"""Discover installed Start Menu applications (local only)."""
from __future__ import annotations

import hashlib
import os
import re
from typing import Any

from hardware_detection.powershell import run_ps_json
from hardware_detection.ps_scripts import APPS_SCRIPT

SKIP_PATTERNS = re.compile(
    r"(uninstall|unins\d*|readme|help|release notes|license|documentation|repair|modify|remove|website|homepage|feedback|about\b)",
    re.IGNORECASE,
)
ALLOWED_TARGETS = {".exe", ".com", ".msc"}


class AppCollector:
    def __init__(self) -> None:
        self._cache: list[dict[str, Any]] = []
        self._by_id: dict[str, dict[str, Any]] = {}
        self.loaded_at: float = 0.0

    def refresh(self) -> list[dict[str, Any]]:
        raw = run_ps_json(APPS_SCRIPT, timeout=40) or {}
        items = raw.get("Apps")
        if not isinstance(items, list):
            items = [items] if items else []
        seen_names: set[str] = set()
        seen_targets: set[str] = set()
        apps: list[dict[str, Any]] = []
        for item in items:
            name = re.sub(r"\s+", " ", str(item.get("Name") or "")).strip()
            target = str(item.get("Target") or "").strip()
            shortcut = str(item.get("Shortcut") or "").strip()
            args = str(item.get("Arguments") or "").strip()
            if not name or not target or not shortcut:
                continue
            if SKIP_PATTERNS.search(name):
                continue
            ext = os.path.splitext(target)[1].lower()
            if ext not in ALLOWED_TARGETS:
                continue
            if not os.path.isfile(target) and ext != ".msc":
                continue
            key = name.lower()
            target_key = target.lower()
            if key in seen_names or target_key in seen_targets:
                continue
            if not os.path.isfile(shortcut):
                continue
            seen_names.add(key)
            seen_targets.add(target_key)
            app_id = hashlib.sha1(shortcut.lower().encode("utf-8", errors="replace")).hexdigest()[:12]
            apps.append({
                "id": app_id,
                "name": name,
                "target": target,
                "args": args,
                "shortcut": shortcut,
                "source": "Start Menu",
            })
        apps.sort(key=lambda a: a["name"].lower())
        self._cache = apps
        self._by_id = {a["id"]: a for a in apps}
        import time
        self.loaded_at = time.time()
        return apps

    def list(self) -> list[dict[str, Any]]:
        if not self._cache:
            self.refresh()
        return self._cache

    def get(self, app_id: str) -> dict[str, Any] | None:
        if not self._cache:
            self.refresh()
        return self._by_id.get(str(app_id))
