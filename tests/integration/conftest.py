import time

import pytest

from download_sorter.config import default_config
from download_sorter.mover import MoveLog
from download_sorter.watcher import Watcher
from download_sorter.worker import Worker


class Harness:
    def __init__(self, tmp_path):
        self.folder = tmp_path / "Downloads"
        self.folder.mkdir()
        self.cfg = default_config(downloads=self.folder)
        self.log = MoveLog(tmp_path / "moves.jsonl")
        self.moved = []  # (monotonic time, entry)
        self.worker = Worker(
            config=lambda: self.cfg,
            move_log=self.log,
            on_moved=lambda e, g: self.moved.append((time.perf_counter(), e)),
        )
        self.watcher = Watcher(self.folder, self.worker.add)

    def start(self):
        self.worker.start()
        self.watcher.start()
        time.sleep(0.2)  # let ReadDirectoryChangesW arm

    def stop(self):
        self.watcher.stop()
        self.worker.stop()

    def wait_for(self, pred, timeout=10.0):
        end = time.perf_counter() + timeout
        while time.perf_counter() < end:
            if pred():
                return True
            time.sleep(0.01)
        return pred()


@pytest.fixture
def harness(tmp_path):
    h = Harness(tmp_path)
    h.start()
    yield h
    h.stop()
