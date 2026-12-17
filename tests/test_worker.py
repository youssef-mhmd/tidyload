"""Worker unit tests: drive the worker synchronously with a fake clock (no thread)."""

import pytest

from download_sorter.config import default_config
from download_sorter.mover import MoveLog
from download_sorter.worker import Worker


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t

    def advance(self, s):
        self.t += s


@pytest.fixture
def env(tmp_path):
    folder = tmp_path / "Downloads"
    folder.mkdir()
    cfg = default_config(downloads=folder)
    clock = Clock()
    moved = []
    w = Worker(
        config=lambda: cfg,
        move_log=MoveLog(tmp_path / "moves.jsonl"),
        clock=clock,
        on_moved=lambda entry, group: moved.append((entry, group)),
    )
    return w, folder, clock, moved, cfg


def settle(w, clock, seconds, step=0.05):
    """Advance fake time, running due checks as we go."""
    end = clock.t + seconds
    while clock.t < end:
        w.run_due()
        clock.advance(step)
    w.run_due()


def test_stable_file_moved_after_debounce(env):
    w, folder, clock, moved, _ = env
    (folder / "a.pdf").write_bytes(b"data")
    w.add(folder / "a.pdf")
    w.run_due()
    assert (folder / "a.pdf").exists()  # first look only records size/mtime
    settle(w, clock, 0.3)
    assert (folder / "Documents" / "a.pdf").exists()
    assert len(moved) == 1 and moved[0][1] == "Documents"
    assert w.pending_count() == 0


def test_temp_file_ignored(env):
    w, folder, clock, moved, _ = env
    (folder / "a.pdf.crdownload").write_bytes(b"data")
    w.add(folder / "a.pdf.crdownload")
    settle(w, clock, 1)
    assert (folder / "a.pdf.crdownload").exists()
    assert w.pending_count() == 0


def test_file_in_subfolder_ignored(env):
    w, folder, clock, moved, _ = env
    (folder / "sub").mkdir()
    (folder / "sub" / "a.pdf").write_bytes(b"data")
    w.add(folder / "sub" / "a.pdf")
    settle(w, clock, 1)
    assert (folder / "sub" / "a.pdf").exists()


def test_growing_file_not_moved(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"1")
    w.add(p)
    for _ in range(10):
        settle(w, clock, 0.1)
        with open(p, "ab") as f:
            f.write(b"more")
        w.add(p)
    assert p.exists()
    settle(w, clock, 0.4)
    assert not p.exists()


def test_zero_byte_waits_then_sorted_after_10s(env):
    w, folder, clock, moved, _ = env
    p = folder / "empty.txt"
    p.write_bytes(b"")
    w.add(p)
    settle(w, clock, 9)
    assert p.exists()
    settle(w, clock, 1.5)
    assert (folder / "Documents" / "empty.txt").exists()


def test_zero_byte_with_part_sibling_not_sorted(env):
    w, folder, clock, moved, _ = env
    p = folder / "x.pdf"
    p.write_bytes(b"")
    (folder / "x.pdf.part").write_bytes(b"partial")
    w.add(p)
    settle(w, clock, 15)
    assert p.exists()


def test_locked_file_retried_with_backoff(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    with open(p, "ab"):
        w.add(p)
        settle(w, clock, 5)
        assert p.exists()
        assert w.pending_count() == 1
    settle(w, clock, 6)
    assert not p.exists()


def test_locked_gives_up_after_10_minutes(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    with open(p, "ab"):
        w.add(p)
        settle(w, clock, 601, step=1)
        assert w.pending_count() == 0
    assert p.exists()


def test_pause_drops_pending_and_ignores_events(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    w.add(p)
    w.pause()
    settle(w, clock, 1)
    w.add(p)
    settle(w, clock, 1)
    assert p.exists()
    w.resume()
    settle(w, clock, 1)
    assert p.exists()  # files that arrived while paused are not auto-sorted


def test_other_disabled_leaves_unknown(env):
    w, folder, clock, moved, cfg = env
    cfg.other_enabled = False
    p = folder / "a.unknownext"
    p.write_bytes(b"data")
    w.add(p)
    settle(w, clock, 1)
    assert p.exists()


def test_config_change_applies_to_next_file(env):
    w, folder, clock, moved, cfg = env
    cfg.groups[0].extensions.append("pdf")  # Images now listed before Documents
    cfg.groups[1].extensions.remove("pdf")
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    w.add(p)
    settle(w, clock, 1)
    assert (folder / "Images" / "a.pdf").exists()


def test_duplicate_events_move_once(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    for _ in range(20):
        w.add(p)
    settle(w, clock, 1)
    assert len(moved) == 1


def test_hidden_file_ignored(env):
    import subprocess

    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    subprocess.run(["attrib", "+h", str(p)], check=True)
    w.add(p)
    settle(w, clock, 1)
    assert p.exists()


def test_restored_file_is_not_resorted(env):
    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    w.suppress(p)  # e.g. just put back by Undo
    w.add(p)
    settle(w, clock, 1)
    assert p.exists()


def test_suppression_ends_when_file_changes(env):
    import os

    w, folder, clock, moved, _ = env
    p = folder / "a.pdf"
    p.write_bytes(b"data")
    w.suppress(p)
    p.unlink()
    p.write_bytes(b"a brand new download")
    os.utime(p, ns=(1, 2_000_000_000))
    w.add(p)
    settle(w, clock, 1)
    assert not p.exists()
