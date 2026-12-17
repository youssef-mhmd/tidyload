import pytest

from download_sorter.rules import DEFAULT_GROUPS, Group, Rules, extension_of, split_name

DEFAULT_TABLE = {
    "Images": "jpg jpeg png gif webp svg heic bmp tiff ico avif",
    "Documents": "pdf doc docx txt rtf odt xls xlsx csv ppt pptx md epub",
    "Videos": "mp4 mkv mov avi webm wmv flv m4v",
    "Audio": "mp3 wav flac m4a aac ogg wma opus",
    "Archives": "zip rar 7z tar gz bz2 xz tar.gz iso",
    "Installers": "exe msi msix appx appinstaller",
    "Code": "py js ts html css json xml yml yaml sh ps1 bat java c cpp cs go rs ipynb",
    "Torrents": "torrent",
}
ALL_DEFAULT = [(folder, ext) for folder, exts in DEFAULT_TABLE.items() for ext in exts.split()]


@pytest.fixture
def rules():
    return Rules(DEFAULT_GROUPS, other_folder="Other")


@pytest.mark.parametrize("folder,ext", ALL_DEFAULT)
def test_every_default_extension(rules, folder, ext):
    assert rules.folder_for(f"file.{ext}") == folder


@pytest.mark.parametrize("folder,ext", ALL_DEFAULT)
def test_every_default_extension_uppercase(rules, folder, ext):
    assert rules.folder_for(f"FILE.{ext.upper()}") == folder


def test_uppercase_pdf(rules):
    assert rules.folder_for("Report.PDF") == "Documents"


@pytest.mark.parametrize("name", ["a.tar.gz", "a.tar.bz2", "a.tar.xz", "A.TAR.GZ", "my.backup.tar.gz"])
def test_compound_tar_is_archive(rules, name):
    assert rules.folder_for(name) == "Archives"


def test_no_extension_goes_to_other(rules):
    assert rules.folder_for("README") == "Other"


def test_unknown_extension_goes_to_other(rules):
    assert rules.folder_for("thing.xyz123") == "Other"


def test_dotfile_has_no_extension(rules):
    assert extension_of(".bashrc") == ""
    assert rules.folder_for(".bashrc") == "Other"


def test_other_disabled_leaves_unknown(rules):
    r = Rules(DEFAULT_GROUPS, other_folder=None)
    assert r.folder_for("thing.xyz123") is None
    assert r.folder_for("README") is None
    assert r.folder_for("a.pdf") == "Documents"


def test_last_suffix_wins(rules):
    assert rules.folder_for("photo.pdf.jpg") == "Images"
    assert extension_of("archive.v2.zip") == "zip"


def test_extension_of():
    assert extension_of("a.tar.gz") == "tar.gz"
    assert extension_of("a.GZ") == "gz"
    assert extension_of("noext") == ""
    assert extension_of("trailingdot.") == ""


def test_split_name_handles_compound():
    assert split_name("a.tar.gz") == ("a", ".tar.gz")
    assert split_name("report.pdf") == ("report", ".pdf")
    assert split_name("README") == ("README", "")
    assert split_name(".bashrc") == (".bashrc", "")


def test_custom_folder_name_and_dot_tolerant_extensions():
    r = Rules([Group("Pictures", "My Pics", [".PNG", "jpg"])], other_folder="Misc")
    assert r.folder_for("x.png") == "My Pics"
    assert r.folder_for("x.jpg") == "My Pics"
    assert r.folder_for("x.pdf") == "Misc"


def test_first_group_wins_on_duplicate_extension():
    r = Rules([Group("A", "A", ["pdf"]), Group("B", "B", ["pdf"])], other_folder=None)
    assert r.folder_for("x.pdf") == "A"


def test_group_folders_lists_all_destinations(rules):
    assert set(rules.destination_folders()) == set(DEFAULT_TABLE) | {"Other"}
