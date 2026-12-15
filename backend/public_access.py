"""Optional public sharing gate for NEXUS.

Set ``NEXUS_PUBLIC_MODE=1`` and a shared ``NEXUS_ACCESS_KEY`` to publish NEXUS
through a tunnel (for example Cloudflare Tunnel). In that mode every API call
needs the access key, and all state-changing calls are disabled, so visitors can
read real data but cannot control this computer.
"""
from __future__ import annotations

import hmac
import os

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

KEY_HEADER = "x-nexus-key"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
GATE_EXEMPT = {"/api/health", "/api/public-info"}

router = APIRouter(prefix="/api")


def public_mode() -> bool:
    """True when NEXUS is shared outside this computer."""
    return os.environ.get("NEXUS_PUBLIC_MODE", "").strip().lower() in {"1", "true", "yes", "on"}


def access_key() -> str:
    """The shared access key from the environment. Empty means no gate key."""
    return os.environ.get("NEXUS_ACCESS_KEY", "").strip()


def _match(candidate: str | None) -> bool:
    expected = access_key()
    if not expected or not candidate:
        return False
    return hmac.compare_digest(candidate.strip(), expected)


def key_from_request(request: Request) -> str | None:
    return request.headers.get(KEY_HEADER) or request.query_params.get("key")


def websocket_key_ok(websocket) -> bool:
    """Check the key for the frontend WebSocket in public mode."""
    if not public_mode():
        return True
    return _match(websocket.query_params.get("key"))


def auth_required() -> bool:
    return bool(access_key())


async def gate(request: Request, call_next):
    """Require the access key and block writes while in public mode."""
    if not public_mode():
        return await call_next(request)
    path = request.url.path
    if not path.startswith("/api") or path in GATE_EXEMPT or request.method == "OPTIONS":
        return await call_next(request)
    if not _match(key_from_request(request)):
        return JSONResponse(
            {"detail": "Access key required. This NEXUS instance is shared read-only."},
            status_code=401,
            headers={"Cache-Control": "no-store"},
        )
    if request.method not in SAFE_METHODS:
        return JSONResponse(
            {"detail": "Public read-only view. Control, launch, and settings changes are disabled."},
            status_code=403,
            headers={"Cache-Control": "no-store"},
        )
    return await call_next(request)


@router.get("/public-info")
async def public_info() -> dict:
    """Open endpoint: lets the frontend show the access gate and read-only notice."""
    return {
        "public": public_mode(),
        "read_only": public_mode(),
        "requires_key": auth_required(),
    }
