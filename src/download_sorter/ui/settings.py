"""Settings: watched folder, toggles, debounce, and the groups editor (drag extensions between groups)."""

from __future__ import annotations

import logging
import tkinter as tk
from pathlib import Path
from tkinter import filedialog

import customtkinter as ctk

from .. import groups_edit as ge
from .. import startup
from ..config import ConfigError, from_dict
from .common import CARD, CHIP, ERROR, MUTED, OK, font

log = logging.getLogger(__name__)
CHIP_COLUMNS = 7


class SettingsView:
    def __init__(self, parent, app, gui):
        self.app, self.gui = app, gui
        self.draft = app.get_config().copy()
        self._drag = None
        self._ghost = None
        self._cards: dict[str, int] = {}  # widget path -> group index, for drop targets
        self._name_entries: list[tuple[ctk.CTkEntry, ctk.CTkEntry]] = []

        self.body = ctk.CTkScrollableFrame(parent)
        self.body.pack(fill="both", expand=True, padx=4, pady=(4, 0))
        self.body.grid_columnconfigure(1, weight=1)
        self._build_general()
        self.groups_frame = ctk.CTkFrame(self.body, fg_color="transparent")
        self.groups_frame.grid(row=20, column=0, columnspan=3, sticky="ew")
        self.groups_frame.grid_columnconfigure(0, weight=1)
        add = ctk.CTkFrame(self.body, fg_color="transparent")
        add.grid(row=21, column=0, columnspan=3, sticky="w", pady=(4, 12))
        self.new_group = ctk.CTkEntry(add, placeholder_text="New group name", width=200)
        self.new_group.pack(side="left")
        self.new_group.bind("<Return>", lambda e: self.add_group())
        ctk.CTkButton(add, text="Add group", width=100, command=self.add_group).pack(side="left", padx=8)

        footer = ctk.CTkFrame(parent, fg_color="transparent")
        footer.pack(fill="x", padx=4, pady=8)
        self.message = ctk.CTkLabel(footer, text="", anchor="w", wraplength=480, justify="left")
        self.message.pack(side="left", fill="x", expand=True)
        ctk.CTkButton(footer, text="Save", width=100, command=self.save).pack(side="right")
        ctk.CTkButton(footer, text="Revert", width=90, fg_color="transparent", border_width=1,
                      text_color=("gray10", "gray90"), command=self.revert).pack(side="right", padx=8)
        self.load_values()

    # ---------- general settings ----------
    def _section(self, row, text):
        ctk.CTkLabel(self.body, text=text, font=font(15, True), anchor="w").grid(
            row=row, column=0, columnspan=3, sticky="w", pady=(14, 6), padx=4)

    def _build_general(self):
        b = self.body
        self._section(0, "Watched folder")
        self.folder = ctk.CTkEntry(b)
        self.folder.grid(row=1, column=0, columnspan=2, sticky="ew", padx=4)
        ctk.CTkButton(b, text="Browse…", width=90, command=self.browse).grid(row=1, column=2, padx=4)

        self._section(2, "Behaviour")
        self.toasts = ctk.CTkSwitch(b, text="Show a notification when files are sorted")
        self.toasts.grid(row=3, column=0, columnspan=3, sticky="w", padx=4, pady=3)
        self.start_win = ctk.CTkSwitch(b, text="Start with Windows (in the tray, no window)")
        self.start_win.grid(row=4, column=0, columnspan=3, sticky="w", padx=4, pady=3)
        self.sort_startup = ctk.CTkSwitch(b, text="Also sort files already in the folder when the app starts")
        self.sort_startup.grid(row=5, column=0, columnspan=3, sticky="w", padx=4, pady=3)
        other = ctk.CTkFrame(b, fg_color="transparent")
        other.grid(row=6, column=0, columnspan=3, sticky="w", padx=4, pady=3)
        self.other_on = ctk.CTkSwitch(other, text="Put unrecognised files in a folder named")
        self.other_on.pack(side="left")
        self.other_folder = ctk.CTkEntry(other, width=140)
        self.other_folder.pack(side="left", padx=8)
        deb = ctk.CTkFrame(b, fg_color="transparent")
        deb.grid(row=7, column=0, columnspan=3, sticky="w", padx=4, pady=3)
        ctk.CTkLabel(deb, text="Wait until a file is unchanged for").pack(side="left")
        self.debounce = ctk.CTkEntry(deb, width=70)
        self.debounce.pack(side="left", padx=6)
        ctk.CTkLabel(deb, text="ms before moving it (default 250)").pack(side="left")

        self._section(8, "Groups")
        ctk.CTkLabel(b, text="Drag an extension onto another group to move it, or right-click it. "
                     "Group and folder names are saved when you press Save.",
                     text_color=MUTED, anchor="w", justify="left", wraplength=640).grid(
            row=9, column=0, columnspan=3, sticky="w", padx=4, pady=(0, 6))

    def browse(self):
        d = filedialog.askdirectory(initialdir=self.folder.get() or str(Path.home()), title="Folder to keep tidy")
        if d:
            self.folder.delete(0, "end")
            self.folder.insert(0, str(Path(d)))

    @staticmethod
    def _set_switch(sw, on):
        sw.select() if on else sw.deselect()

    @staticmethod
    def _set_entry(e, text):
        e.delete(0, "end")
        e.insert(0, text)

    def load_values(self):
        d = self.draft
        self._set_entry(self.folder, d.watched_folder)
        self._set_switch(self.toasts, d.toasts_enabled)
        self._set_switch(self.start_win, d.start_with_windows)
        self._set_switch(self.sort_startup, d.sort_existing_on_startup)
        self._set_switch(self.other_on, d.other_enabled)
        self._set_entry(self.other_folder, d.other_folder)
        self._set_entry(self.debounce, str(d.debounce_ms))
        self.render_groups()

    # ---------- groups editor ----------
    def render_groups(self):
        for w in self.groups_frame.winfo_children():
            w.destroy()
        self._cards.clear()
        self._name_entries.clear()
        for i, g in enumerate(self.draft.groups):
            card = ctk.CTkFrame(self.groups_frame, fg_color=CARD, corner_radius=8)
            card.grid(row=i, column=0, sticky="ew", pady=4, padx=2)
            card.grid_columnconfigure(3, weight=1)
            self._cards[str(card)] = i
            ctk.CTkLabel(card, text="Name").grid(row=0, column=0, padx=(10, 4), pady=(8, 4))
            name = ctk.CTkEntry(card, width=150)
            name.insert(0, g.name)
            name.grid(row=0, column=1, pady=(8, 4))
            ctk.CTkLabel(card, text="Folder").grid(row=0, column=2, padx=(12, 4), pady=(8, 4), sticky="e")
            folder = ctk.CTkEntry(card, width=150)
            folder.insert(0, g.folder)
            folder.grid(row=0, column=3, pady=(8, 4), sticky="w")
            ctk.CTkButton(card, text="Delete group", width=100, fg_color="transparent", border_width=1,
                          text_color=ERROR, command=lambda i=i: self.delete_group(i)).grid(
                row=0, column=4, padx=10, pady=(8, 4))
            self._name_entries.append((name, folder))

            chips = ctk.CTkFrame(card, fg_color="transparent")
            chips.grid(row=1, column=0, columnspan=5, sticky="ew", padx=8)
            for j, ext in enumerate(g.extensions):
                self._chip(chips, i, ext).grid(row=j // CHIP_COLUMNS, column=j % CHIP_COLUMNS, padx=3, pady=3, sticky="w")
            if not g.extensions:
                ctk.CTkLabel(chips, text="No extensions yet: drop one here or add below.", text_color=MUTED).grid(
                    row=0, column=0, sticky="w", padx=3)
            add = ctk.CTkEntry(card, placeholder_text="Add extension, e.g. jxl", width=200)
            add.grid(row=2, column=0, columnspan=3, sticky="w", padx=10, pady=(4, 10))
            add.bind("<Return>", lambda e, i=i, w=add: self.add_extension(i, w.get()))
            ctk.CTkButton(card, text="Add", width=60, command=lambda i=i, w=add: self.add_extension(i, w.get())).grid(
                row=2, column=3, sticky="w", pady=(4, 10))

    def _chip(self, parent, gi, ext):
        chip = ctk.CTkFrame(parent, fg_color=CHIP, corner_radius=12)
        label = ctk.CTkLabel(chip, text=ext, cursor="fleur")
        label.pack(side="left", padx=(10, 2), pady=1)
        ctk.CTkButton(chip, text="×", width=20, height=20, fg_color="transparent", text_color=MUTED,
                      hover_color=("gray75", "gray35"), command=lambda: self.remove_extension(gi, ext)).pack(
            side="left", padx=(0, 4))
        for w in (chip, label):
            w.bind("<ButtonPress-1>", lambda e: self._drag_start(e, gi, ext))
            w.bind("<B1-Motion>", self._drag_motion)
            w.bind("<ButtonRelease-1>", self._drag_end)
            w.bind("<Button-3>", lambda e: self._context_menu(e, gi, ext))
        return chip

    def _context_menu(self, event, gi, ext):
        menu = tk.Menu(self.body, tearoff=0)
        sub = tk.Menu(menu, tearoff=0)
        for i, g in enumerate(self.draft.groups):
            if i != gi:
                sub.add_command(label=g.name, command=lambda i=i: self.move_extension(ext, i))
        menu.add_cascade(label=f"Move .{ext} to", menu=sub)
        menu.add_command(label=f"Remove .{ext}", command=lambda: self.remove_extension(gi, ext))
        menu.tk_popup(event.x_root, event.y_root)

    def _drag_start(self, event, gi, ext):
        self._drag = (gi, ext)

    def _drag_motion(self, event):
        if not self._drag:
            return
        if self._ghost is None:
            self._ghost = tk.Toplevel(self.body)
            self._ghost.overrideredirect(True)
            self._ghost.attributes("-topmost", True)
            tk.Label(self._ghost, text=f".{self._drag[1]}", bg="#2563eb", fg="white", padx=8, pady=2).pack()
        self._ghost.geometry(f"+{event.x_root + 12}+{event.y_root + 8}")

    def _drag_end(self, event):
        drag, self._drag = self._drag, None
        if self._ghost is not None:
            self._ghost.destroy()
            self._ghost = None
        if not drag:
            return
        target = self.group_at(event.x_root, event.y_root)
        if target is not None and target != drag[0]:
            self.move_extension(drag[1], target)

    def group_at(self, x_root, y_root):
        w = self.body.winfo_containing(x_root, y_root)
        while w is not None:
            if str(w) in self._cards:
                return self._cards[str(w)]
            w = w.master
        return None

    def _sync_names(self):
        """Copy name/folder entries into the draft before re-rendering, so typing is not lost."""
        for g, (name, folder) in zip(self.draft.groups, self._name_entries):
            g.name, g.folder = name.get().strip(), folder.get().strip()

    def _edit(self, fn, ok_message=None):
        self._sync_names()
        try:
            result = fn()
        except ValueError as e:
            self.show(str(e), error=True)
            return
        self.render_groups()
        self.show(ok_message(result) if callable(ok_message) else (ok_message or "Unsaved changes."), error=False)

    def add_extension(self, gi, text):
        name = self.draft.groups[gi].name
        self._edit(lambda: ge.add_extension(self.draft, gi, text),
                   lambda moved_from: f"Moved from {moved_from} to {name}. Unsaved." if moved_from else "Unsaved changes.")

    def remove_extension(self, gi, ext):
        self._edit(lambda: ge.remove_extension(self.draft, gi, ext))

    def move_extension(self, ext, to_index):
        self._edit(lambda: ge.move_extension(self.draft, ext, to_index),
                   f".{ext} → {self.draft.groups[to_index].name}. Unsaved.")

    def add_group(self):
        name = self.new_group.get()
        self._edit(lambda: ge.add_group(self.draft, name))
        if self.message.cget("text_color") != ERROR:
            self.new_group.delete(0, "end")

    def delete_group(self, gi):
        self._edit(lambda: ge.delete_group(self.draft, gi),
                   f"Deleted {self.draft.groups[gi].name}; its files will go to Other. Unsaved.")

    # ---------- save / revert ----------
    def show(self, text, error=False):
        self.message.configure(text=text, text_color=ERROR if error else MUTED)

    def collect(self):
        """Read the form into a validated Config, or raise ValueError with a message for the user."""
        self._sync_names()
        d = self.draft
        folder = self.folder.get().strip()
        if not folder or not Path(folder).is_dir():
            raise ValueError(f"The watched folder does not exist: {folder or '(empty)'}")
        try:
            debounce = int(self.debounce.get().strip())
        except ValueError:
            raise ValueError("The wait time must be a whole number of milliseconds.") from None
        names = [g.name.lower() for g in d.groups]
        dupes = {n for n in names if names.count(n) > 1}
        if dupes:
            raise ValueError(f"Two groups share the name {dupes.pop()!r}.")
        data = d.to_dict()
        data.update(
            watched_folder=folder,
            toasts_enabled=bool(self.toasts.get()),
            start_with_windows=bool(self.start_win.get()),
            sort_existing_on_startup=bool(self.sort_startup.get()),
            other_enabled=bool(self.other_on.get()),
            other_folder=self.other_folder.get().strip(),
            debounce_ms=debounce,
        )
        try:
            return from_dict(data)
        except ConfigError as e:
            raise ValueError(str(e).replace("debounce_ms", "The wait time")) from None

    def save(self):
        try:
            cfg = self.collect()
        except ValueError as e:
            self.show(str(e), error=True)
            return
        old = self.app.get_config()
        if cfg.start_with_windows != old.start_with_windows or (cfg.start_with_windows and not startup.is_enabled()):
            try:
                startup.apply(cfg.start_with_windows)
            except OSError:
                log.exception("could not change the startup entry")
                self.show("Saved, but Windows refused the start-up setting change.", error=True)
        self.app.update_config(cfg)
        self.draft = self.app.get_config().copy()
        self.load_values()
        self.message.configure(text="Saved. The next download uses these settings.", text_color=OK)

    def revert(self):
        self.draft = self.app.get_config().copy()
        self.load_values()
        self.show("Changes discarded.")
