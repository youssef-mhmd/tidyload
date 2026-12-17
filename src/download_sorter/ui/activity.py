"""Recent activity: the last 50 moves with per-row Undo, plus Cleanup and Undo last batch."""

from __future__ import annotations

from pathlib import Path

import customtkinter as ctk

from .common import MUTED, OK, format_time, font, plural, run_bg

MAX_ROWS = 50
REFRESH_DELAY_MS = 150  # coalesce bursts (500 files) into one redraw


class _Row:
    def __init__(self, parent, on_undo):
        self.frame = ctk.CTkFrame(parent, fg_color="transparent")
        self.frame.grid_columnconfigure(0, weight=1)
        self.name = ctk.CTkLabel(self.frame, text="", font=font(13, bold=True), anchor="w")
        self.name.grid(row=0, column=0, sticky="ew", padx=(4, 8))
        self.detail = ctk.CTkLabel(self.frame, text="", text_color=MUTED, anchor="w", font=font(12))
        self.detail.grid(row=1, column=0, sticky="ew", padx=(4, 8))
        self.undo = ctk.CTkButton(self.frame, text="Undo", width=72, command=lambda: on_undo(self.entry_id))
        self.undo.grid(row=0, column=1, rowspan=2, padx=4, pady=4)
        self.entry_id = None

    def show(self, entry):
        self.entry_id = entry.id
        src, dst = Path(entry.src), Path(entry.dst)
        self.name.configure(text=dst.name)
        self.detail.configure(text=f"{src.parent.name} → {dst.parent.name}  ·  {format_time(entry.time)}")
        if entry.undone:
            self.undo.configure(text="Undone", state="disabled")
        else:
            self.undo.configure(text="Undo", state="normal")


class ActivityView:
    def __init__(self, parent, app, gui, window):
        self.app, self.gui, self.window = app, gui, window
        bar = ctk.CTkFrame(parent, fg_color="transparent")
        bar.pack(fill="x", padx=4, pady=(4, 8))
        ctk.CTkButton(bar, text="Clean up Downloads…", command=window.open_cleanup).pack(side="left")
        self.undo_batch = ctk.CTkButton(bar, text="Undo last batch", command=self.undo_last, fg_color="transparent",
                                        border_width=1, text_color=("gray10", "gray90"))
        self.undo_batch.pack(side="left", padx=8)
        self.message = ctk.CTkLabel(bar, text="", text_color=OK, anchor="w")
        self.message.pack(side="left", fill="x", expand=True, padx=8)

        self.list = ctk.CTkScrollableFrame(parent)
        self.list.pack(fill="both", expand=True, padx=4, pady=(0, 4))
        self.list.grid_columnconfigure(0, weight=1)
        self.empty = ctk.CTkLabel(
            self.list, text="Nothing sorted yet.\nFinished downloads will show up here.", text_color=MUTED, justify="center"
        )
        self.rows: list[_Row] = []
        self._scheduled = False
        app.move_log.subscribe(lambda: gui.post(self.schedule_refresh))
        self.refresh()

    def schedule_refresh(self):
        if not self._scheduled:
            self._scheduled = True
            self.list.after(REFRESH_DELAY_MS, self.refresh)

    def refresh(self):
        self._scheduled = False
        entries = self.app.move_log.entries()[-MAX_ROWS:][::-1]
        while len(self.rows) < len(entries):
            self.rows.append(_Row(self.list, self.undo_entry))
        for i, row in enumerate(self.rows):
            if i < len(entries):
                row.show(entries[i])
                row.frame.grid(row=i, column=0, sticky="ew", pady=1)
            else:
                row.frame.grid_remove()
        if entries:
            self.empty.grid_remove()
        else:
            self.empty.grid(row=0, column=0, pady=40)
        self.undo_batch.configure(state="normal" if self.app.move_log.undoable_batches() else "disabled")

    def set_message(self, text: str):
        self.message.configure(text=text)

    def undo_entry(self, entry_id):
        run_bg(self.gui, lambda: self.app.undo_entry(entry_id), self._undone)

    def undo_last(self):
        self.undo_batch.configure(state="disabled")
        run_bg(self.gui, self.app.undo_last, self._undone)

    def _undone(self, r):
        if r.restored == r.skipped == r.failed == 0:
            self.set_message("Nothing to undo.")
            return
        parts = [f"Put back {plural(r.restored, 'file')}."]
        if r.skipped:
            parts.append(f"{plural(r.skipped, 'file')} skipped: no longer where they were sorted to.")
        if r.failed:
            parts.append(f"{plural(r.failed, 'file')} could not be moved (in use?).")
        self.set_message(" ".join(parts))
        self.refresh()
