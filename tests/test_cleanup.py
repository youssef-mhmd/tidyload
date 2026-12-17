import subprocess

from download_sorter.cleanup import apply_plan, make_plan
from download_sorter.config import default_config
from download_sorter.mover import MoveLog


def setup(tmp_path):
    folder = tmp_path / "Downloads"
    folder.mkdir()
    return folder, default_config(downloads=folder), MoveLog(tmp_path / "moves.jsonl")


def test_plan_lists_sortable_files(tmp_path):
    folder, cfg, _ = setup(tmp_path)
    for n in ["a.pdf", "b.JPG", "c.unknown", "d.pdf.crdownload", "desktop.ini", "~$x.docx", "e.zip"]:
        (folder / n).write_bytes(b"x")
    (folder / "sub").mkdir()
    (folder / "sub" / "f.pdf").write_bytes(b"x")
    (folder / "hidden.pdf").write_bytes(b"x")
    subprocess.run(["attrib", "+h", str(folder / "hidden.pdf")], check=True)
    plan = make_plan(cfg)
    got = {i.path.name: i.group for i in plan.items}
    assert got == {"a.pdf": "Documents", "b.JPG": "Images", "c.unknown": "Other", "e.zip": "Archives"}
    assert plan.counts() == {"Archives": 1, "Documents": 1, "Images": 1, "Other": 1}


def test_plan_skips_locked_and_other_disabled(tmp_path):
    folder, cfg, _ = setup(tmp_path)
    cfg.other_enabled = False
    (folder / "c.unknown").write_bytes(b"x")
    (folder / "busy.pdf").write_bytes(b"x")
    with open(folder / "busy.pdf", "ab"):
        plan = make_plan(cfg)
    assert plan.items == []


def test_apply_is_one_batch_and_undoable(tmp_path):
    folder, cfg, log = setup(tmp_path)
    for n in ["a.pdf", "b.jpg", "c.mp3"]:
        (folder / n).write_bytes(n.encode())
    plan = make_plan(cfg)
    result = apply_plan(plan, log)
    assert result.moved == 3 and result.failed == 0
    assert (folder / "Images" / "b.jpg").exists()
    assert len({e.batch_id for e in log.entries()}) == 1
    log.undo_last()
    assert sorted(p.name for p in folder.iterdir() if p.is_file()) == ["a.pdf", "b.jpg", "c.mp3"]


def test_apply_skips_files_gone_since_preview(tmp_path):
    folder, cfg, log = setup(tmp_path)
    (folder / "a.pdf").write_bytes(b"x")
    (folder / "b.pdf").write_bytes(b"x")
    plan = make_plan(cfg)
    (folder / "a.pdf").unlink()
    result = apply_plan(plan, log)
    assert result.moved == 1 and result.skipped == 1


def test_preview_matches_what_is_moved(tmp_path):
    folder, cfg, log = setup(tmp_path)
    for n in ["a.pdf", "b.png", "c.tar.gz", "README"]:
        (folder / n).write_bytes(b"x")
    plan = make_plan(cfg)
    apply_plan(plan, log)
    moved = {(e.src, e.dst) for e in log.entries()}
    assert moved == {(str(i.path), str(folder / i.group / i.path.name)) for i in plan.items}
