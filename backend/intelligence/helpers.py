"""Shared helpers for the local rule-based analysis engine."""
from __future__ import annotations

from typing import Any

STATUS_ORDER = ["EXCELLENT", "GOOD", "FAIR", "CAUTION", "CRITICAL"]
STATUS_RANK = {name: idx for idx, name in enumerate(STATUS_ORDER)}
RATING_ORDER = ["READY", "GOOD", "MODERATE", "LIMITED"]


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def num(value: Any, default: float | None = None) -> float | None:
    if value is None or isinstance(value, bool):
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def status_from_score(score: float | None) -> str:
    if score is None:
        return "UNKNOWN"
    if score >= 85:
        return "EXCELLENT"
    if score >= 70:
        return "GOOD"
    if score >= 50:
        return "FAIR"
    if score >= 35:
        return "CAUTION"
    return "CRITICAL"


def status_at_least(status: str, floor: str) -> str:
    """Return the worse of two statuses (CRITICAL is worst)."""
    if status == "UNKNOWN":
        return floor
    return status if STATUS_RANK.get(status, 1) >= STATUS_RANK.get(floor, 0) else floor


def cap_status(status: str, ceiling: str) -> str:
    """Limit how good a status may be: the result is never better than ceiling."""
    if status == "UNKNOWN":
        return status
    return status if STATUS_RANK.get(status, 1) >= STATUS_RANK.get(ceiling, 0) else ceiling


def fmt_bytes(value: Any, digits: int = 1) -> str:
    number = num(value)
    if number is None:
        return "Unavailable"
    size = float(number)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(size) < 1024 or unit == "TB":
            if unit == "B":
                return f"{int(size)} {unit}"
            return f"{size:.{digits}f} {unit}"
        size /= 1024.0
    return f"{size:.1f} TB"


def fmt_number(value: Any, digits: int = 1, unit: str = "") -> str:
    number = num(value)
    if number is None:
        return "Unavailable"
    text = f"{number:,.{digits}f}" + (f" {unit}" if unit else "")
    return text


def fmt_rate(value: Any) -> str:
    number = num(value)
    if number is None:
        return "Unavailable"
    if number >= 1024 * 1024:
        return f"{number / (1024 * 1024):.1f} MB/s"
    if number >= 1024:
        return f"{number / 1024:.1f} KB/s"
    return f"{number:.0f} B/s"


def ev(kind: str, text: str) -> dict[str, str]:
    return {"type": kind, "text": text}


def measured(text: str) -> dict[str, str]:
    return ev("measured", text)


def estimated(text: str) -> dict[str, str]:
    return ev("estimated", text)


def unavailable(text: str) -> dict[str, str]:
    return ev("unavailable", text)


def reference(text: str) -> dict[str, str]:
    return ev("reference", text)


def evidence_texts(evidence: list[dict[str, str]], kind: str | None = None) -> list[str]:
    return [item["text"] for item in evidence if kind is None or item.get("type") == kind]


def values(history: list[dict[str, Any]], key: str) -> list[float]:
    out: list[float] = []
    for row in history:
        value = num(row.get(key))
        if value is not None:
            out.append(value)
    return out


def history_stats(history: list[dict[str, Any]], key: str) -> dict[str, Any]:
    vals = values(history, key)
    if not vals:
        return {"count": 0, "avg": None, "peak": None, "min": None, "latest": None}
    return {
        "count": len(vals),
        "avg": round(sum(vals) / len(vals), 1),
        "peak": round(max(vals), 1),
        "min": round(min(vals), 1),
        "latest": round(vals[-1], 1),
    }


def tier_from_score(score: float | None) -> str:
    if score is None:
        return "UNKNOWN"
    if score >= 0.85:
        return "READY"
    if score >= 0.62:
        return "GOOD"
    if score >= 0.38:
        return "MODERATE"
    return "LIMITED"


def split_sentences(items: list[str], limit: int = 4) -> list[str]:
    cleaned: list[str] = []
    for item in items:
        text = (item or "").strip()
        if text and text not in cleaned:
            cleaned.append(text)
    return cleaned[:limit]
