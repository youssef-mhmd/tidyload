"""Main window: status + pause, Activity tab, Settings tab. Closing hides it to the tray."""

from __future__ import annotations

import customtkinter as ctk

from .activity import ActivityView
from .cleanup_dialog import CleanupDialog
from .common import font
from .settings import SettingsView


class MainWindow:
    def __init__(self, root, app, gui):
        self.root, self.app, self.gui = root, app, gui
        ctk.set_appearance_mode("system")
        self.top = ctk.CTkToplevel(root)
        self.top.withdraw()  # built hidden; show() reveals it
        self.top.title("Download Sorter")
        self.top.geometry("820x620")
        self.top.minsize(660, 480)
        self.top.protocol("WM_DELETE_WINDOW", self.hide)
        ico = getattr(gui, "ico_path", None)
        if ico:
            self.top.after(250, lambda: self.top.iconbitmap(str(ico)))  # CTkToplevel resets its icon at ~200 ms

        header = ctk.CTkFrame(self.top, fg_color="transparent")
        header.pack(fill="x", padx=16, pady=(14, 4))
        self.dot = ctk.CTkLabel(header, text="●", font=font(16))
        self.dot.pack(side="left")
        self.status = ctk.CTkLabel(header, text="", anchor="w", font=font(13))
        self.status.pack(side="left", fill="x", expand=True, padx=6)
        self.pause = ctk.CTkSwitch(header, text="Pause sorting", command=self._toggle)
        self.pause.pack(side="right")

        tabs = ctk.CTkTabview(self.top)
        tabs.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        self.activity = ActivityView(tabs.add("Activity"), app, gui, self)
        self.settings = SettingsView(tabs.add("Settings"), app, gui)
        self.tabs = tabs

        app.state_listeners.append(lambda: gui.post(self.refresh))
        self.refresh()

    def _toggle(self):
        self.app.set_paused(bool(self.pause.get()))

    def refresh(self):
        cfg = self.app.get_config()
        paused = self.app.paused
        state = "Paused: new downloads stay where they are" if paused else "Active"
        self.status.configure(text=f"Watching {cfg.watched_folder}  ·  {state}")
        self.dot.configure(text_color=("#b45309", "#fbbf24") if paused else ("#15803d", "#4ade80"))
        self.pause.select() if paused else self.pause.deselect()

    def open_cleanup(self):
        CleanupDialog(self.top, self.app, self.gui, on_done=self.activity.set_message)

    def show(self):
        self.activity.refresh()
        self.top.deiconify()
        self.top.lift()
        self.top.focus_force()

    def hide(self):
        self.top.withdraw()
