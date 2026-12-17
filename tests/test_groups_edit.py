import pytest

from download_sorter import groups_edit as ge
from download_sorter.config import default_config


@pytest.fixture
def cfg(tmp_path):
    return default_config(downloads=tmp_path)


def idx(cfg, name):
    return next(i for i, g in enumerate(cfg.groups) if g.name == name)


def test_add_extension_normalises(cfg):
    ge.add_extension(cfg, idx(cfg, "Images"), " .JXL ")
    assert "jxl" in cfg.groups[idx(cfg, "Images")].extensions
    assert cfg.rules().folder_for("a.jxl") == "Images"


def test_add_extension_taken_elsewhere_moves_it(cfg):
    moved_from = ge.add_extension(cfg, idx(cfg, "Images"), "pdf")
    assert moved_from == "Documents"
    assert "pdf" not in cfg.groups[idx(cfg, "Documents")].extensions
    assert cfg.rules().folder_for("a.pdf") == "Images"


def test_add_invalid_extension_rejected(cfg):
    with pytest.raises(ValueError):
        ge.add_extension(cfg, 0, "  ")
    with pytest.raises(ValueError):
        ge.add_extension(cfg, 0, "a/b")


def test_move_extension(cfg):
    ge.move_extension(cfg, "torrent", idx(cfg, "Archives"))
    assert cfg.rules().folder_for("x.torrent") == "Archives"
    assert "torrent" not in cfg.groups[idx(cfg, "Torrents")].extensions


def test_remove_extension(cfg):
    ge.remove_extension(cfg, idx(cfg, "Documents"), "pdf")
    assert cfg.rules().folder_for("a.pdf") == "Other"


def test_add_rename_delete_group(cfg):
    i = ge.add_group(cfg, "Fonts")
    assert cfg.groups[i].folder == "Fonts"
    ge.add_extension(cfg, i, "ttf")
    ge.rename_group(cfg, i, "Typefaces", folder="Type")
    assert cfg.rules().folder_for("a.ttf") == "Type"
    ge.delete_group(cfg, i)
    assert cfg.rules().folder_for("a.ttf") == "Other"


def test_duplicate_group_name_rejected(cfg):
    with pytest.raises(ValueError):
        ge.add_group(cfg, "images")
    with pytest.raises(ValueError):
        ge.rename_group(cfg, idx(cfg, "Audio"), "Videos")


def test_bad_folder_name_rejected(cfg):
    with pytest.raises(ValueError):
        ge.rename_group(cfg, 0, "Pics", folder="a\\b")
