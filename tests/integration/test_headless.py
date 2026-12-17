"""End-to-end: run `python -m download_sorter --headless` as a subprocess against a temp folder."""

import json
import os
import subprocess
import sys
import time


def test_headless_sorts_and_logs(tmp_path):
    folder = tmp_path / "Downloads"
    folder.mkdir()
    data = tmp_path / "data"
    proc = subprocess.Popen(
        [sys.executable, "-m", "download_sorter", "--headless", "--folder", str(folder), "--data-dir", str(data)],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
    )
    try:
        log_file = data / "app.log"
        deadline = time.time() + 15
        while time.time() < deadline and not (log_file.exists() and "watching" in log_file.read_text()):
            time.sleep(0.1)
        time.sleep(0.2)
        (folder / "song.mp3.crdownload").write_bytes(b"data")
        os.rename(folder / "song.mp3.crdownload", folder / "song.mp3")
        deadline = time.time() + 5
        while time.time() < deadline and not (folder / "Audio" / "song.mp3").exists():
            time.sleep(0.05)
        assert (folder / "Audio" / "song.mp3").exists()
        lines = (data / "moves.jsonl").read_text().splitlines()
        assert json.loads(lines[0])["dst"].endswith("song.mp3")
        assert "sorted song.mp3" in log_file.read_text()
        assert (data / "config.json").exists()
    finally:
        proc.kill()
        proc.wait(5)
