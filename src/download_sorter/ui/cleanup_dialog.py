"""Cleanup preview: what would move where, counts per group, then Organize."""

from __future__ import annotations

import customtkinter as ctk

from .common import MUTED, font, plural, run_bg

MAX_PREVIEW_ROWS = 300  # keep the dialog fast on a huge Downloads folder


class CleanupDialog:
    def __init__(self, root, app, gui, on_done):
        self.app, self.gui, self.on_done = app, gui, on_done
        self.plan = None
        self.top = ctk.CTkToplevel(root)
        self.top.title("Clean up Downloads")
        self.top.geometry("560x520")
        self.top.minsize(420, 320)
        self.top.protocol("WM_DELETE_WINDOW", self.close)
        self.title = ctk.CTkLabel(self.top, text="Looking at your Downloads folder…", font=font(16, True), anchor="w")
        self.title.pack(fill="x", padx=16, pady=(16, 4))
        self.counts = ctk.CTkLabel(self.top, text="", text_color=MUTED, anchor="w", justify="left", wraplength=520)
        self.counts.pack(fill="x", padx=16)
        self.list = ctk.CTkScrollableFrame(self.top)
        self.list.pack(fill="both", expand=True, padx=16, pady=12)
        self.list.grid_columnconfigure(0, weight=1)
        buttons = ctk.CTkFrame(self.top, fg_color="transparent")
        buttons.pack(fill="x", padx=16, pady=(0, 16))
        self.organize = ctk.CTkButton(buttons, text="Organize", state="disabled", command=self.apply)
        self.organize.pack(side="right")
        ctk.CTkButton(buttons, text="Cancel", fg_color="transparent", border_width=1, text_color=("gray10", "gray90"),
                      command=self.close).pack(side="right", padx=8)
        self.top.after(100, self._modal)
        run_bg(gui, app.cleanup_plan, self.show_plan)

    def _modal(self):
        try:
            self.top.transient(self.top.master)
            self.top.lift()
            self.top.grab_set()
        except Exception:
            pass

    def show_plan(self, plan):
        self.plan = plan
        n = len(plan.items)
        if n == 0:
            self.title.configure(text="Nothing to sort")
            self.counts.configure(text="Every file in Downloads is already sorted, still downloading, or in use.")
            self.organize.configure(text="Close", state="normal", command=self.close)
            return
        self.title.configure(text=f"{plural(n, 'file')} will be moved")
        self.counts.configure(text="  ·  ".join(f"{g} {c}" for g, c in plan.counts().items()))
        for i, item in enumerate(plan.items[:MAX_PREVIEW_ROWS]):
            ctk.CTkLabel(self.list, text=item.path.name, anchor="w").grid(row=i, column=0, sticky="ew", padx=4)
            ctk.CTkLabel(self.list, text=f"→ {item.group}", text_color=MUTED, anchor="e").grid(row=i, column=1, sticky="e", padx=4)
        if n > MAX_PREVIEW_ROWS:
            ctk.CTkLabel(self.list, text=f"…and {n - MAX_PREVIEW_ROWS} more", text_color=MUTED).grid(
                row=MAX_PREVIEW_ROWS, column=0, columnspan=2, pady=6)
        self.organize.configure(text=f"Organize {plural(n, 'file')}", state="normal")

    def apply(self):
        self.organize.configure(state="disabled", text="Organizing…")
        run_bg(self.gui, lambda: self.app.cleanup_apply(self.plan), self._applied)

    def _applied(self, result):
        msg = f"Moved {plural(result.moved, 'file')}. Undo last batch puts them back."
        if result.skipped:
            msg += f" {result.skipped} had already gone."
        if result.failed:
            msg += f" {result.failed} could not be moved."
        self.on_done(msg)
        self.close()

    def close(self):
        try:
            self.top.grab_release()
        except Exception:
            pass
        self.top.destroy()
