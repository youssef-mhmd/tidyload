"""Windows toasts for sorted files, batched when more than 3 land within 2 s."""

from __future__ import annotations

import logging
import os
import subprocess
import threading
import winreg
from collections import Counter
from pathlib import Path
from typing import Callable

log = logging.getLogger(__name__)

AUMID = "TidyLoad.DownloadSorter"
DISPLAY_NAME = "Download Sorter"
BATCH_WINDOW_S = 2.0
MAX_INDIVIDUAL = 3

ShowFn = Callable[[str, str, str | None], None]  # (title, body, path to reveal on click)


def _timer(delay: float, fn: Callable[[], None]) -> None:
    t = threading.Timer(delay, fn)
    t.daemon = True
    t.start()


class ToastBatcher:
    """Pure batching logic. The first 3 files in a 2 s window toast at once; the rest are held
    and summarised in one toast ("5 files sorted") when the window closes."""

    def __init__(self, show: ShowFn, folder: str | Callable[[], str], schedule=_timer, window: float = BATCH_WINDOW_S):
        self._show = show
        self._folder = folder
        self._schedule = schedule
        self._window = window
        self._lock = threading.Lock()
        self._open = False
        self._groups: Counter[str] = Counter()
        self._held = 0

    def add(self, dst: str, group: str) -> None:
        with self._lock:
            if not self._open:
                self._open = True
                self._groups = Counter()
                self._held = 0
                self._schedule(self._window, self._flush)
            self._groups[group] += 1
            total = sum(self._groups.values())
            if total > MAX_INDIVIDUAL:
                self._held += 1
                return
        self._show(f"{os.path.basename(dst)} → {group}", f"Sorted into {group}", dst)

    def _flush(self) -> None:
        with self._lock:
            self._open = False
            held, groups = self._held, self._groups
        if held:
            total = sum(groups.values())
            body = " · ".join(f"{g} {n}" for g, n in groups.most_common())
            folder = self._folder() if callable(self._folder) else self._folder
            self._show(f"{total} files sorted", body, folder)


def reveal(path: str) -> None:
    """Open Explorer with the file selected (or the folder itself)."""
    p = Path(path)
    if p.is_file():
        subprocess.Popen(["explorer", f"/select,{p}"])
    elif p.is_dir():
        os.startfile(p)
    elif p.parent.is_dir():
        os.startfile(p.parent)


def register_aumid(icon_path: Path | None = None) -> None:
    """Unpackaged apps need an AppUserModelId registered under HKCU for toasts to show with our name."""
    key = rf"Software\Classes\AppUserModelId\{AUMID}"
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as k:
        winreg.SetValueEx(k, "DisplayName", 0, winreg.REG_SZ, DISPLAY_NAME)
        if icon_path:
            winreg.SetValueEx(k, "IconUri", 0, winreg.REG_SZ, str(icon_path))


class Notifier:
    """Shows toasts through windows-toasts. Never raises: a broken toast must not stop sorting."""

    def __init__(self, enabled: Callable[[], bool], folder: Callable[[], str], icon_path: Path | None = None):
        self._enabled = enabled
        self._toaster = None
        try:
            register_aumid(icon_path)
            from windows_toasts import WindowsToaster

            self._toaster = WindowsToaster(AUMID)
        except Exception:
            log.exception("toasts unavailable")
        self.batcher = ToastBatcher(self.show, folder)

    def file_sorted(self, dst: str, group: str) -> None:
        if self._enabled():
            self.batcher.add(dst, group)

    def show(self, title: str, body: str, path: str | None = None) -> None:
        if not self._toaster or not self._enabled():
            return
        try:
            from windows_toasts import Toast

            toast = Toast([title, body])
            if path:
                toast.on_activated = lambda _args: reveal(path)
            self._toaster.show_toast(toast)
        except Exception:
            log.exception("toast failed")

    def message(self, title: str, body: str = "", path: str | None = None) -> None:
        """Status messages (undo, cleanup) that are always shown when toasts are on."""
        self.show(title, body, path)
