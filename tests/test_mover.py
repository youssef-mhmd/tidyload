import os

import pytest

from download_sorter.mover import MoveLog, free_name, move_file


def touch(p, data=b"x"):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    return p


# ---------- collision naming ----------

def test_free_name_when_free(tmp_path):
    assert free_name(tmp_path, "report.pdf") == tmp_path / "report.pdf"


def test_free_name_collisions(tmp_path):
    touch(tmp_path / "report.pdf")
    assert free_name(tmp_path, "report.pdf") == tmp_path / "report (1).pdf"
    touch(tmp_path / "report (1).pdf")
    assert free_name(tmp_path, "report.pdf") == tmp_path / "report (2).pdf"


def test_free_name_compound_and_noext(tmp_path):
    touch(tmp_path / "a.tar.gz")
    touch(tmp_path / "README")
    assert free_name(tmp_path, "a.tar.gz") == tmp_path / "a (1).tar.gz"
    assert free_name(tmp_path, "README") == tmp_path / "README (1)"


# ---------- moving ----------

def test_move_creates_folder_and_moves(tmp_path):
    src = touch(tmp_path / "report.pdf", b"hello")
    dst = move_file(src, tmp_path / "Documents")
    assert dst == tmp_path / "Documents" / "report.pdf"
    assert dst.read_bytes() == b"hello"
    assert not src.exists()


def test_move_twice_same_name_gets_suffix(tmp_path):
    first = move_file(touch(tmp_path / "report.pdf", b"1"), tmp_path / "Documents")
    second = move_file(touch(tmp_path / "report.pdf", b"2"), tmp_path / "Documents")
    assert first.name == "report.pdf"
    assert second.name == "report (1).pdf"
    assert first.read_bytes() == b"1"
    assert second.read_bytes() == b"2"


def test_move_never_overwrites_when_race_lost(tmp_path, monkeypatch):
    """If the free name gets taken between the check and the move, retry with the next number."""
    import download_sorter.mover as mover

    dest = tmp_path / "Documents"
    dest.mkdir()
    src = touch(tmp_path / "report.pdf", b"new")
    real_rename = os.rename
    calls = {"n": 0}

    def racing_rename(a, b):
        calls["n"] += 1
        if calls["n"] == 1:
            touch(dest / "report.pdf", b"intruder")  # someone grabs the name first
        return real_rename(a, b)

    monkeypatch.setattr(mover.os, "rename", racing_rename)
    dst = move_file(src, dest)
    assert dst.name == "report (1).pdf"
    assert (dest / "report.pdf").read_bytes() == b"intruder"
    assert dst.read_bytes() == b"new"


def test_move_missing_source_raises(tmp_path):
    with pytest.raises(FileNotFoundError):
        move_file(tmp_path / "nope.pdf", tmp_path / "Documents")


# ---------- log + batches ----------

def test_log_appends_jsonl(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    log.record(tmp_path / "a.pdf", tmp_path / "D" / "a.pdf", batch_id="b1", now=100.0)
    entries = log.entries()
    assert len(entries) == 1
    e = entries[0]
    assert (e.batch_id, e.src, e.dst, e.time) == ("b1", str(tmp_path / "a.pdf"), str(tmp_path / "D" / "a.pdf"), 100.0)
    assert (tmp_path / "moves.jsonl").read_text().count("\n") == 1


def test_auto_batch_groups_moves_within_2s(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    b1 = log.record("a", "A/a", now=100.0).batch_id
    b2 = log.record("b", "A/b", now=101.5).batch_id
    b3 = log.record("c", "A/c", now=103.0).batch_id  # within 2 s of previous
    b4 = log.record("d", "A/d", now=106.0).batch_id  # gap > 2 s
    assert b1 == b2 == b3
    assert b4 != b1


def test_explicit_batch_does_not_join_auto_batch(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    auto = log.record("a", "A/a", now=100.0).batch_id
    cleanup = log.new_batch_id()
    log.record("b", "A/b", batch_id=cleanup, now=100.5)
    after = log.record("c", "A/c", now=100.8).batch_id
    assert cleanup != auto
    assert after == auto


def test_log_survives_reload(tmp_path):
    p = tmp_path / "moves.jsonl"
    MoveLog(p).record("a", "A/a", batch_id="b1", now=1.0)
    assert [e.batch_id for e in MoveLog(p).entries()] == ["b1"]


def test_log_ignores_corrupt_lines(tmp_path):
    p = tmp_path / "moves.jsonl"
    p.write_text('{"batch_id": "b1", "src": "a", "dst": "b", "time": 1}\nnot json\n\n')
    assert len(MoveLog(p).entries()) == 1


def test_log_trims(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl", max_lines=10)
    for i in range(25):
        log.record(f"s{i}", f"d{i}", batch_id=f"b{i}", now=float(i))
    entries = log.entries()
    assert len(entries) <= 10
    assert entries[-1].src == "s24"


# ---------- undo ----------

def _sort(tmp_path, log, name, data=b"x", batch_id=None, now=100.0):
    src = touch(tmp_path / name, data)
    dst = move_file(src, tmp_path / "Documents")
    log.record(src, dst, batch_id=batch_id, now=now)
    return src, dst


def test_undo_last_batch_restores_files(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    a_src, _ = _sort(tmp_path, log, "a.pdf", b"A", now=100.0)
    b_src, _ = _sort(tmp_path, log, "b.pdf", b"B", now=100.5)
    result = log.undo_last()
    assert result.restored == 2 and result.skipped == 0
    assert a_src.read_bytes() == b"A" and b_src.read_bytes() == b"B"
    assert not (tmp_path / "Documents" / "a.pdf").exists()


def test_undo_with_missing_file_is_skipped_and_counted(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    a_src, a_dst = _sort(tmp_path, log, "a.pdf", now=100.0)
    b_src, _ = _sort(tmp_path, log, "b.pdf", now=100.5)
    a_dst.unlink()  # user deleted it
    result = log.undo_last()
    assert result.restored == 1 and result.skipped == 1
    assert b_src.exists() and not a_src.exists()


def test_undo_when_original_name_taken_uses_suffix(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    src, _ = _sort(tmp_path, log, "a.pdf", b"sorted")
    touch(src, b"newcomer")
    result = log.undo_last()
    assert result.restored == 1
    assert src.read_bytes() == b"newcomer"
    assert (tmp_path / "a (1).pdf").read_bytes() == b"sorted"


def test_undo_last_twice_goes_back_a_batch(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    a_src, _ = _sort(tmp_path, log, "a.pdf", now=100.0)
    b_src, _ = _sort(tmp_path, log, "b.pdf", now=200.0)
    log.undo_last()
    assert b_src.exists() and not a_src.exists()
    log.undo_last()
    assert a_src.exists()
    assert log.undo_last().restored == 0  # nothing left


def test_undone_entries_are_marked(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    _sort(tmp_path, log, "a.pdf")
    log.undo_last()
    assert all(e.undone for e in MoveLog(tmp_path / "moves.jsonl").entries())


def test_undo_single_entry(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    a_src, _ = _sort(tmp_path, log, "a.pdf", now=100.0)
    b_src, _ = _sort(tmp_path, log, "b.pdf", now=100.5)
    entry = [e for e in log.entries() if e.src == str(a_src)][0]
    result = log.undo_entry(entry.id)
    assert result.restored == 1
    assert a_src.exists() and not b_src.exists()


def test_undo_limited_to_last_20_batches(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    ids = [log.record(f"s{i}", f"d{i}", batch_id=f"b{i}", now=float(i)).batch_id for i in range(25)]
    assert log.undoable_batches() == ids[-20:][::-1]
    assert log.undo_batch("b0").restored == 0  # too old: refused


def test_undo_reports_restored_paths(tmp_path):
    log = MoveLog(tmp_path / "moves.jsonl")
    src, _ = _sort(tmp_path, log, "a.pdf")
    seen = []
    log.undo_last(on_restored=seen.append)
    assert seen == [src]
