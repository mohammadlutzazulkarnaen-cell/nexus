"""Pydantic request models: strict input validation for every mutating endpoint."""
from __future__ import annotations

import os
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SettingsPatch(StrictModel):
    theme: Literal["nexus", "midnight", "contrast"] | None = None
    quality: Literal["high", "medium", "low"] | None = None
    animation_intensity: Literal["low", "medium", "high"] | None = None
    refresh_rate_ms: Literal[500, 1000, 2000, 5000] | None = None
    notifications: bool | None = None
    notifications_critical_only: bool | None = None
    auto_connect: bool | None = None
    performance_mode: bool | None = None
    workload_profile: Literal["relaxed", "balanced", "strict"] | None = None
    report_owner: str | None = Field(default=None, max_length=60)
    history_retention_points: Literal[600, 1800, 3600, 7200, 14400] | None = None

    @field_validator("report_owner")
    @classmethod
    def clean_owner(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"[\x00-\x1f\x7f]", "", value).strip()
        return cleaned[:60]


class ControlRequest(StrictModel):
    action: Literal["lock", "sleep", "restart", "shutdown", "open_explorer", "open_settings", "open_task_manager"]
    confirm: bool = False


class TerminateRequest(StrictModel):
    pid: int = Field(ge=1, le=2**31 - 1)
    confirm: bool = False
    expected_name: str | None = Field(default=None, max_length=260)


class ShortcutRequest(StrictModel):
    name: str = Field(min_length=1, max_length=60)
    target: str = Field(min_length=1, max_length=1000)
    args: str = Field(default="", max_length=500)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = re.sub(r"[\x00-\x1f\x7f]", "", value).strip()
        if not cleaned:
            raise ValueError("Shortcut name cannot be empty")
        return cleaned[:60]

    @model_validator(mode="after")
    def validate_target(self) -> "ShortcutRequest":
        target = self.target.strip()
        args = self.args or ""
        if any(ch in target for ch in ("\r", "\n", "\x00")) or any(ch in args for ch in ("\r", "\n", "\x00", "`")):
            raise ValueError("Shortcut contains control characters or disallowed shell tokens")
        lowered = target.lower()
        if lowered.startswith("http://") or lowered.startswith("https://"):
            if len(target) > 1000:
                raise ValueError("URL is too long")
            return self
        if "://" in target:
            raise ValueError("Only http:// and https:// URLs are allowed")
        if not os.path.isabs(target):
            raise ValueError("Target must be an absolute path to an .exe / .lnk file, or an http(s) URL")
        ext = os.path.splitext(target)[1].lower()
        if ext not in {".exe", ".lnk"}:
            raise ValueError("Only .exe, .lnk, and http(s) URLs are allowed")
        if not os.path.isfile(target):
            raise ValueError("Shortcut target file does not exist on this computer")
        self.target = target
        return self


class FavoritesRequest(StrictModel):
    favorites: list[str] = Field(max_length=80)

    @field_validator("favorites")
    @classmethod
    def validate_ids(cls, values: list[str]) -> list[str]:
        seen: list[str] = []
        for value in values:
            if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{4,64}", value):
                raise ValueError("Invalid application ID")
            if value not in seen:
                seen.append(value)
        return seen


class LaunchRequest(StrictModel):
    app_id: str | None = Field(default=None, max_length=64)
    shortcut_id: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def exactly_one(self) -> "LaunchRequest":
        if (self.app_id is None) == (self.shortcut_id is None):
            raise ValueError("Provide exactly one of app_id or shortcut_id")
        if self.app_id is not None and not re.fullmatch(r"[a-f0-9]{6,24}", self.app_id):
            raise ValueError("Invalid application ID format")
        return self


class CompareRequest(StrictModel):
    ram_gb: float | None = Field(default=None, ge=1, le=1024)
    ram_type: str | None = Field(default=None, max_length=20)
    storage_gb: float | None = Field(default=None, ge=1, le=100000)
    storage_type: Literal["SSD", "HDD"] | None = None
    gpu_name: str | None = Field(default=None, max_length=120)
    gpu_vram_gb: float | None = Field(default=None, ge=0, le=256)
    cpu_name: str | None = Field(default=None, max_length=120)
    cpu_cores: int | None = Field(default=None, ge=1, le=256)
    cpu_threads: int | None = Field(default=None, ge=1, le=512)
    cpu_base_ghz: float | None = Field(default=None, ge=0.2, le=10.0)

    @field_validator("ram_type", "gpu_name", "cpu_name")
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"[\x00-\x1f\x7f]", "", value).strip()
        return cleaned or None

    @model_validator(mode="after")
    def has_any(self) -> "CompareRequest":
        if not any(getattr(self, field) is not None for field in self.model_fields):
            raise ValueError("Enter at least one proposed specification")
        if self.cpu_cores is not None and self.cpu_threads is not None and self.cpu_threads < self.cpu_cores:
            raise ValueError("Thread count cannot be lower than core count")
        return self


class DataClearRequest(StrictModel):
    scope: Literal["history", "logs", "reports", "alerts", "all"]
    confirm: bool = False
