"""GUI mode: Tk owns the main thread (hidden root), the tray runs detached, toasts on moves."""

from __future__ import annotations

import logging
import threading
import tkinter as tk

from . import startup
from .app import App
from .icon import save_icon_files
from .notify import Notifier
from .tray import Tray

log = logging.getLogger(__name__)


class Gui:
    def __init__(self, app: App, show_window: bool):
        self.app = app
        self.root = tk.Tk()
        self.root.withdraw()
        png, self.ico_path = save_icon_files(app.data_dir)
        self.notifier = Notifier(
            enabled=lambda: app.get_config().toasts_enabled,
            folder=lambda: app.get_config().watched_folder,
            icon_path=png,
        )
        app.moved_listeners.append(lambda entry, group: self.notifier.file_sorted(entry.dst, group))
        self.tray = Tray(
            app,
            post=self.post,
            on_open=self.show_window,
            on_quit=self.quit,
            on_sort_existing=self.sort_existing,
            on_undo_last=self.undo_last,
        )
        self.window = None
        self._show_on_start = show_window

    # Tk is threaded here, so after() may be called from tray/worker threads.
    def post(self, fn) -> None:
        self.root.after(0, fn)

    def run(self) -> None:
        self.app.start()
        self.tray.start()
        if self._show_on_start:
            self.root.after(0, self.show_window)
        self.root.mainloop()

    def show_window(self) -> None:
        if self.window is None:
            from .ui.window import MainWindow

            self.window = MainWindow(self.root, self.app, self)
        self.window.show()

    def sort_existing(self) -> None:
        def work():
            plan = self.app.cleanup_plan()
            result = self.app.cleanup_apply(plan)
            n = result.moved
            self.notifier.message("Nothing to sort" if n == 0 else f"{n} file{'s' * (n != 1)} sorted",
                                  "Downloads is tidy" if n == 0 else "Use Undo last to put them back",
                                  self.app.get_config().watched_folder)

        threading.Thread(target=work, name="cleanup", daemon=True).start()

    def undo_last(self) -> None:
        def work():
            r = self.app.undo_last()
            if r.restored == r.skipped == r.failed == 0:
                self.notifier.message("Nothing to undo")
            else:
                extra = f", {r.skipped} skipped (no longer there)" if r.skipped else ""
                self.notifier.message(f"Undid {r.restored} move{'s' * (r.restored != 1)}{extra}",
                                      path=self.app.get_config().watched_folder)

        threading.Thread(target=work, name="undo", daemon=True).start()

    def apply_startup_setting(self) -> None:
        cfg = self.app.get_config()
        if not startup.is_frozen() and not startup.is_enabled():
            # From source, only write the Run key when the user turns it on explicitly in Settings.
            return
        try:
            startup.apply(cfg.start_with_windows)
        except OSError:
            log.exception("could not update the startup entry")

    def quit(self) -> None:
        log.info("quit requested")
        self.tray.stop()
        self.app.stop()
        self.root.quit()
