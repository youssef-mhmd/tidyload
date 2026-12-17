import json

from download_sorter.config import Config, default_config, load_config, save_config
from download_sorter.rules import DEFAULT_GROUPS


def test_missing_file_gives_defaults(tmp_path):
    cfg = load_config(tmp_path / "config.json")
    assert cfg == default_config()


def test_defaults(tmp_path):
    cfg = default_config(downloads=tmp_path)
    assert cfg.watched_folder == str(tmp_path)
    assert [g.name for g in cfg.groups] == [g.name for g in DEFAULT_GROUPS]
    assert cfg.debounce_ms == 250
    assert cfg.other_enabled and cfg.other_folder == "Other"
    assert cfg.toasts_enabled and cfg.start_with_windows
    assert not cfg.sort_existing_on_startup
    for ext in ["crdownload", "part", "partial", "download", "tmp", "opdownload", "!ut", "!qb"]:
        assert ext in cfg.temp_extensions


def test_round_trip(tmp_path):
    p = tmp_path / "config.json"
    cfg = default_config(downloads=tmp_path)
    cfg.debounce_ms = 400
    cfg.other_enabled = False
    cfg.groups[0].extensions.append("jxl")
    save_config(cfg, p)
    loaded = load_config(p)
    assert loaded == cfg


def test_corrupt_json_is_backed_up(tmp_path):
    p = tmp_path / "config.json"
    p.write_text("{ not json")
    cfg = load_config(p)
    assert cfg == default_config()
    assert (tmp_path / "config.bad.json").read_text() == "{ not json"


def test_invalid_values_are_backed_up(tmp_path):
    p = tmp_path / "config.json"
    data = default_config().to_dict()
    data["debounce_ms"] = "fast"
    p.write_text(json.dumps(data))
    cfg = load_config(p)
    assert cfg.debounce_ms == 250
    assert (tmp_path / "config.bad.json").exists()


def test_bad_groups_rejected(tmp_path):
    p = tmp_path / "config.json"
    data = default_config().to_dict()
    data["groups"] = [{"name": "", "folder": "x", "extensions": []}]
    p.write_text(json.dumps(data))
    load_config(p)
    assert (tmp_path / "config.bad.json").exists()


def test_folder_with_path_separator_rejected(tmp_path):
    p = tmp_path / "config.json"
    data = default_config().to_dict()
    data["groups"][0]["folder"] = "..\\escape"
    p.write_text(json.dumps(data))
    load_config(p)
    assert (tmp_path / "config.bad.json").exists()


def test_partial_config_fills_defaults(tmp_path):
    p = tmp_path / "config.json"
    p.write_text(json.dumps({"debounce_ms": 500}))
    cfg = load_config(p)
    assert cfg.debounce_ms == 500
    assert cfg.groups == default_config().groups
    assert not (tmp_path / "config.bad.json").exists()


def test_extensions_normalised(tmp_path):
    p = tmp_path / "config.json"
    data = default_config().to_dict()
    data["groups"][0]["extensions"] = [".PNG", " jpg ", "png"]
    data["temp_extensions"] = [".CRDOWNLOAD"]
    p.write_text(json.dumps(data))
    cfg = load_config(p)
    assert cfg.groups[0].extensions == ["png", "jpg"]
    assert cfg.temp_extensions == ["crdownload"]


def test_rules_from_config(tmp_path):
    cfg = default_config(downloads=tmp_path)
    assert cfg.rules().folder_for("a.pdf") == "Documents"
    cfg.other_enabled = False
    assert cfg.rules().folder_for("a.xyz") is None


def test_save_creates_directory(tmp_path):
    p = tmp_path / "nested" / "config.json"
    save_config(default_config(), p)
    assert p.exists()


def test_config_is_copyable():
    a = default_config()
    b = a.copy()
    b.groups[0].extensions.append("zzz")
    assert "zzz" not in a.groups[0].extensions
    assert isinstance(b, Config)
