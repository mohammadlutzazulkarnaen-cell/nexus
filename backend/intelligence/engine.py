"""Orchestrator for the local NEXUS analysis engine."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .bottleneck import detect_bottlenecks
from .components import build_components
from .health import assess_health
from .insights import build_insights
from .longevity import estimate_longevity
from .readiness import evaluate_readiness


def build_analysis(inventory: dict[str, Any] | None, telemetry: dict[str, Any] | None,
                   history: list[dict[str, Any]], settings: dict[str, Any]) -> dict[str, Any]:
    inv = inventory or {}
    health = assess_health(inv, telemetry, history)
    longevity = estimate_longevity(inv, telemetry, health)
    bottlenecks = detect_bottlenecks(inv, telemetry, history)
    profile = settings.get("workload_profile", "balanced")
    readiness = evaluate_readiness(inv, telemetry, profile)
    components = build_components(inv, telemetry, health, longevity, bottlenecks)
    insights = build_insights(inv, telemetry, history, health, bottlenecks, readiness)
    overall = health.get("overall") or {}
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "history_samples": len(history),
        "telemetry_available": telemetry is not None,
        "overall_summary": overall.get("summary") or "System analysis is not available.",
        "health": health,
        "longevity": longevity,
        "bottlenecks": bottlenecks,
        "readiness": readiness,
        "components": components,
        "insights": insights,
        "engine": "NEXUS local rule-based analysis engine (deterministic, offline, no cloud AI).",
    }
