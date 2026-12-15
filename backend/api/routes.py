"""REST API for NEXUS. All state-changing routes validate input and log actions."""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from config import ACTION_ALLOWLIST, BACKEND_VERSION, DISRUPTIVE_ACTIONS, LOG_CATEGORIES, LOG_SEVERITIES
from intelligence.compare import compare_hardware
from reports.pdf import build_report_pdf
from websocket.agent_bridge import AgentError, AgentOffline
from .schemas import (
    CompareRequest,
    ControlRequest,
    DataClearRequest,
    FavoritesRequest,
    LaunchRequest,
    SettingsPatch,
    ShortcutRequest,
    TerminateRequest,
)

router = APIRouter(prefix="/api")

CONTROL_LABELS = {
    "lock": "Lock Windows", "sleep": "Sleep", "restart": "Restart Windows", "shutdown": "Shut down Windows",
    "open_explorer": "Open File Explorer", "open_settings": "Open Windows Settings", "open_task_manager": "Open Task Manager",
}


def rt(request: Request):
    return request.app.state.runtime


async def _agent_call(coro):
    try:
        return await coro
    except AgentOffline as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AgentError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/health")
async def health(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    return {"ok": True, "service": "nexus-backend", "version": BACKEND_VERSION, "agent_connected": runtime.agent.connected}


@router.get("/bootstrap")
async def bootstrap(request: Request) -> dict[str, Any]:
    return await rt(request).bootstrap_payload()


@router.get("/status")
async def status(request: Request) -> dict[str, Any]:
    return rt(request).status_payload()


@router.post("/agent/reconnect")
async def reconnect_agent(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    runtime.agent.request_reconnect()
    await runtime.emit_log("agent", "info", "Manual Desktop Agent reconnect requested")
    return {"ok": True, "message": "Reconnect requested. NEXUS will retry the Desktop Agent connection."}


@router.post("/hardware/refresh")
async def refresh_hardware(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if not runtime.agent.connected:
        raise HTTPException(status_code=503, detail="Desktop Agent is offline. Start the agent and try again.")
    try:
        await runtime.agent.refresh_hardware()
    except AgentOffline as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AgentError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    await runtime.recompute_analysis(broadcast=True, sync_alerts=True)
    inventory = runtime.inventory or {}
    await runtime.emit_log("hardware", "success", "Hardware detection refreshed", {
        "cpu": (inventory.get("cpu") or {}).get("model"), "memory_bytes": (inventory.get("memory") or {}).get("total_bytes"),
        "limitations": len(inventory.get("limitations") or []),
    })
    await runtime.hub.broadcast({"type": "hardware", "data": inventory})
    return {"ok": True, "inventory": inventory, "analysis": runtime.analysis}


@router.get("/history")
async def history(request: Request, limit: int = Query(default=180, ge=1, le=20000)) -> dict[str, Any]:
    rows = rt(request).history.recent(min(limit, 20000))
    return {"history": rows, "count": len(rows)}


@router.get("/analysis")
async def analysis(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if runtime.analysis is None:
        raise HTTPException(status_code=503, detail="No analysis is available yet. Start the Desktop Agent.")
    return runtime.analysis


@router.get("/processes")
async def processes(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    rows = await _agent_call(runtime.agent.get_processes())
    return {"processes": rows, "count": len(rows), "sampled_at": time.time()}


@router.post("/processes/terminate")
async def terminate_process(payload: TerminateRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required before terminating a process.")
    if not runtime.agent.connected:
        raise HTTPException(status_code=503, detail="Desktop Agent is offline. Start the agent and try again.")
    try:
        result = await runtime.agent.control("terminate_process", {"pid": payload.pid, "expected_name": payload.expected_name})
    except AgentOffline as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AgentError as exc:
        await runtime.emit_log("process", "warning", f"Process termination rejected for PID {payload.pid}", {"error": str(exc)})
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    name = result.get("name") or payload.expected_name or "process"
    await runtime.emit_log("process", "success", f"Process terminated: {name} (PID {payload.pid})", {"pid": payload.pid, "name": name})
    return {"ok": True, "message": result.get("message") or f"Process {name} terminated.", "pid": payload.pid, "name": name}


@router.post("/control")
async def system_control(payload: ControlRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    action = payload.action
    if action not in ACTION_ALLOWLIST:
        raise HTTPException(status_code=400, detail="Operation is not in the NEXUS allowlist.")
    if action in DISRUPTIVE_ACTIONS and not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required for this operation.")
    if not runtime.agent.connected:
        raise HTTPException(status_code=503, detail="Desktop Agent is offline. Start the agent and try again.")
    label = CONTROL_LABELS.get(action, action)
    try:
        result = await runtime.agent.control(action, {})
    except AgentOffline as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AgentError as exc:
        await runtime.emit_log("control", "error", f"Control operation failed: {label}", {"action": action, "error": str(exc), "confirmed": bool(payload.confirm)})
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    message = result.get("message") or f"{label} requested."
    await runtime.emit_log("control", "success", f"Control operation executed: {label}", {"action": action, "confirmed": bool(payload.confirm), "message": message})
    return {"ok": True, "action": action, "message": message}


# ---------------- Application Launcher ----------------
def _launcher_prefs(runtime: Any) -> tuple[list[str], list[dict[str, Any]]]:
    prefs = runtime.db.get_launcher_prefs()
    favorites = [f for f in (prefs.get("launcher_favorites") or []) if isinstance(f, str)]
    recent = [r for r in (prefs.get("launcher_recent") or []) if isinstance(r, dict)]
    return favorites, recent[:12]


def _add_recent(runtime: Any, key: str, name: str, source: str, extra: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    _, recent = _launcher_prefs(runtime)
    recent = [r for r in recent if r.get("key") != key]
    entry = {"key": key, "name": name, "source": source, "launched_at": time.time()}
    if extra:
        entry.update(extra)
    recent.insert(0, entry)
    recent = recent[:12]
    runtime.db.set_setting("launcher_recent", recent)
    return recent


@router.get("/apps")
async def list_apps(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if not runtime.agent.connected:
        raise HTTPException(status_code=503, detail="Desktop Agent is offline. Start the agent to discover installed applications.")
    apps = await _agent_call(runtime.agent.get_apps())
    favorites, _ = _launcher_prefs(runtime)
    favorite_set = set(favorites)
    safe_apps = []
    for app in apps:
        if not isinstance(app, dict) or not app.get("id"):
            continue
        safe_apps.append({
            "id": app["id"], "name": app.get("name") or "Application", "target": app.get("target"),
            "source": app.get("source") or "Start Menu", "favorite": app["id"] in favorite_set,
        })
    return {"apps": safe_apps, "count": len(safe_apps), "favorites": favorites}


@router.get("/launcher")
async def launcher_state(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    favorites, recent = _launcher_prefs(runtime)
    return {"shortcuts": runtime.db.list_shortcuts(), "favorites": favorites, "recent": recent}


@router.post("/launcher/shortcuts")
async def add_shortcut(payload: ShortcutRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    shortcut = runtime.db.add_shortcut(payload.name, payload.target, payload.args or "")
    await runtime.emit_log("launcher", "info", f"Custom shortcut added: {payload.name}", {"shortcut_id": shortcut["id"], "target": payload.target})
    return {"ok": True, "shortcut": shortcut}


@router.delete("/launcher/shortcuts/{shortcut_id}")
async def delete_shortcut(shortcut_id: int, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    existing = runtime.db.get_shortcut(shortcut_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Shortcut not found.")
    runtime.db.delete_shortcut(shortcut_id)
    await runtime.emit_log("launcher", "info", f"Custom shortcut removed: {existing['name']}", {"shortcut_id": shortcut_id})
    return {"ok": True, "shortcuts": runtime.db.list_shortcuts()}


@router.put("/launcher/favorites")
async def set_favorites(payload: FavoritesRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    runtime.db.set_setting("launcher_favorites", payload.favorites)
    await runtime.emit_log("config", "info", "Launcher favorites updated", {"count": len(payload.favorites)})
    return {"ok": True, "favorites": payload.favorites}


@router.post("/launcher/launch")
async def launch_item(payload: LaunchRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if not runtime.agent.connected:
        raise HTTPException(status_code=503, detail="Desktop Agent is offline. Start the agent and try again.")
    try:
        if payload.app_id is not None:
            result = await runtime.agent.control("launch_app", {"app_id": payload.app_id})
            app = result.get("app") or {}
            name = app.get("name") or "application"
            key = payload.app_id
            recent = _add_recent(runtime, key, name, "Start Menu", {"app_id": payload.app_id})
        else:
            shortcut = runtime.db.get_shortcut(int(payload.shortcut_id))
            if shortcut is None:
                raise HTTPException(status_code=404, detail="Shortcut not found.")
            result = await runtime.agent.control("launch_shortcut", {"target": shortcut["target"], "args": shortcut.get("args") or "", "name": shortcut["name"]})
            name = shortcut["name"]
            key = f"shortcut-{shortcut['id']}"
            recent = _add_recent(runtime, key, name, "Custom shortcut", {"shortcut_id": shortcut["id"]})
    except AgentOffline as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AgentError as exc:
        await runtime.emit_log("launcher", "warning", "Application launch rejected", {"error": str(exc)})
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    message = result.get("message") or f"Launched {name}."
    await runtime.emit_log("launcher", "success", f"Application launched: {name}", {"key": key})
    return {"ok": True, "message": message, "recent": recent}


# ---------------- Settings ----------------
@router.get("/settings")
async def get_settings(request: Request) -> dict[str, Any]:
    return rt(request).settings


@router.put("/settings")
async def update_settings(payload: SettingsPatch, request: Request) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True, exclude_none=True)
    settings = await rt(request).update_settings(patch)
    return {"ok": True, "settings": settings}


@router.post("/settings/reset")
async def reset_settings(request: Request) -> dict[str, Any]:
    settings = await rt(request).reset_settings()
    return {"ok": True, "settings": settings}


# ---------------- Logs and alerts ----------------
@router.get("/logs")
async def get_logs(request: Request, limit: int = Query(default=200, ge=1, le=1000), category: str | None = None,
                     severity: str | None = None, search: str | None = None) -> dict[str, Any]:
    runtime = rt(request)
    if category and category not in LOG_CATEGORIES:
        raise HTTPException(status_code=400, detail="Unknown log category")
    if severity and severity not in LOG_SEVERITIES:
        raise HTTPException(status_code=400, detail="Unknown log severity")
    query = (search or "").strip()[:120] or None
    rows = runtime.db.get_logs(limit=limit, category=category, severity=severity, search=query)
    return {"logs": rows, "count": len(rows)}


@router.get("/alerts")
async def get_alerts(request: Request, include_resolved: bool = True, limit: int = Query(default=200, ge=1, le=500)) -> dict[str, Any]:
    rows = rt(request).db.get_alerts(limit=limit, include_resolved=include_resolved)
    return {"alerts": rows, "count": len(rows)}


@router.get("/intelligence")
async def get_intelligence(request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if runtime.analysis is None:
        raise HTTPException(status_code=503, detail="No analysis is available yet. Start the Desktop Agent.")
    return runtime.analysis.get("insights") or {}


# ---------------- Reports ----------------
@router.get("/report")
async def current_report(request: Request) -> dict[str, Any]:
    report = rt(request).current_report()
    if report is None:
        raise HTTPException(status_code=503, detail="No hardware data is available for a report. Start the Desktop Agent first.")
    return report


@router.post("/report/generate")
async def generate_report(request: Request) -> dict[str, Any]:
    report = await rt(request).generate_report(store=True)
    if report is None:
        raise HTTPException(status_code=503, detail="No hardware data is available for a report. Start the Desktop Agent first.")
    return {"ok": True, "report": report}


@router.get("/report/history")
async def report_history(request: Request, limit: int = Query(default=20, ge=1, le=100)) -> dict[str, Any]:
    rows = rt(request).db.list_reports(limit=limit)
    return {"reports": rows, "count": len(rows)}


@router.get("/report/pdf")
async def report_pdf(request: Request) -> Response:
    runtime = rt(request)
    report = runtime.current_report()
    if report is None:
        raise HTTPException(status_code=503, detail="No hardware data is available for a report. Start the Desktop Agent first.")
    try:
        pdf_bytes = await asyncio.to_thread(build_report_pdf, report)
    except Exception as exc:
        await runtime.emit_log("report", "error", "PDF report generation failed", {"error": str(exc)})
        raise HTTPException(status_code=500, detail="The PDF report could not be generated.") from exc
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M")
    await runtime.emit_log("report", "info", "My Laptop Future Report exported as PDF", {"filename": f"NEXUS_My_Laptop_Future_Report_{stamp}.pdf"})
    return Response(
        content=pdf_bytes, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="NEXUS_My_Laptop_Future_Report_{stamp}.pdf"', "Cache-Control": "no-store"},
    )


# ---------------- Comparison ----------------
@router.post("/compare")
async def compare(payload: CompareRequest, request: Request) -> dict[str, Any]:
    runtime = rt(request)
    if runtime.inventory is None:
        raise HTTPException(status_code=503, detail="No hardware inventory is available. Start the Desktop Agent first.")
    proposal = payload.model_dump(exclude_none=True)
    result = compare_hardware(runtime.inventory, runtime.telemetry, runtime.settings.get("workload_profile", "balanced"), proposal)
    await runtime.emit_log("hardware", "info", "Hardware comparison simulated", {"fields": sorted(proposal.keys())})
    return result


# ---------------- Local data management ----------------
@router.get("/data/stats")
async def data_stats(request: Request) -> dict[str, Any]:
    return rt(request).db.stats()


@router.post("/data/clear")
async def clear_data(payload: DataClearRequest, request: Request) -> dict[str, Any]:
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required to clear local data.")
    runtime = rt(request)
    stats = await runtime.clear_data(payload.scope)
    return {"ok": True, "scope": payload.scope, "stats": stats}
