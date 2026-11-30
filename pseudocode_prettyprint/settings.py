"""Persistent desktop-app settings.

Settings live in the platform's normal per-user configuration directory so
the packaged application can remember the theme, font size, window geometry
and recent files between launches.
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
import tempfile
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

APP_DIRECTORY = "PseudocodePrettyPrint"
_MAX_RECENT_FILES = 8
_MIN_FONT_SIZE = 9
_MAX_FONT_SIZE = 32


def config_directory() -> Path:
    """Return the per-user configuration directory for the app."""
    if sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    elif os.name == "nt":
        appdata = os.environ.get("APPDATA")
        base = Path(appdata) if appdata else Path.home() / "AppData" / "Roaming"
    else:
        xdg = os.environ.get("XDG_CONFIG_HOME")
        base = Path(xdg) if xdg else Path.home() / ".config"
    return base / APP_DIRECTORY


def settings_path() -> Path:
    """Return the full path of the settings file."""
    return config_directory() / "settings.json"


@dataclass
class Settings:
    """User-adjustable application state that survives restarts."""

    theme: str = "system"
    font_size: int = 13
    wrap: bool = True
    geometry: str = ""
    last_directory: str = ""
    recent_files: list[str] = field(default_factory=list)

    def remember_file(self, path: Path) -> None:
        """Record *path* as the most recent file, deduplicating the list."""
        resolved = Path(path).resolve()
        recent = [str(resolved)]
        for entry in self.recent_files:
            candidate = Path(entry).resolve()
            if candidate != resolved and str(candidate) not in recent:
                recent.append(str(candidate))
        self.recent_files = recent[:_MAX_RECENT_FILES]
        self.last_directory = str(resolved.parent)


def _as_bool(value: Any, default: bool) -> bool:
    return value if isinstance(value, bool) else default


def _as_text(value: Any, default: str = "") -> str:
    return value if isinstance(value, str) else default


def _coerce_settings(raw: Any) -> Settings:
    """Build a valid Settings object from arbitrary decoded JSON."""
    defaults = Settings()
    if not isinstance(raw, dict):
        return defaults

    # deep validation with type checking for each field
    validatedTheme = _as_text(raw.get("theme"), defaults.theme)
    if validatedTheme not in {"light", "dark", "system"}:
        validatedTheme = defaults.theme

    validatedFontSize = defaults.font_size
    fontSizeRaw = raw.get("font_size")
    if isinstance(fontSizeRaw, int) and not isinstance(fontSizeRaw, bool):
        validatedFontSize = max(_MIN_FONT_SIZE, min(_MAX_FONT_SIZE, fontSizeRaw))

    validatedRecentFiles: list[str] = []
    recentRaw = raw.get("recent_files")
    if isinstance(recentRaw, list):
        for entry in recentRaw:
            if (
                isinstance(entry, str)
                and entry.strip()
                and (entry not in validatedRecentFiles)
            ):
                validatedRecentFiles.append(entry)
    del validatedRecentFiles[_MAX_RECENT_FILES:]

    # additional validation for geometry field (should be a string
    # representing window geometry)
    validatedGeometry = _as_text(raw.get("geometry"), defaults.geometry)
    if len(validatedGeometry) > 1000:  # reasonable limit for geometry data
        validatedGeometry = defaults.geometry

    # validate last_directory as a non-empty path string or
    # empty string
    validatedLastDirectory = _as_text(
        raw.get("last_directory"), defaults.last_directory
    )
    if validatedLastDirectory and not validatedLastDirectory.strip():
        validatedLastDirectory = defaults.last_directory

    return Settings(
        theme=validatedTheme,
        font_size=validatedFontSize,
        wrap=_as_bool(raw.get("wrap"), defaults.wrap),
        geometry=validatedGeometry,
        last_directory=validatedLastDirectory,
        recent_files=validatedRecentFiles,
    )


def load_settings(path: Path | None = None) -> Settings:
    """Load settings, falling back to defaults for missing or bad files."""
    target = Path(path) if path is not None else settings_path()
    try:
        text = target.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return Settings()
    try:
        raw = json.loads(text)
    except (TypeError, ValueError):
        return Settings()
    return _coerce_settings(raw)


def save_settings(settings: Settings, path: Path | None = None) -> None:
    """Atomically write *settings* to disk."""
    target = Path(path) if path is not None else settings_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(asdict(settings), indent=2, sort_keys=True) + "\n"

    fileDescriptor, temporaryName = tempfile.mkstemp(
        dir=target.parent,
        prefix=f".{target.stem}.",
        suffix=".tmp",
    )
    temporaryPath = Path(temporaryName)
    try:
        with os.fdopen(fileDescriptor, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporaryPath, target)
    except BaseException:
        with contextlib.suppress(OSError):
            temporaryPath.unlink()
        raise
