"""One-off Cleanup: preview what would move, then apply it as a single undoable batch."""

from __future__ import annotations

import logging
import os
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from .config import Config
from .mover import MoveLog, move_to
from .readiness import has_temp_sibling, is_hidden_or_system, is_ignored_name, is_locked, is_temp_name

log = logging.getLogger(__name__)


@dataclass
class PlanItem:
    path: Path
    group: str


@dataclass
class Plan:
    folder: Path
    items: list[PlanItem] = field(default_factory=list)

    def counts(self) -> dict[str, int]:
        return dict(sorted(Counter(i.group for i in self.items).items()))


@dataclass
class CleanupResult:
    moved: int = 0
    skipped: int = 0
    failed: int = 0
    batch_id: str | None = None


def make_plan(cfg: Config) -> Plan:
    folder = Path(cfg.watched_folder)
    rules = cfg.rules()
    plan = Plan(folder)
    try:
        entries = sorted(os.scandir(folder), key=lambda e: e.name.lower())
    except OSError:
        log.exception("cannot list %s", folder)
        return plan
    for e in entries:
        try:
            if not e.is_file(follow_symlinks=False):
                continue
            name = e.name
            if is_temp_name(name, cfg.temp_extensions) or is_ignored_name(name):
                continue
            st = e.stat()
            if is_hidden_or_system(e.path, st):
                continue
            if st.st_size == 0 and has_temp_sibling(e.path, cfg.temp_extensions):
                continue  # Firefox placeholder for a download still in progress
            group = rules.folder_for(name)
            if group is None or is_locked(e.path):
                continue
            plan.items.append(PlanItem(Path(e.path), group))
        except OSError:
            continue
    return plan


def apply_plan(plan: Plan, move_log: MoveLog) -> CleanupResult:
    result = CleanupResult(batch_id=move_log.new_batch_id())
    for item in plan.items:
        if not item.path.exists():
            result.skipped += 1
            continue
        try:
            dst = move_to(item.path, plan.folder / item.group)
        except FileNotFoundError:
            result.skipped += 1
            continue
        except OSError:
            log.exception("cleanup could not move %s", item.path)
            result.failed += 1
            continue
        move_log.record(item.path, dst, batch_id=result.batch_id)
        result.moved += 1
    log.info("cleanup moved %d, skipped %d, failed %d", result.moved, result.skipped, result.failed)
    return result
