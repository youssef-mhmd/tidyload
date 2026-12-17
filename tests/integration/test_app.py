import os
import time

import pytest

from download_sorter.app import App


def wait_for(pred, timeout=5.0):
    end = time.perf_counter() + timeout
    while time.perf_counter() < end:
        if pred():
            return True
        time.sleep(0.02)
    return pred()


@pytest.fixture
def app(tmp_path):
    folder = tmp_path / "Downloads"
    folder.mkdir()
    a = App(data_dir=tmp_path / "data", folder_override=str(folder))
    a.start()
    time.sleep(0.2)
    yield a, folder
    a.stop()


def drop(folder, name, data=b"data"):
    tmp = folder / (name + ".crdownload")
    tmp.write_bytes(data)
    os.rename(tmp, folder / name)


def test_undo_puts_file_back_and_it_stays(app):
    a, folder = app
    drop(folder, "a.pdf")
    assert wait_for(lambda: (folder / "Documents" / "a.pdf").exists())
    r = a.undo_last()
    assert r.restored == 1
    time.sleep(1.5)
    assert (folder / "a.pdf").exists(), "undone file must not be re-sorted"


def test_pause_then_resume(app):
    a, folder = app
    a.set_paused(True)
    drop(folder, "paused.pdf")
    time.sleep(1.0)
    assert (folder / "paused.pdf").exists()
    a.set_paused(False)
    time.sleep(1.0)
    assert (folder / "paused.pdf").exists()  # not picked up after resume: Cleanup is for that
    drop(folder, "after.pdf")
    assert wait_for(lambda: (folder / "Documents" / "after.pdf").exists())


def test_config_change_applies_to_next_download(app):
    a, folder = app
    cfg = a.get_config().copy()
    docs = next(g for g in cfg.groups if g.name == "Documents")
    imgs = next(g for g in cfg.groups if g.name == "Images")
    docs.extensions.remove("pdf")
    imgs.extensions.append("pdf")
    a.update_config(cfg)
    drop(folder, "x.pdf")
    assert wait_for(lambda: (folder / "Images" / "x.pdf").exists())


def test_cleanup_then_undo(app):
    a, folder = app
    a.set_paused(True)
    for n in ["a.pdf", "b.png", "c.zip"]:
        (folder / n).write_bytes(b"x")
    a.set_paused(False)
    plan = a.cleanup_plan()
    assert plan.counts() == {"Archives": 1, "Documents": 1, "Images": 1}
    assert a.cleanup_apply(plan).moved == 3
    r = a.undo_last()
    assert r.restored == 3
    time.sleep(1.2)
    assert sorted(p.name for p in folder.iterdir() if p.is_file()) == ["a.pdf", "b.png", "c.zip"]


def test_folder_override_never_saved(app):
    from download_sorter.config import load_config

    a, folder = app
    a.update_config(a.get_config().copy())
    assert load_config(a.config_path).watched_folder != str(folder)
