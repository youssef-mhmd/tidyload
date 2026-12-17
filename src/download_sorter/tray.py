"""Tray icon and menu (pystray). Runs detached; callbacks hop to the UI thread via `post`."""

from __future__ import annotations

import logging
import os
from typing import Callable

import pystray

from .app import App
from .icon import make_icon

log = logging.getLogger(__name__)


class Tray:
    def __init__(
        self,
        app: App,
        post: Callable[[Callable[[], None]], None],
        on_open: Callable[[], None],
        on_quit: Callable[[], None],
        on_sort_existing: Callable[[], None],
        on_undo_last: Callable[[], None],
    ):
        self.app = app
        self._post = post
        self._icons = {False: make_icon(64), True: make_icon(64, paused=True)}
        P = lambda fn: (lambda icon, item: self._post(fn))  # noqa: E731 - run menu actions on the UI thread
        menu = pystray.Menu(
            pystray.MenuItem("Open", P(on_open), default=True),
            pystray.MenuItem(lambda item: "Resume sorting" if app.paused else "Pause sorting", P(self._toggle_pause)),
            pystray.MenuItem("Sort existing files now", P(on_sort_existing)),
            pystray.MenuItem("Undo last", P(on_undo_last)),
            pystray.MenuItem("Open Downloads", P(self._open_downloads)),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", P(on_quit)),
        )
        self.icon = pystray.Icon("DownloadSorter", self._icons[False], self._tooltip(), menu)
        app.state_listeners.append(self.refresh)

    def _tooltip(self) -> str:
        state = "Paused" if self.app.paused else "Active"
        return f"Download Sorter · {state}"

    def _toggle_pause(self) -> None:
        self.app.set_paused(not self.app.paused)

    def _open_downloads(self) -> None:
        try:
            os.startfile(self.app.get_config().watched_folder)
        except OSError:
            log.exception("could not open Downloads")

    def refresh(self) -> None:
        self.icon.icon = self._icons[self.app.paused]
        self.icon.title = self._tooltip()
        self.icon.update_menu()

    def start(self) -> None:
        self.icon.run_detached()

    def stop(self) -> None:
        try:
            self.icon.stop()
        except Exception:
            log.exception("tray stop failed")
