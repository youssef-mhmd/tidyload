"""Collision-safe moves, the move log (moves.jsonl), batching and undo."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path

from .rules import split_name

log = logging.getLogger(__name__)

AUTO_BATCH_WINDOW_S = 2.0
UNDOABLE_BATCHES = 20
MAX_LOG_LINES = 5000
_MAX_SUFFIX = 10_000


def _candidate(directory: Path, filename: str, n: int) -> Path:
    if n == 0:
        return directory / filename
    stem, suffix = split_name(filename)
    return directory / f"{stem} ({n}){suffix}"


def free_name(directory: Path | str, filename: str) -> Path:
    """First path among name, name (1), name (2), ... that does not exist yet."""
    directory = Path(directory)
    for n in range(_MAX_SUFFIX):
        p = _candidate(directory, filename, n)
        if not os.path.lexists(p):
            return p
    raise FileExistsError(f"no free name for {filename} in {directory}")


def move_to(src: Path | str, directory: Path | str, filename: str | None = None) -> Path:
    """Move src into directory under filename (default: src's name), never overwriting.

    Uses os.rename, which on Windows refuses to replace an existing file, so a name
    taken between the check and the move raises FileExistsError and we try the next number.
    """
    src = Path(src)
    directory = Path(directory)
    filename = filename or src.name
    if not src.exists():
        raise FileNotFoundError(src)
    directory.mkdir(parents=True, exist_ok=True)
    for n in range(_MAX_SUFFIX):
        dst = _candidate(directory, filename, n)
        if os.path.lexists(dst):
            continue
        try:
            os.rename(src, dst)
        except FileExistsError:
            continue
        return dst
    raise FileExistsError(f"no free name for {filename} in {directory}")


def move_file(src: Path | str, dest_dir: Path | str) -> Path:
    return move_to(src, dest_dir)


@dataclass
class MoveEntry:
    id: str
    batch_id: str
    src: str
    dst: str
    time: float
    undone: bool = False


@dataclass
class UndoResult:
    restored: int = 0
    skipped: int = 0
    failed: int = 0

    def __iadd__(self, other: "UndoResult") -> "UndoResult":
        self.restored += other.restored
        self.skipped += other.skipped
        self.failed += other.failed
        return self


class MoveLog:
    """Append-only JSON-lines log of moves, with batching and undo. Thread-safe."""

    def __init__(self, path: Path | str, max_lines: int = MAX_LOG_LINES):
        self.path = Path(path)
        self.max_lines = max_lines
        self._lock = threading.RLock()
        self._auto_batch: str | None = None
        self._auto_last: float = float("-inf")
        self._listeners: list = []

    # ----- listeners (UI refresh) -----
    def subscribe(self, fn) -> None:
        self._listeners.append(fn)

    def _notify(self) -> None:
        for fn in list(self._listeners):
            try:
                fn()
            except Exception:  # a broken listener must never break sorting
                log.exception("move-log listener failed")

    # ----- reading/writing -----
    @staticmethod
    def new_batch_id() -> str:
        return uuid.uuid4().hex[:12]

    def entries(self) -> list[MoveEntry]:
        with self._lock:
            return self._read()

    def _read(self) -> list[MoveEntry]:
        if not self.path.exists():
            return []
        out: list[MoveEntry] = []
        with self.path.open(encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    d = json.loads(line)
                    out.append(
                        MoveEntry(
                            id=str(d.get("id") or uuid.uuid4().hex[:12]),
                            batch_id=str(d["batch_id"]),
                            src=str(d["src"]),
                            dst=str(d["dst"]),
                            time=float(d["time"]),
                            undone=bool(d.get("undone", False)),
                        )
                    )
                except (ValueError, KeyError, TypeError):
                    log.warning("skipping corrupt move-log line: %r", line[:200])
        return out

    def _write_all(self, entries: list[MoveEntry]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            for e in entries:
                f.write(json.dumps(asdict(e)) + "\n")
        os.replace(tmp, self.path)

    def record(
        self,
        src: Path | str,
        dst: Path | str,
        batch_id: str | None = None,
        now: float | None = None,
    ) -> MoveEntry:
        """Append one move. Without batch_id, moves within 2 s of the previous auto move share a batch."""
        now = time.time() if now is None else now
        with self._lock:
            if batch_id is None:
                if self._auto_batch is None or now - self._auto_last > AUTO_BATCH_WINDOW_S:
                    self._auto_batch = self.new_batch_id()
                self._auto_last = now
                batch_id = self._auto_batch
            entry = MoveEntry(uuid.uuid4().hex[:12], batch_id, str(src), str(dst), now)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(asdict(entry)) + "\n")
            self._maybe_trim()
        self._notify()
        return entry

    def _maybe_trim(self) -> None:
        # Cheap size check first; only count lines when the file could be over the limit.
        try:
            if self.path.stat().st_size < self.max_lines * 60:
                return
        except OSError:
            return
        entries = self._read()
        if len(entries) > self.max_lines:
            keep = max(1, int(self.max_lines * 0.8))  # trim with headroom so we don't rewrite every time
            self._write_all(entries[-keep:])

    # ----- undo -----
    def undoable_batches(self) -> list[str]:
        """Most recent first: the last 20 batches that still have something to undo."""
        with self._lock:
            entries = self._read()
        order: list[str] = []
        for e in reversed(entries):
            if e.batch_id not in order:
                order.append(e.batch_id)
        recent = order[:UNDOABLE_BATCHES]
        live = {e.batch_id for e in entries if not e.undone}
        return [b for b in recent if b in live]

    # on_restored(path) is called right after each file is put back, so the caller can stop
    # the watcher from re-sorting it.
    def undo_last(self, on_restored=None) -> UndoResult:
        batches = self.undoable_batches()
        if not batches:
            return UndoResult()
        return self.undo_batch(batches[0], on_restored)

    def undo_batch(self, batch_id: str, on_restored=None) -> UndoResult:
        if batch_id not in self.undoable_batches():
            return UndoResult()
        return self._undo(lambda e: e.batch_id == batch_id, on_restored)

    def undo_entry(self, entry_id: str, on_restored=None) -> UndoResult:
        return self._undo(lambda e: e.id == entry_id, on_restored)

    def _undo(self, match, on_restored=None) -> UndoResult:
        result = UndoResult()
        with self._lock:
            entries = self._read()
            targets = [e for e in entries if match(e) and not e.undone]
            for e in reversed(targets):  # newest first, so renames unwind in order
                dst = Path(e.dst)
                if not dst.exists():
                    result.skipped += 1
                    e.undone = True
                    continue
                src = Path(e.src)
                try:
                    restored = move_to(dst, src.parent, src.name)
                    if on_restored:
                        on_restored(restored)
                    result.restored += 1
                    e.undone = True
                except OSError:
                    log.exception("undo failed for %s", dst)
                    result.failed += 1
            if targets:
                self._write_all(entries)
        if targets:
            self._notify()
        return result
