"""Small helpers shared by the window's views."""

from __future__ import annotations

import threading
import time
from datetime import datetime
from typing import Any, Callable

import customtkinter as ctk

MUTED = ("gray40", "gray65")
ERROR = ("#b91c1c", "#f87171")
OK = ("#15803d", "#4ade80")
CHIP = ("gray85", "gray25")
CARD = ("gray95", "gray17")


def run_bg(gui, work: Callable[[], Any], done: Callable[[Any], None] | None = None) -> None:
    """Run slow work (file moves, folder scans) off the Tk thread, then hand the result back."""

    def target():
        result = work()
        if done:
            gui.post(lambda: done(result))

    threading.Thread(target=target, daemon=True).start()


def format_time(ts: float, now: float | None = None) -> str:
    now = time.time() if now is None else now
    t = datetime.fromtimestamp(ts)
    n = datetime.fromtimestamp(now)
    if t.date() == n.date():
        return t.strftime("%H:%M")
    if t.year == n.year:
        return f"{t.strftime('%b')} {t.day}, {t.strftime('%H:%M')}"
    return t.strftime("%Y-%m-%d %H:%M")


def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def font(size: int = 13, bold: bool = False) -> ctk.CTkFont:
    return ctk.CTkFont(size=size, weight="bold" if bold else "normal")
