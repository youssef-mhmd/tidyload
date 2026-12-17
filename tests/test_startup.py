import winreg

import pytest

from download_sorter import startup

TEST_KEY = r"Software\TidyLoadTest\Run"


@pytest.fixture(autouse=True)
def clean():
    yield
    for k in (TEST_KEY, r"Software\TidyLoadTest"):
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, k)
        except OSError:
            pass


def test_enable_disable_round_trip():
    assert not startup.is_enabled(key_path=TEST_KEY)
    startup.enable('"C:\\x\\DownloadSorter.exe" --background', key_path=TEST_KEY)
    assert startup.is_enabled(key_path=TEST_KEY)
    assert startup.current_command(key_path=TEST_KEY) == '"C:\\x\\DownloadSorter.exe" --background'
    startup.disable(key_path=TEST_KEY)
    assert not startup.is_enabled(key_path=TEST_KEY)
    startup.disable(key_path=TEST_KEY)  # idempotent


def test_apply():
    startup.apply(True, command="cmd --background", key_path=TEST_KEY)
    assert startup.is_enabled(key_path=TEST_KEY)
    startup.apply(False, key_path=TEST_KEY)
    assert not startup.is_enabled(key_path=TEST_KEY)


def test_launch_command_has_background_flag():
    cmd = startup.launch_command()
    assert cmd.endswith("--background")
    assert "pythonw" in cmd.lower() or "downloadsorter" in cmd.lower()
