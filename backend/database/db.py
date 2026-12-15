"""Local SQLite persistence for NEXUS. No cloud database is used."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import DEFAULT_SETTINGS

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    iso TEXT NOT NULL,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT
);
CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts DESC);
CREATE INDEX IF NOT EXISTS idx_logs_category ON logs(category);
CREATE TABLE IF NOT EXISTS metrics_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    cpu REAL, ram REAL, gpu REAL,
    disk_read REAL, disk_write REAL,
    net_down REAL, net_up REAL,
    cpu_temp REAL, gpu_temp REAL, cpu_freq REAL
);
CREATE INDEX IF NOT EXISTS idx_history_ts ON metrics_history(ts DESC);
CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    generated_at TEXT,
    payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shortcuts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    target TEXT NOT NULL,
    args TEXT NOT NULL DEFAULT '',
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    generated_at TEXT NOT NULL,
    title TEXT NOT NULL,
    overall_status TEXT,
    conclusion TEXT,
    payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    severity TEXT NOT NULL,
    category TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    evidence TEXT,
    recommendation TEXT,
    first_seen REAL NOT NULL,
    last_seen REAL NOT NULL,
    resolved_at REAL,
    active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON alerts(active, last_seen DESC);
"""


def iso_from_ts(ts: float | None = None) -> str:
    return datetime.fromtimestamp(ts if ts is not None else time.time(), tz=timezone.utc).isoformat()


def _json_loads(value: str | None, fallback: Any = None) -> Any:
    if not value:
        return fallback
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return fallback


class Database:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.executescript(SCHEMA)
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # ---------------- Settings ----------------
    def get_all_settings(self) -> dict[str, Any]:
        settings = dict(DEFAULT_SETTINGS)
        with self._lock:
            for row in self._conn.execute("SELECT key, value FROM settings"):
                if row["key"] in settings:
                    settings[row["key"]] = _json_loads(row["value"], settings[row["key"]])
        return settings

    def set_setting(self, key: str, value: Any) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                (key, json.dumps(value), time.time()),
            )
            self._conn.commit()

    def replace_settings(self, values: dict[str, Any]) -> None:
        with self._lock:
            for key, value in values.items():
                self._conn.execute(
                    "INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                    (key, json.dumps(value), time.time()),
                )
            self._conn.commit()

    def reset_settings(self) -> dict[str, Any]:
        self.replace_settings(DEFAULT_SETTINGS)
        return self.get_all_settings()

    # ---------------- Logs ----------------
    def add_log(self, category: str, severity: str, message: str, details: Any = None, ts: float | None = None) -> dict[str, Any]:
        ts = time.time() if ts is None else ts
        iso = iso_from_ts(ts)
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO logs(ts, iso, category, severity, message, details) VALUES (?, ?, ?, ?, ?, ?)",
                (ts, iso, category, severity, message[:1000], json.dumps(details) if details is not None else None),
            )
            self._conn.commit()
            log_id = cur.lastrowid
        return {"id": log_id, "ts": ts, "iso": iso, "category": category, "severity": severity, "message": message[:1000], "details": details}

    def get_logs(self, limit: int = 200, category: str | None = None, severity: str | None = None, search: str | None = None) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 1000))
        clauses: list[str] = []
        params: list[Any] = []
        if category:
            clauses.append("category = ?")
            params.append(category)
        if severity:
            clauses.append("severity = ?")
            params.append(severity)
        if search:
            clauses.append("(message LIKE ? OR category LIKE ? OR details LIKE ?)")
            like = f"%{search[:120]}%"
            params.extend([like, like, like])
        where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT id, ts, iso, category, severity, message, details FROM logs{where} ORDER BY ts DESC, id DESC LIMIT ?",
                params,
            ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item["details"] = _json_loads(item.get("details"), None)
            result.append(item)
        return result

    def clear_logs(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM logs")
            self._conn.commit()

    def prune_logs(self, keep: int = 5000) -> None:
        with self._lock:
            self._conn.execute(
                "DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY ts DESC, id DESC LIMIT ?)", (keep,)
            )
            self._conn.commit()

    # ---------------- Metrics history ----------------
    _METRIC_COLS = ("ts", "cpu", "ram", "gpu", "disk_read", "disk_write", "net_down", "net_up", "cpu_temp", "gpu_temp", "cpu_freq")

    def add_metric(self, row: dict[str, Any]) -> None:
        values = [row.get(col) for col in self._METRIC_COLS]
        with self._lock:
            self._conn.execute(
                "INSERT INTO metrics_history(ts, cpu, ram, gpu, disk_read, disk_write, net_down, net_up, cpu_temp, gpu_temp, cpu_freq) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                values,
            )
            self._conn.commit()

    def get_history(self, limit: int = 3600) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 20000))
        with self._lock:
            rows = self._conn.execute(
                f"SELECT {', '.join(self._METRIC_COLS)} FROM metrics_history ORDER BY ts DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        items = [dict(row) for row in rows]
        items.reverse()
        return items

    def prune_history(self, max_points: int) -> None:
        max_points = max(100, int(max_points))
        with self._lock:
            self._conn.execute(
                "DELETE FROM metrics_history WHERE id NOT IN (SELECT id FROM metrics_history ORDER BY ts DESC, id DESC LIMIT ?)",
                (max_points,),
            )
            self._conn.commit()

    def clear_history(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM metrics_history")
            self._conn.commit()

    # ---------------- Snapshots ----------------
    def add_snapshot(self, payload: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO snapshots(ts, generated_at, payload) VALUES (?, ?, ?)",
                (time.time(), payload.get("generated_at"), json.dumps(payload)),
            )
            self._conn.execute(
                "DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY ts DESC LIMIT 15)"
            )
            self._conn.commit()

    def get_latest_snapshot(self) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT ts, generated_at, payload FROM snapshots ORDER BY ts DESC LIMIT 1").fetchone()
        if not row:
            return None
        return {"ts": row["ts"], "generated_at": row["generated_at"], "payload": _json_loads(row["payload"], {})}

    # ---------------- Launcher shortcuts ----------------
    def list_shortcuts(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT id, name, target, args, created_at FROM shortcuts ORDER BY created_at DESC").fetchall()
        return [dict(row) for row in rows]

    def add_shortcut(self, name: str, target: str, args: str = "") -> dict[str, Any]:
        created = time.time()
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO shortcuts(name, target, args, created_at) VALUES (?, ?, ?, ?)", (name, target, args, created)
            )
            self._conn.commit()
            return {"id": cur.lastrowid, "name": name, "target": target, "args": args, "created_at": created}

    def get_shortcut(self, shortcut_id: int) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT id, name, target, args, created_at FROM shortcuts WHERE id = ?", (shortcut_id,)).fetchone()
        return dict(row) if row else None

    def delete_shortcut(self, shortcut_id: int) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM shortcuts WHERE id = ?", (shortcut_id,))
            self._conn.commit()
            return cur.rowcount > 0

    # ---------------- Reports ----------------
    def add_report(self, report: dict[str, Any]) -> int:
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO reports(ts, generated_at, title, overall_status, conclusion, payload) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    time.time(), report.get("generated_at") or iso_from_ts(), report.get("title") or "My Laptop Future Report",
                    (report.get("overall_condition") or {}).get("status"), report.get("conclusion"), json.dumps(report),
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_reports(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, ts, generated_at, title, overall_status, conclusion FROM reports ORDER BY ts DESC LIMIT ?",
                (max(1, min(int(limit), 100)),),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_report(self, report_id: int) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT payload FROM reports WHERE id = ?", (report_id,)).fetchone()
        return _json_loads(row["payload"], None) if row else None

    def clear_reports(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM reports")
            self._conn.commit()

    # ---------------- Alerts ----------------
    @staticmethod
    def _alert_row(row: sqlite3.Row) -> dict[str, Any]:
        item = dict(row)
        item["evidence"] = _json_loads(item.get("evidence"), [])
        item["active"] = bool(item.get("active"))
        return item

    def sync_alerts(self, insights: list[dict[str, Any]]) -> dict[str, Any]:
        now = time.time()
        incoming = {item["key"]: item for item in insights if item.get("key")}
        activated: list[dict[str, Any]] = []
        resolved: list[dict[str, Any]] = []
        with self._lock:
            existing = {row["key"]: dict(row) for row in self._conn.execute("SELECT * FROM alerts")}
            for key, old in existing.items():
                if old["active"] and key not in incoming:
                    self._conn.execute("UPDATE alerts SET active = 0, resolved_at = ? WHERE key = ?", (now, key))
                    resolved.append({"key": key, "title": old["title"], "severity": old["severity"]})
            for key, item in incoming.items():
                old = existing.get(key)
                severity = item.get("severity", "info")
                category = item.get("category")
                title = item.get("title", key)
                message = item.get("message", "")
                evidence = json.dumps(item.get("evidence") or [])
                recommendation = item.get("recommendation")
                if old is None:
                    self._conn.execute(
                        "INSERT INTO alerts(key, severity, category, title, message, evidence, recommendation, first_seen, last_seen, resolved_at, active) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)",
                        (key, severity, category, title, message, evidence, recommendation, now, now),
                    )
                    activated.append({"key": key, "severity": severity, "title": title, "message": message})
                elif not old["active"]:
                    self._conn.execute(
                        "UPDATE alerts SET active = 1, first_seen = ?, last_seen = ?, resolved_at = NULL, severity = ?, message = ?, evidence = ?, recommendation = ?, title = ? WHERE key = ?",
                        (now, now, severity, message, evidence, recommendation, title, key),
                    )
                    activated.append({"key": key, "severity": severity, "title": title, "message": message})
                else:
                    self._conn.execute(
                        "UPDATE alerts SET last_seen = ?, severity = ?, message = ?, evidence = ?, recommendation = ?, title = ? WHERE key = ?",
                        (now, severity, message, evidence, recommendation, title, key),
                    )
            self._conn.commit()
        return {"activated": activated, "resolved": resolved, "changed": bool(activated or resolved), "alerts": self.get_alerts()}

    def get_alerts(self, limit: int = 200, include_resolved: bool = True) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 500))
        where = "" if include_resolved else "WHERE active = 1"
        order = "ORDER BY active DESC, CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 WHEN 'recommendation' THEN 2 ELSE 3 END, last_seen DESC"
        with self._lock:
            rows = self._conn.execute(f"SELECT * FROM alerts {where} {order} LIMIT ?", (limit,)).fetchall()
        return [self._alert_row(row) for row in rows]

    def clear_alerts(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM alerts")
            self._conn.commit()

    # ---------------- Data management ----------------
    def clear_launcher_preferences(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM settings WHERE key IN ('launcher_favorites', 'launcher_recent')")
            self._conn.execute("DELETE FROM shortcuts")
            self._conn.commit()

    def set_launcher_prefs(self, key: str, value: Any) -> None:
        self.set_setting(key, value)

    def get_launcher_prefs(self) -> dict[str, Any]:
        with self._lock:
            rows = self._conn.execute("SELECT key, value FROM settings WHERE key IN ('launcher_favorites', 'launcher_recent')").fetchall()
        data = {"launcher_favorites": [], "launcher_recent": []}
        for row in rows:
            data[row["key"]] = _json_loads(row["value"], [])
        return data

    def stats(self) -> dict[str, Any]:
        counts: dict[str, int] = {}
        with self._lock:
            for table in ("logs", "metrics_history", "snapshots", "shortcuts", "reports", "alerts"):
                counts[table] = int(self._conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()["c"])
        size = 0
        for suffix in ("", "-wal", "-shm"):
            candidate = Path(str(self.path) + suffix)
            if candidate.exists():
                size += candidate.stat().st_size
        return {"counts": counts, "db_size_bytes": size, "db_path": "backend/data/nexus.db"}
