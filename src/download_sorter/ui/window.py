"""Main window (V0.3: status + pause only; activity, cleanup and settings arrive in V0.4)."""

from __future__ import annotations

import customtkinter as ctk


class MainWindow:
    def __init__(self, root, app, gui):
        self.app, self.gui = app, gui
        self.top = ctk.CTkToplevel(root)
        self.top.title("Download Sorter")
        self.top.geometry("520x160")
        self.top.protocol("WM_DELETE_WINDOW", self.hide)  # closing hides to tray
        self.status = ctk.CTkLabel(self.top, text="", anchor="w")
        self.status.pack(fill="x", padx=16, pady=(16, 8))
        self.pause = ctk.CTkSwitch(self.top, text="Pause sorting", command=self._toggle)
        self.pause.pack(anchor="w", padx=16)
        app.state_listeners.append(lambda: gui.post(self.refresh))
        self.refresh()

    def _toggle(self):
        self.app.set_paused(bool(self.pause.get()))

    def refresh(self):
        cfg = self.app.get_config()
        state = "Paused" if self.app.paused else "Active"
        self.status.configure(text=f"Watching {cfg.watched_folder} · {state}")
        self.pause.select() if self.app.paused else self.pause.deselect()

    def show(self):
        self.top.deiconify()
        self.top.lift()
        self.top.focus_force()

    def hide(self):
        self.top.withdraw()
