"""Simulate real browser download patterns against the real watcher + worker in a temp dir."""

import ctypes
import os
import statistics
import threading
import time
from ctypes import wintypes

CHUNK = b"x" * 64 * 1024


def test_chrome_pattern_moved_once_after_rename(harness):
    h = harness
    tmp = h.folder / "x.pdf.crdownload"
    with open(tmp, "wb") as f:
        for _ in range(20):
            f.write(CHUNK)
            f.flush()
            time.sleep(0.05)
    assert tmp.exists() and not h.moved  # never touched mid-download
    os.rename(tmp, h.folder / "x.pdf")
    assert h.wait_for(lambda: (h.folder / "Documents" / "x.pdf").exists())
    time.sleep(0.5)
    assert len(h.moved) == 1
    assert (h.folder / "Documents" / "x.pdf").stat().st_size == 20 * len(CHUNK)


def test_firefox_pattern_moved_once_with_full_size(harness):
    h = harness
    final = h.folder / "x.pdf"
    part = h.folder / "x.pdf.part"
    final.write_bytes(b"")  # placeholder
    with open(part, "wb") as f:
        for _ in range(20):
            f.write(CHUNK)
            f.flush()
            time.sleep(0.05)
    assert final.exists() and not h.moved
    os.replace(part, final)
    assert h.wait_for(lambda: (h.folder / "Documents" / "x.pdf").exists())
    time.sleep(0.5)
    assert len(h.moved) == 1
    assert (h.folder / "Documents" / "x.pdf").stat().st_size == 20 * len(CHUNK)
    assert not list(h.folder.glob("Documents/x (*")), "placeholder must not be sorted separately"


def _exclusive_open(path):
    k = ctypes.windll.kernel32
    k.CreateFileW.restype = wintypes.HANDLE
    h = k.CreateFileW(str(path), 0x80000000 | 0x40000000, 0, None, 3, 0x80, None)
    assert h != wintypes.HANDLE(-1).value
    return h


def test_exclusively_locked_file_not_moved_until_released(harness):
    h = harness
    p = h.folder / "locked.zip"
    p.write_bytes(CHUNK)
    handle = _exclusive_open(p)
    try:
        time.sleep(2.0)
        assert p.exists() and not h.moved
    finally:
        ctypes.windll.kernel32.CloseHandle(handle)
    assert h.wait_for(lambda: (h.folder / "Archives" / "locked.zip").exists(), timeout=8)


def test_browser_style_open_handle_not_moved_until_closed(harness):
    h = harness
    p = h.folder / "slow.mp4"
    f = open(p, "wb")
    try:
        f.write(CHUNK)
        f.flush()
        time.sleep(1.5)  # size stable but still open for writing
        assert p.exists() and not h.moved
    finally:
        f.close()
    assert h.wait_for(lambda: (h.folder / "Videos" / "slow.mp4").exists(), timeout=8)


def test_burst_500_files(harness):
    h = harness
    names = [f"file{i}.{ext}" for i, ext in zip(range(500), ["pdf", "jpg", "zip", "mp3", "py"] * 100)]
    tmpdir = h.folder.parent / "staging"
    tmpdir.mkdir()
    for n in names:
        (tmpdir / n).write_bytes(b"data")
    start = time.perf_counter()
    for n in names:
        os.rename(tmpdir / n, h.folder / n)
    ok = h.wait_for(lambda: len(h.moved) >= 500, timeout=10)
    elapsed = time.perf_counter() - start
    assert ok, f"only {len(h.moved)} moved"
    assert elapsed < 5.0, f"took {elapsed:.2f}s"
    time.sleep(0.5)
    assert len(h.moved) == 500
    dsts = [e.dst for _, e in h.moved]
    assert len(set(dsts)) == 500
    assert not [p for p in h.folder.iterdir() if p.is_file()]


def test_latency_p95_under_1s(harness):
    h = harness
    latencies = []
    for i in range(20):
        tmp = h.folder / f"doc{i}.pdf.crdownload"
        tmp.write_bytes(CHUNK)
        time.sleep(0.05)
        before = len(h.moved)
        t0 = time.perf_counter()
        os.rename(tmp, h.folder / f"doc{i}.pdf")
        assert h.wait_for(lambda: len(h.moved) > before, timeout=5)
        latencies.append(h.moved[-1][0] - t0)
    latencies.sort()
    p95 = latencies[int(len(latencies) * 0.95) - 1]
    print(f"latency median={statistics.median(latencies)*1000:.0f}ms p95={p95*1000:.0f}ms")
    assert p95 < 1.0


def test_existing_files_not_sorted_on_start(tmp_path):
    from tests.integration.conftest import Harness

    h = Harness(tmp_path)
    (h.folder / "old.pdf").write_bytes(b"old")
    h.start()
    try:
        time.sleep(1.0)
        assert (h.folder / "old.pdf").exists()
    finally:
        h.stop()


def test_watch_recovers_when_folder_appears_later(tmp_path):
    from download_sorter.watcher import Watcher

    folder = tmp_path / "Later"
    seen = []
    w = Watcher(folder, seen.append, retry_interval=0.2)
    w.start()
    try:
        assert not w.active
        folder.mkdir()
        deadline = time.perf_counter() + 3
        while not w.active and time.perf_counter() < deadline:
            time.sleep(0.05)
        assert w.active
        (folder / "a.pdf").write_bytes(b"x")
        deadline = time.perf_counter() + 2
        while not seen and time.perf_counter() < deadline:
            time.sleep(0.02)
        assert any(p.endswith("a.pdf") for p in seen)
    finally:
        w.stop()
