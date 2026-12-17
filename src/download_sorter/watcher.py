"""watchdog (ReadDirectoryChangesW) -> worker pending set. Non-recursive."""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path
from typing import Callable

from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers.api import BaseObserver
from watchdog.observers.read_directory_changes import WindowsApiEmitter
from watchdog.observers.winapi import DirectoryChangeReader

log = logging.getLogger(__name__)

RETRY_INTERVAL_S = 10.0
IDLE_WAIT_S = 1.0  # how long one emitter wait may block (same as watchdog's default)
DRAIN_S = 0.02  # after the first change arrives, collect follow-ups this long, then deliver


class _LowLatencyReader(DirectoryChangeReader):
    """watchdog's reader batches events for a full `timeout` (1 s) after the first one arrives,
    which alone would break the 1 s latency budget. Lowering the timeout instead makes the idle
    thread wake many times a second (measured ~0.15% CPU at 100 ms). So: block up to 1 s for the
    first buffer, then drain only briefly.

    Depends on watchdog internals (`_buf_queue`); watchdog is pinned <8 in pyproject.toml and
    the latency integration test guards this.
    """

    def get_events(self, timeout):
        q = self._buf_queue
        with q.not_empty:
            if not q.queue:  # the mutex is held, so read the deque directly
                q.not_empty.wait(timeout)
        return super().get_events(DRAIN_S)


class _LowLatencyEmitter(WindowsApiEmitter):
    def on_thread_start(self) -> None:
        with self._lock:
            reader = _LowLatencyReader(
                self.watch.path, recursive=self.watch.is_recursive, notify_filter=self.notify_filter
            )
            self._reader = reader
        reader.start()


class _Observer(BaseObserver):
    def __init__(self) -> None:
        super().__init__(_LowLatencyEmitter, timeout=IDLE_WAIT_S)


class _Handler(FileSystemEventHandler):
    def __init__(self, on_path: Callable[[str], None]):
        self._on_path = on_path

    def on_created(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._on_path(os.fsdecode(event.src_path))

    def on_moved(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._on_path(os.fsdecode(event.dest_path))

    def on_modified(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._on_path(os.fsdecode(event.src_path))


class Watcher:
    """Watches one folder; if it is unavailable (e.g. OneDrive offline), retries every 10 s."""

    def __init__(self, folder: Path | str, on_path: Callable[[str], None], retry_interval: float = RETRY_INTERVAL_S):
        self.folder = Path(folder)
        self._retry_interval = retry_interval
        self._on_path = on_path
        self._observer: _Observer | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._health: threading.Thread | None = None

    @property
    def active(self) -> bool:
        obs = self._observer
        return bool(obs and obs.is_alive() and all(e.is_alive() for e in obs.emitters))

    def start(self) -> None:
        self._stop.clear()
        self._try_start()
        self._health = threading.Thread(target=self._health_loop, name="watch-health", daemon=True)
        self._health.start()

    def stop(self) -> None:
        self._stop.set()
        self._stop_observer()
        if self._health:
            self._health.join(timeout=2)

    def set_folder(self, folder: Path | str) -> None:
        folder = Path(folder)
        if folder == self.folder:
            return
        self.folder = folder
        self._stop_observer()
        self._try_start()

    def _try_start(self) -> bool:
        with self._lock:
            if self._stop.is_set():
                return False
            if not self.folder.is_dir():
                log.warning("watched folder %s unavailable; retrying in %.0f s", self.folder, self._retry_interval)
                return False
            obs = _Observer()
            obs.schedule(_Handler(self._on_path), str(self.folder), recursive=False)
            try:
                obs.start()
            except OSError:
                log.exception("could not watch %s", self.folder)
                return False
            self._observer = obs
            log.info("watching %s", self.folder)
            return True

    def _stop_observer(self) -> None:
        with self._lock:
            obs, self._observer = self._observer, None
        if obs:
            obs.stop()
            obs.join(timeout=2)

    def _health_loop(self) -> None:
        # Wakes once every 10 s: negligible, and it is how we recover a lost watch.
        while not self._stop.wait(self._retry_interval):
            if not self.active or not self.folder.is_dir():
                if self._observer:
                    log.warning("watch on %s lost; restarting", self.folder)
                self._stop_observer()
                self._try_start()
