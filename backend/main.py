"""NEXUS backend entry point: FastAPI, WebSocket hub, local runtime."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from api.routes import router
import public_access
from public_access import gate as public_gate, websocket_key_ok
from config import AGENT_WS_URL, BACKEND_VERSION, DATA_DIR, DB_PATH, FRONTEND_DIST, HOST, PORT
from database.db import Database
from runtime import NexusRuntime
from websocket.manager import FrontendHub

logging.basicConfig(level=logging.INFO, format="[backend] %(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("nexus-backend")


@asynccontextmanager
async def lifespan(app: FastAPI):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    db = Database(DB_PATH)
    hub = FrontendHub()
    runtime = NexusRuntime(db, hub)
    app.state.db = db
    app.state.hub = hub
    app.state.runtime = runtime
    runtime.agent.start()
    await runtime.emit_log("monitoring", "info", "NEXUS monitoring backend initialized", {
        "version": BACKEND_VERSION, "agent_url": AGENT_WS_URL, "database": "backend/data/nexus.db",
    })
    log.info("NEXUS backend ready on http://%s:%s", HOST, PORT)
    try:
        yield
    finally:
        await runtime.shutdown()
        db.close()
        log.info("NEXUS backend stopped")


app = FastAPI(title="NEXUS Backend", version=BACKEND_VERSION, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:8000", "http://localhost:8000"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def public_access_gate(request, call_next):
    return await public_gate(request, call_next)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.websocket("/ws")
async def frontend_socket(websocket: WebSocket) -> None:
    if not websocket_key_ok(websocket):
        await websocket.close(code=1008)
        return
    hub: FrontendHub = app.state.hub
    runtime: NexusRuntime = app.state.runtime
    await hub.connect(websocket)
    try:
        await websocket.send_json({"type": "status", "data": runtime.status_payload()})
        await websocket.send_json({"type": "settings", "data": runtime.settings})
        while True:
            text = await websocket.receive_text()
            if '"ping"' in text[:40]:
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await hub.disconnect(websocket)


app.include_router(router)
app.include_router(public_access.router)

if (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_frontend(full_path: str):
        if full_path.startswith("api") or full_path.startswith("ws"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST.resolve())
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found")
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
else:
    @app.get("/", include_in_schema=False)
    async def backend_root() -> JSONResponse:
        return JSONResponse({
            "service": "nexus-backend", "version": BACKEND_VERSION, "status": "running",
            "message": "Frontend is not built yet. Run the Vite dev server in frontend/ (http://127.0.0.1:5173) or build it with npm run build.",
        })


if __name__ == "__main__":
    uvicorn.run("main:app", host=HOST, port=PORT, reload=False, log_level="info")
