"""Wires config, move log, worker and watcher together. Shared by headless and tray modes."""

from __future__ import annotations

import logging
import logging.handlers
import sys
import threading
from pathlib import Path
from typing import Callable

from .config import Config, app_dir, load_config, save_config
from .mover import MoveEntry, MoveLog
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
        if folder_override:  # for this run only; never written to config.json
            self._config.watched_folder = folder_override
        self._config_lock = threading.Lock()
        self.move_log = MoveLog(self.data_dir / "moves.jsonl")
        self.moved_listeners: list[Callable[[MoveEntry, str], None]] = []
        self.worker = Worker(self.get_config, self.move_log, on_moved=self._on_moved)
        self.watcher = Watcher(self._config.watched_folder, self.worker.add)

    def get_config(self) -> Config:
        return self._config

    def update_config(self, cfg: Config) -> None:
        """Apply new settings immediately (next file uses them) and persist."""
        with self._config_lock:
            old = self._config
            self._config = cfg
            save_config(cfg, self.config_path)
        if cfg.watched_folder != old.watched_folder:
            self.worker.pause()
            self.watcher.set_folder(cfg.watched_folder)
            self.worker.resume()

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

    def stop(self) -> None:
        self.watcher.stop()
        self.worker.stop()
        log.info("stopped")
