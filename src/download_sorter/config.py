"""config.json: defaults, load/validate/save, app-data paths."""

from __future__ import annotations

import copy
import json
import logging
import os
import shutil
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

from .rules import DEFAULT_GROUPS, Group, Rules, normalize_extension

log = logging.getLogger(__name__)

APP_NAME = "DownloadSorter"
DEFAULT_TEMP_EXTENSIONS = ["crdownload", "part", "partial", "download", "tmp", "opdownload", "!ut", "!qb"]
_FORBIDDEN_FOLDER_CHARS = set('<>:"/\\|?*')


class ConfigError(ValueError):
    pass


def app_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / APP_NAME


def default_downloads_folder() -> Path:
    """The user's real Downloads folder (honours relocation), via SHGetKnownFolderPath."""
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class GUID(ctypes.Structure):
                _fields_ = [
                    ("Data1", wintypes.DWORD),
                    ("Data2", wintypes.WORD),
                    ("Data3", wintypes.WORD),
                    ("Data4", ctypes.c_ubyte * 8),
                ]

            # FOLDERID_Downloads {374DE290-123F-4565-9164-39C4925E467B}
            fid = GUID(0x374DE290, 0x123F, 0x4565, (ctypes.c_ubyte * 8)(0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B))
            out = ctypes.c_wchar_p()
            shell32 = ctypes.windll.shell32
            shell32.SHGetKnownFolderPath.argtypes = [ctypes.POINTER(GUID), wintypes.DWORD, wintypes.HANDLE, ctypes.POINTER(ctypes.c_wchar_p)]
            if shell32.SHGetKnownFolderPath(ctypes.byref(fid), 0, None, ctypes.byref(out)) == 0:
                path = out.value
                ctypes.windll.ole32.CoTaskMemFree(out)
                if path:
                    return Path(path)
        except Exception:
            log.exception("SHGetKnownFolderPath failed; falling back to ~/Downloads")
    return Path.home() / "Downloads"


@dataclass
class Config:
    watched_folder: str
    groups: list[Group] = field(default_factory=lambda: copy.deepcopy(DEFAULT_GROUPS))
    other_enabled: bool = True
    other_folder: str = "Other"
    temp_extensions: list[str] = field(default_factory=lambda: list(DEFAULT_TEMP_EXTENSIONS))
    debounce_ms: int = 250
    toasts_enabled: bool = True
    start_with_windows: bool = True
    sort_existing_on_startup: bool = False

    def rules(self) -> Rules:
        return Rules(self.groups, self.other_folder if self.other_enabled else None)

    def copy(self) -> "Config":
        return copy.deepcopy(self)

    def to_dict(self) -> dict:
        return asdict(self)


def default_config(downloads: Path | str | None = None) -> Config:
    return Config(watched_folder=str(downloads if downloads is not None else default_downloads_folder()))


# ---------- validation ----------

def _bool(d: dict, key: str, default: bool) -> bool:
    v = d.get(key, default)
    if not isinstance(v, bool):
        raise ConfigError(f"{key} must be true/false")
    return v


def _folder_name(v, what: str) -> str:
    if not isinstance(v, str) or not v.strip():
        raise ConfigError(f"{what} must be a non-empty string")
    v = v.strip()
    if any(c in _FORBIDDEN_FOLDER_CHARS for c in v) or v in (".", "..") or v.endswith("."):
        raise ConfigError(f"{what} is not a valid folder name: {v!r}")
    return v


def _extensions(v, what: str) -> list[str]:
    if not isinstance(v, list) or not all(isinstance(x, str) for x in v):
        raise ConfigError(f"{what} must be a list of strings")
    out: list[str] = []
    for x in v:
        n = normalize_extension(x)
        if n and n not in out:
            out.append(n)
    return out


def from_dict(d: dict) -> Config:
    if not isinstance(d, dict):
        raise ConfigError("config must be a JSON object")
    base = default_config()

    watched = d.get("watched_folder", base.watched_folder)
    if not isinstance(watched, str) or not watched.strip():
        raise ConfigError("watched_folder must be a non-empty string")

    groups = base.groups
    if "groups" in d:
        raw = d["groups"]
        if not isinstance(raw, list):
            raise ConfigError("groups must be a list")
        groups = []
        for i, g in enumerate(raw):
            if not isinstance(g, dict):
                raise ConfigError(f"groups[{i}] must be an object")
            name = _folder_name(g.get("name"), f"groups[{i}].name")
            folder = _folder_name(g.get("folder", name), f"groups[{i}].folder")
            groups.append(Group(name, folder, _extensions(g.get("extensions", []), f"groups[{i}].extensions")))

    debounce = d.get("debounce_ms", base.debounce_ms)
    if isinstance(debounce, bool) or not isinstance(debounce, int) or not 0 <= debounce <= 10_000:
        raise ConfigError("debounce_ms must be an integer 0..10000")

    return Config(
        watched_folder=watched.strip(),
        groups=groups,
        other_enabled=_bool(d, "other_enabled", base.other_enabled),
        other_folder=_folder_name(d.get("other_folder", base.other_folder), "other_folder"),
        temp_extensions=_extensions(d.get("temp_extensions", base.temp_extensions), "temp_extensions"),
        debounce_ms=debounce,
        toasts_enabled=_bool(d, "toasts_enabled", base.toasts_enabled),
        start_with_windows=_bool(d, "start_with_windows", base.start_with_windows),
        sort_existing_on_startup=_bool(d, "sort_existing_on_startup", base.sort_existing_on_startup),
    )


# ---------- load/save ----------

def load_config(path: Path | str) -> Config:
    """Load and validate; on a corrupt file, back it up as config.bad.json and return defaults."""
    path = Path(path)
    if not path.exists():
        return default_config()
    try:
        with path.open(encoding="utf-8") as f:
            return from_dict(json.load(f))
    except (ValueError, OSError) as e:  # JSONDecodeError and ConfigError are ValueErrors
        log.error("config %s is invalid (%s); backing up and using defaults", path, e)
        try:
            shutil.copyfile(path, path.with_name("config.bad.json"))
        except OSError:
            log.exception("could not back up bad config")
        return default_config()


def save_config(cfg: Config, path: Path | str) -> None:
    """Atomic write (temp file + replace)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(cfg.to_dict(), f, indent=2)
    os.replace(tmp, path)
