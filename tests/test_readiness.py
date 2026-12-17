import ctypes
import subprocess

import pytest

from download_sorter.config import DEFAULT_TEMP_EXTENSIONS
from download_sorter.readiness import (
    backoff_delay,
    has_temp_sibling,
    is_hidden_or_system,
    is_ignored_name,
    is_locked,
    is_temp_name,
)


@pytest.mark.parametrize(
    "name",
    ["x.pdf.crdownload", "x.pdf.part", "x.partial", "x.download", "x.tmp", "x.opdownload", "x.!ut", "x.!qb", "X.PDF.CRDOWNLOAD"],
)
def test_temp_names(name):
    assert is_temp_name(name, DEFAULT_TEMP_EXTENSIONS)


@pytest.mark.parametrize("name", ["x.pdf", "part", "x.parts", "download.zip", "tmp"])
def test_not_temp_names(name):
    assert not is_temp_name(name, DEFAULT_TEMP_EXTENSIONS)


@pytest.mark.parametrize("name", ["desktop.ini", "Desktop.INI", "~$report.docx", "Thumbs.db"])
def test_ignored_names(name):
    assert is_ignored_name(name)


def test_regular_name_not_ignored():
    assert not is_ignored_name("report.docx")


def test_hidden_file(tmp_path):
    p = tmp_path / "h.txt"
    p.write_text("x")
    assert not is_hidden_or_system(p)
    subprocess.run(["attrib", "+h", str(p)], check=True)
    assert is_hidden_or_system(p)


def test_locked_while_open_by_another_handle(tmp_path):
    p = tmp_path / "a.bin"
    p.write_bytes(b"x")
    assert not is_locked(p)
    with open(p, "ab"):
        assert is_locked(p)
    assert not is_locked(p)


def test_missing_file_is_not_locked(tmp_path):
    assert not is_locked(tmp_path / "nope")


def test_temp_sibling(tmp_path):
    p = tmp_path / "x.pdf"
    p.write_bytes(b"")
    assert not has_temp_sibling(p, DEFAULT_TEMP_EXTENSIONS)
    (tmp_path / "x.pdf.part").write_bytes(b"data")
    assert has_temp_sibling(p, DEFAULT_TEMP_EXTENSIONS)


def test_backoff_schedule():
    assert [backoff_delay(i) for i in range(7)] == [0.25, 0.5, 1.0, 2.0, 5.0, 5.0, 5.0]
