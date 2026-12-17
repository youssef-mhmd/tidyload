"""Start with Windows: HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\DownloadSorter."""

from __future__ import annotations

import sys
import winreg
from pathlib import Path

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
VALUE_NAME = "DownloadSorter"


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def launch_command() -> str:
    """Command that starts this app to the tray: the exe when packaged, pythonw -m when run from source."""
    if is_frozen():
        return f'"{sys.executable}" --background'
    exe = Path(sys.executable)
    pythonw = exe.with_name("pythonw.exe")
    if pythonw.exists():
        exe = pythonw
    return f'"{exe}" -m download_sorter --background'


def current_command(key_path: str = RUN_KEY) -> str | None:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as k:
            value, _ = winreg.QueryValueEx(k, VALUE_NAME)
            return value
    except OSError:
        return None


def is_enabled(key_path: str = RUN_KEY) -> bool:
    return current_command(key_path) is not None


def enable(command: str | None = None, key_path: str = RUN_KEY) -> None:
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path) as k:
        winreg.SetValueEx(k, VALUE_NAME, 0, winreg.REG_SZ, command or launch_command())


def disable(key_path: str = RUN_KEY) -> None:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, VALUE_NAME)
    except FileNotFoundError:
        pass


def apply(enabled: bool, command: str | None = None, key_path: str = RUN_KEY) -> None:
    if enabled:
        enable(command, key_path)
    else:
        disable(key_path)
