"""Wires config, move log, worker and watcher together. Shared by headless and tray modes."""

from __future__ import annotations

import logging
import logging.handlers
import sys
import threading
from pathlib import Path
from typing import Callable

from .cleanup import CleanupResult, Plan, apply_plan, make_plan
from .config import Config, app_dir, load_config, save_config
from .mover import MoveEntry, MoveLog, UndoResult
from .watcher import Watcher
from .worker import Worker

log = logging.getLogger(__name__)


def setup_logging(data_dir: Path, console: bool = False, level: int = logging.INFO) -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    root = logging.getLogger()
    root.setLevel(level)
    fmt = logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s")
    fh = logging.handlers.RotatingFileHandler(data_dir / "app.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    fh.setFormatter(fmt)
    root.addHandler(fh)
    if console and sys.stderr:
        sh = logging.StreamHandler()
        sh.setFormatter(fmt)
        root.addHandler(sh)


class App:
    def __init__(self, data_dir: Path | None = None, folder_override: str | None = None):
        self.data_dir = Path(data_dir) if data_dir else app_dir()
        self.config_path = self.data_dir / "config.json"
        self.first_run = not self.config_path.exists()
        self._config = load_config(self.config_path)
        if self.first_run:
            save_config(self._config, self.config_path)
        self._saved_folder = self._config.watched_folder
        self._override = folder_override
        if folder_override:  # for this run only; never written to config.json
            self._config.watched_folder = folder_override
        self._config_lock = threading.Lock()
        self.move_log = MoveLog(self.data_dir / "moves.jsonl")
        self.moved_listeners: list[Callable[[MoveEntry, str], None]] = []
        self.worker = Worker(self.get_config, self.move_log, on_moved=self._on_moved)
        self.watcher = Watcher(self._config.watched_folder, self.worker.add)
        self.state_listeners: list[Callable[[], None]] = []  # pause/resume, config changes

    def get_config(self) -> Config:
        return self._config

    def update_config(self, cfg: Config) -> None:
        """Apply new settings immediately (next file uses them) and persist."""
        with self._config_lock:
            old = self._config
            self._config = cfg
            to_save = cfg
            if self._override and cfg.watched_folder == self._override:
                to_save = cfg.copy()
                to_save.watched_folder = self._saved_folder
            else:
                self._override = None
            save_config(to_save, self.config_path)
        if cfg.watched_folder != old.watched_folder:
            was_paused = self.worker.paused
            self.worker.pause()
            self.watcher.set_folder(cfg.watched_folder)
            if not was_paused:
                self.worker.resume()
        self._state_changed()

    # ----- operations used by tray and window -----
    @property
    def paused(self) -> bool:
        return self.worker.paused

    def set_paused(self, paused: bool) -> None:
        # Files that arrive while paused are not sorted later: use Cleanup for those.
        self.worker.pause() if paused else self.worker.resume()
        log.info("sorting %s", "paused" if paused else "resumed")
        self._state_changed()

    def undo_last(self) -> UndoResult:
        return self.move_log.undo_last(on_restored=self.worker.suppress)

    def undo_batch(self, batch_id: str) -> UndoResult:
        return self.move_log.undo_batch(batch_id, on_restored=self.worker.suppress)

    def undo_entry(self, entry_id: str) -> UndoResult:
        return self.move_log.undo_entry(entry_id, on_restored=self.worker.suppress)

    def cleanup_plan(self) -> Plan:
        return make_plan(self._config)

    def cleanup_apply(self, plan: Plan) -> CleanupResult:
        return apply_plan(plan, self.move_log)

    def _state_changed(self) -> None:
        for fn in list(self.state_listeners):
            try:
                fn()
            except Exception:
                log.exception("state listener failed")

    def _on_moved(self, entry: MoveEntry, group: str) -> None:
        for fn in list(self.moved_listeners):
            try:
                fn(entry, group)
            except Exception:
                log.exception("moved listener failed")

    def start(self) -> None:
        log.info("starting; watching %s", self._config.watched_folder)
        self.worker.start()
        self.watcher.start()
        if self._config.sort_existing_on_startup:
            threading.Thread(target=lambda: self.cleanup_apply(self.cleanup_plan()), daemon=True).start()

    def stop(self) -> None:
        self.watcher.stop()
        self.worker.stop()
        log.info("stopped")
