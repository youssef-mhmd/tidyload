"""Checks that decide whether a file in Downloads is a finished download (PRD §7.2)."""

from __future__ import annotations

import os
import stat
import sys
from pathlib import Path

IGNORED_NAMES = {"desktop.ini", "thumbs.db"}
_BACKOFF = (0.25, 0.5, 1.0, 2.0)
_BACKOFF_STEADY = 5.0
LOCK_GIVE_UP_S = 600.0
ZERO_BYTE_GRACE_S = 10.0


def is_temp_name(name: str, temp_extensions: list[str]) -> bool:
    lower = name.lower()
    return any(lower.endswith("." + ext) for ext in temp_extensions)


def is_ignored_name(name: str) -> bool:
    return name.lower() in IGNORED_NAMES or name.startswith("~$")


def is_hidden_or_system(path: Path | str, st: os.stat_result | None = None) -> bool:
    try:
        st = st or os.stat(path)
    except OSError:
        return False
    attrs = getattr(st, "st_file_attributes", 0)
    return bool(attrs & (stat.FILE_ATTRIBUTE_HIDDEN | stat.FILE_ATTRIBUTE_SYSTEM))


def has_temp_sibling(path: Path | str, temp_extensions: list[str]) -> bool:
    """True if e.g. x.pdf.part exists next to x.pdf (Firefox fills .part, then replaces x.pdf)."""
    path = Path(path)
    return any(path.with_name(f"{path.name}.{ext}").exists() for ext in temp_extensions)


def backoff_delay(attempt: int) -> float:
    """Delay before lock-retry number `attempt` (0-based): 250 ms, 500 ms, 1 s, 2 s, then every 5 s."""
    return _BACKOFF[attempt] if attempt < len(_BACKOFF) else _BACKOFF_STEADY


if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    _k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _CreateFileW = _k32.CreateFileW
    _CreateFileW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
        wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    _CreateFileW.restype = wintypes.HANDLE
    _CloseHandle = _k32.CloseHandle
    _INVALID = wintypes.HANDLE(-1).value
    _GENERIC_READ = 0x80000000
    _OPEN_EXISTING = 3
    _FILE_FLAG_BACKUP_SEMANTICS = 0x02000000
    _ERROR_FILE_NOT_FOUND = 2
    _ERROR_PATH_NOT_FOUND = 3

    def is_locked(path: Path | str) -> bool:
        """True if some other handle is open on the file (exclusive open with share mode 0 fails)."""
        h = _CreateFileW(str(path), _GENERIC_READ, 0, None, _OPEN_EXISTING, _FILE_FLAG_BACKUP_SEMANTICS, None)
        if h == _INVALID:
            err = ctypes.get_last_error()
            return err not in (_ERROR_FILE_NOT_FOUND, _ERROR_PATH_NOT_FOUND)
        _CloseHandle(h)
        return False

else:  # pragma: no cover - the app is Windows-only; keep imports working elsewhere

    def is_locked(path: Path | str) -> bool:
        return False
