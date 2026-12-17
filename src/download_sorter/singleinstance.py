"""Single instance via a named mutex; a second launch signals a named event so the first shows its window."""

from __future__ import annotations

import ctypes
import threading
from ctypes import wintypes
from typing import Callable

_k32 = ctypes.WinDLL("kernel32", use_last_error=True)
_k32.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
_k32.CreateMutexW.restype = wintypes.HANDLE
_k32.CreateEventW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.BOOL, wintypes.LPCWSTR]
_k32.CreateEventW.restype = wintypes.HANDLE
_k32.SetEvent.argtypes = [wintypes.HANDLE]
_k32.WaitForMultipleObjects.argtypes = [wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE), wintypes.BOOL, wintypes.DWORD]
_k32.WaitForMultipleObjects.restype = wintypes.DWORD
_k32.CloseHandle.argtypes = [wintypes.HANDLE]

ERROR_ALREADY_EXISTS = 183
INFINITE = 0xFFFFFFFF
WAIT_OBJECT_0 = 0


class SingleInstance:
    def __init__(self, name: str = "TidyLoad.DownloadSorter"):
        self.name = name
        self._mutex = None
        self._show = _k32.CreateEventW(None, False, False, f"Local\\{name}.Show")  # auto-reset
        self._quit = _k32.CreateEventW(None, True, False, None)  # private: wakes our listener on close
        self._thread: threading.Thread | None = None

    def acquire(self) -> bool:
        """True if we are the first instance."""
        self._mutex = _k32.CreateMutexW(None, False, f"Local\\{self.name}.Mutex")
        return ctypes.get_last_error() != ERROR_ALREADY_EXISTS

    def signal_existing(self) -> None:
        _k32.SetEvent(self._show)

    def listen(self, on_show: Callable[[], None]) -> None:
        """Call on_show whenever another launch signals us. The thread blocks in the kernel: no CPU."""
        handles = (wintypes.HANDLE * 2)(self._show, self._quit)

        def run():
            while True:
                r = _k32.WaitForMultipleObjects(2, handles, False, INFINITE)
                if r != WAIT_OBJECT_0:
                    return
                on_show()

        self._thread = threading.Thread(target=run, name="single-instance", daemon=True)
        self._thread.start()

    def close(self) -> None:
        _k32.SetEvent(self._quit)
        if self._thread:
            self._thread.join(timeout=2)
        for h in (self._show, self._quit, self._mutex):
            if h:
                _k32.CloseHandle(h)
        self._show = self._quit = self._mutex = None
