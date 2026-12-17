"""Pending set + one worker thread (PRD §7.2).

Watcher events only call `add()`, which records the path and wakes the thread. The thread
sleeps on a condition variable until the earliest pending check is due, so with nothing
pending it uses no CPU at all.
"""

from __future__ import annotations

import logging
import os
import stat
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .config import Config
from .mover import MoveEntry, MoveLog, move_to
from .readiness import (
    LOCK_GIVE_UP_S,
    ZERO_BYTE_GRACE_S,
    backoff_delay,
    has_temp_sibling,
    is_hidden_or_system,
    is_ignored_name,
    is_locked,
    is_temp_name,
)

log = logging.getLogger(__name__)

OnMoved = Callable[[MoveEntry, str], None]


def _key(path: str | os.PathLike) -> str:
    return os.path.normcase(os.path.abspath(path))


@dataclass
class _Pending:
    path: str
    next_check: float
    sig: tuple[int, int] | None = None  # (size, mtime_ns) last observed
    sig_since: float = 0.0  # when that signature was first seen
    zero_since: float | None = None
    lock_attempts: int = 0
    lock_since: float | None = None
    touched: bool = False  # an event arrived while a check was running


class Worker:
    def __init__(
        self,
        config: Callable[[], Config],
        move_log: MoveLog,
        clock: Callable[[], float] = time.monotonic,
        on_moved: OnMoved | None = None,
    ):
        self._config = config
        self._log = move_log
        self._clock = clock
        self._on_moved = on_moved
        self._pending: dict[str, _Pending] = {}
        self._suppressed: dict[str, tuple[int, int]] = {}  # key -> (size, mtime_ns) to leave alone
        self._cond = threading.Condition()
        self._paused = False
        self._stop = False
        self._thread: threading.Thread | None = None

    # ----- public API -----
    def add(self, path: str | os.PathLike) -> None:
        """Called from the watcher thread: must never block on I/O."""
        k = _key(path)
        with self._cond:
            if self._paused or self._stop:
                return
            now = self._clock()
            p = self._pending.get(k)
            if p is None:
                self._pending[k] = _Pending(str(path), now)
            else:
                p.next_check = min(p.next_check, now)
                p.touched = True
            self._cond.notify()

    def suppress(self, path: str | os.PathLike) -> None:
        """Leave this file where it is (e.g. Undo just put it back) for as long as it is unchanged."""
        try:
            st = os.stat(path)
        except OSError:
            return
        with self._cond:
            self._suppressed[_key(path)] = (st.st_size, st.st_mtime_ns)

    def pause(self) -> None:
        with self._cond:
            self._paused = True
            self._pending.clear()

    def resume(self) -> None:
        with self._cond:
            self._paused = False

    @property
    def paused(self) -> bool:
        return self._paused

    def pending_count(self) -> int:
        with self._cond:
            return len(self._pending)

    def start(self) -> None:
        self._stop = False
        self._thread = threading.Thread(target=self._run, name="sorter-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        with self._cond:
            self._stop = True
            self._cond.notify_all()
        if self._thread:
            self._thread.join(timeout=5)

    # ----- loop -----
    def _run(self) -> None:
        while True:
            with self._cond:
                while not self._stop:
                    if self._pending:
                        wait = min(p.next_check for p in self._pending.values()) - self._clock()
                        if wait <= 0:
                            break
                        self._cond.wait(wait)
                    else:
                        self._cond.wait()  # idle: sleep until an event arrives
                if self._stop:
                    return
            try:
                self.run_due()
            except Exception:
                log.exception("worker pass failed")

    def run_due(self) -> None:
        """Check every pending path whose time has come. Public so tests can drive it synchronously."""
        now = self._clock()
        with self._cond:
            due = [k for k, p in self._pending.items() if p.next_check <= now]
        for k in due:
            with self._cond:
                p = self._pending.get(k)
                if p is None:
                    continue
                p.touched = False
            try:
                nxt, moved = self._check(p)
            except Exception:
                log.exception("check failed for %s", p.path)
                nxt, moved = None, False
            with self._cond:
                if self._pending.get(k) is not p:
                    continue  # cleared by pause
                if nxt is None and p.touched and not moved:
                    nxt = self._clock()  # something happened mid-check: look again
                if nxt is None:
                    del self._pending[k]
                else:
                    p.next_check = nxt

    # ----- the readiness decision for one file -----
    def _check(self, p: _Pending) -> tuple[float | None, bool]:
        """Returns (next check time or None to drop, whether the file was moved)."""
        cfg = self._config()
        path = p.path
        name = os.path.basename(path)
        folder = cfg.watched_folder
        if _key(os.path.dirname(path)) != _key(folder):
            return None, False  # non-recursive
        if is_temp_name(name, cfg.temp_extensions) or is_ignored_name(name):
            return None, False
        try:
            st = os.stat(path)
        except OSError:
            return None, False  # gone (renamed away, deleted)
        if not stat.S_ISREG(st.st_mode) or is_hidden_or_system(path, st):
            return None, False

        now = self._clock()
        debounce = cfg.debounce_ms / 1000.0
        sig = (st.st_size, st.st_mtime_ns)
        k = _key(path)
        with self._cond:
            held = self._suppressed.get(k)
            if held is not None:
                if held == sig:
                    return None, False
                del self._suppressed[k]  # replaced by something new: sort it normally
        if sig != p.sig:
            p.sig, p.sig_since = sig, now
        stable_for = now - p.sig_since

        if st.st_size == 0:
            # Firefox placeholder: the real data arrives later via x.pdf.part -> x.pdf.
            if has_temp_sibling(path, cfg.temp_extensions):
                return None, False
            if p.zero_since is None:
                p.zero_since = now
            if now - p.zero_since < ZERO_BYTE_GRACE_S:
                return p.zero_since + ZERO_BYTE_GRACE_S, False
        else:
            p.zero_since = None

        if stable_for < debounce:
            return p.sig_since + debounce, False

        if is_locked(path):
            return self._retry_locked(p, now)

        group = cfg.rules().folder_for(name)
        if group is None:
            return None, False
        try:
            dst = move_to(path, Path(folder) / group)
        except FileNotFoundError:
            return None, False
        except OSError as e:
            log.info("move of %s failed (%s); retrying", path, e)
            return self._retry_locked(p, now)

        entry = self._log.record(path, dst)
        log.info("sorted %s -> %s", name, dst)
        if self._on_moved:
            try:
                self._on_moved(entry, group)
            except Exception:
                log.exception("on_moved callback failed")
        return None, True

    def _retry_locked(self, p: _Pending, now: float) -> tuple[float | None, bool]:
        if p.lock_since is None:
            p.lock_since = now
        if now - p.lock_since >= LOCK_GIVE_UP_S:
            log.warning("giving up on %s: still locked after %.0f s", p.path, now - p.lock_since)
            return None, False
        delay = backoff_delay(p.lock_attempts)
        p.lock_attempts += 1
        return now + delay, False
