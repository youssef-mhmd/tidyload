from datetime import datetime

from download_sorter.ui.common import format_time, plural


def ts(*a):
    return datetime(*a).timestamp()


def test_format_time():
    now = ts(2026, 12, 17, 15, 0)
    assert format_time(ts(2026, 12, 17, 9, 5), now) == "09:05"
    assert format_time(ts(2026, 12, 16, 23, 59), now) == "Dec 16, 23:59"
    assert format_time(ts(2025, 1, 2, 3, 4), now) == "2025-01-02 03:04"


def test_plural():
    assert plural(1, "file") == "1 file" and plural(3, "file") == "3 files"
