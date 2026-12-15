"""Allowlisted Windows operations and guarded process termination."""
from __future__ import annotations

import ctypes
import os
import shlex
import subprocess
import time
import webbrowser
from typing import Any

import psutil

from security.guard import protection_reason, validate_pid

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

SYSTEM_ACTIONS = {
    "lock", "sleep", "restart", "shutdown",
    "open_explorer", "open_settings", "open_task_manager",
}
RPC_ACTIONS = SYSTEM_ACTIONS | {"terminate_process", "launch_app", "launch_shortcut"}


class ActionError(Exception):
    """A safe, user-facing execution error."""


class SystemController:
    def __init__(self, app_collector: Any) -> None:
        self.apps = app_collector
        self.own_pid = os.getpid()

    def execute(self, action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        if action not in RPC_ACTIONS:
            raise ActionError("Operation is not in the NEXUS allowlist.")
        if os.name != "nt":
            raise ActionError("Windows operations are only available on Windows.")
        params = params or {}
        if action == "lock":
            return self._lock()
        if action == "sleep":
            return self._sleep()
        if action == "restart":
            return self._power("/r", "Restart")
        if action == "shutdown":
            return self._power("/s", "Shut down")
        if action == "open_explorer":
            subprocess.Popen(["explorer.exe"], close_fds=True)
            return {"message": "File Explorer opened."}
        if action == "open_settings":
            try:
                os.startfile("ms-settings:")
            except OSError as exc:
                raise ActionError(f"Windows Settings could not be opened: {exc}") from exc
            return {"message": "Windows Settings opened."}
        if action == "open_task_manager":
            try:
                subprocess.Popen(["taskmgr.exe"], close_fds=True)
            except OSError as exc:
                raise ActionError(f"Task Manager could not be opened: {exc}") from exc
            return {"message": "Task Manager opened."}
        if action == "terminate_process":
            return self._terminate(params)
        if action == "launch_app":
            return self._launch_app(params)
        if action == "launch_shortcut":
            return self._launch_shortcut(params)
        raise ActionError("Operation is not supported.")

    @staticmethod
    def _lock() -> dict[str, Any]:
        try:
            result = ctypes.windll.user32.LockWorkStation()
        except Exception as exc:
            raise ActionError(f"Windows could not be locked: {exc}") from exc
        if not result:
            raise ActionError("Windows refused the lock request.")
        return {"message": "Workstation lock requested."}

    @staticmethod
    def _sleep() -> dict[str, Any]:
        try:
            result = ctypes.windll.powrprof.SetSuspendState(False, True, False)
        except Exception as exc:
            raise ActionError(f"Sleep request failed: {exc}") from exc
        if not result:
            raise ActionError("Windows refused the sleep request. Power settings may block it.")
        return {"message": "Sleep requested."}

    @staticmethod
    def _power(flag: str, label: str) -> dict[str, Any]:
        completed = subprocess.run(
            ["shutdown.exe", flag, "/t", "0"],
            capture_output=True, text=True, timeout=10, creationflags=CREATE_NO_WINDOW,
        )
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or "").strip()
            raise ActionError(f"{label} request failed: {detail or 'Windows refused the request.'}")
        return {"message": f"{label} requested. Windows is processing the operation."}

    def _terminate(self, params: dict[str, Any]) -> dict[str, Any]:
        pid = validate_pid(params.get("pid"))
        expected_name = params.get("expected_name")
        if expected_name is not None and (not isinstance(expected_name, str) or len(expected_name) > 260):
            raise ActionError("Invalid expected process name.")
        try:
            proc = psutil.Process(pid)
            name = proc.name()
        except psutil.NoSuchProcess as exc:
            raise ActionError("The process no longer exists.") from exc
        except psutil.AccessDenied as exc:
            raise ActionError("Access denied while inspecting the process. It may be protected.") from exc
        reason = protection_reason(pid, name, self.own_pid)
        if reason:
            raise ActionError(f"Process '{name}' is protected: {reason}.")
        if expected_name and expected_name != name and pid != self.own_pid:
            raise ActionError("The process name changed after confirmation. Refresh the list and try again.")
        try:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except psutil.TimeoutExpired:
                proc.kill()
        except psutil.NoSuchProcess:
            pass
        except psutil.AccessDenied as exc:
            raise ActionError(f"Access denied while terminating '{name}'. Try running the agent as administrator if needed.") from exc
        return {"message": f"Process '{name}' (PID {pid}) was terminated.", "pid": pid, "name": name}

    def _launch_app(self, params: dict[str, Any]) -> dict[str, Any]:
        app_id = params.get("app_id")
        if not isinstance(app_id, str) or not app_id:
            raise ActionError("Application ID is required.")
        app = self.apps.get(app_id)
        if not app:
            raise ActionError("Application is not in the detected application list.")
        shortcut = app.get("shortcut")
        target = app.get("target")
        if not shortcut or not os.path.isfile(shortcut):
            raise ActionError("The application shortcut no longer exists.")
        if target and not os.path.isfile(target):
            raise ActionError("The application target no longer exists.")
        try:
            os.startfile(shortcut)  # type: ignore[attr-defined]
        except OSError as exc:
            raise ActionError(f"Application could not be launched: {exc}") from exc
        return {"message": f"Launched {app['name']}.", "app": {"id": app["id"], "name": app["name"]}}

    def _launch_shortcut(self, params: dict[str, Any]) -> dict[str, Any]:
        target = params.get("target")
        args = params.get("args") or ""
        name = params.get("name") or "Custom shortcut"
        if not isinstance(target, str) or not isinstance(args, str):
            raise ActionError("Shortcut target and arguments must be text.")
        target = target.strip()
        if not target or len(target) > 1000 or len(args) > 500:
            raise ActionError("Shortcut target or arguments are too long.")
        if any(ch in target for ch in ("\r", "\n", "\x00")) or any(ch in args for ch in ("\r", "\n", "\x00")):
            raise ActionError("Shortcut contains invalid control characters.")
        lowered = target.lower()
        if lowered.startswith("http://") or lowered.startswith("https://"):
            webbrowser.open(target)
            return {"message": f"Opened {name} in the default browser."}
        if "://" in target or ":" not in target[2:] and not os.path.isabs(target):
            raise ActionError("Shortcut target must be a local .exe/.lnk file or an http(s) URL.")
        if not os.path.isfile(target):
            raise ActionError("Shortcut target file does not exist.")
        ext = os.path.splitext(target)[1].lower()
        if ext not in {".exe", ".lnk"}:
            raise ActionError("Only .exe, .lnk, and http(s) URLs are allowed for custom shortcuts.")
        try:
            if ext == ".lnk":
                os.startfile(target)  # type: ignore[attr-defined]
            else:
                parts = [p.strip('"') for p in shlex.split(args, posix=False)] if args.strip() else []
                if len(parts) > 40:
                    raise ActionError("Too many shortcut arguments.")
                subprocess.Popen([target, *parts], close_fds=True)
        except ActionError:
            raise
        except Exception as exc:
            raise ActionError(f"Shortcut could not be launched: {exc}") from exc
        return {"message": f"Launched {name}."}
