"""Extension -> group folder mapping. Pure: no filesystem access."""

from __future__ import annotations

from dataclasses import dataclass, field

COMPOUND_EXTENSIONS = ("tar.gz", "tar.bz2", "tar.xz")


@dataclass
class Group:
    name: str
    folder: str
    extensions: list[str] = field(default_factory=list)


def _g(name: str, exts: str) -> Group:
    return Group(name, name, exts.split())


DEFAULT_GROUPS: list[Group] = [
    _g("Images", "jpg jpeg png gif webp svg heic bmp tiff ico avif"),
    _g("Documents", "pdf doc docx txt rtf odt xls xlsx csv ppt pptx md epub"),
    _g("Videos", "mp4 mkv mov avi webm wmv flv m4v"),
    _g("Audio", "mp3 wav flac m4a aac ogg wma opus"),
    _g("Archives", "zip rar 7z tar gz bz2 xz tar.gz tar.bz2 tar.xz iso"),
    _g("Installers", "exe msi msix appx appinstaller"),
    _g("Code", "py js ts html css json xml yml yaml sh ps1 bat java c cpp cs go rs ipynb"),
    _g("Torrents", "torrent"),
]


def normalize_extension(ext: str) -> str:
    return ext.strip().lstrip(".").lower()


def split_name(filename: str) -> tuple[str, str]:
    """Split into (stem, suffix) where suffix includes the dot and keeps compound tar suffixes."""
    lower = filename.lower()
    for comp in COMPOUND_EXTENSIONS:
        suffix = "." + comp
        if lower.endswith(suffix) and len(filename) > len(suffix):
            return filename[: -len(suffix)], filename[-len(suffix):]
    dot = filename.rfind(".")
    if dot <= 0 or dot == len(filename) - 1:  # no dot, dotfile, or trailing dot
        return filename, ""
    return filename[:dot], filename[dot:]


def extension_of(filename: str) -> str:
    """Lower-case extension without the dot ('' if none); compound tar suffixes kept whole."""
    return split_name(filename)[1].lstrip(".").lower()


class Rules:
    def __init__(self, groups: list[Group], other_folder: str | None = "Other"):
        self.groups = groups
        self.other_folder = other_folder
        self._map: dict[str, str] = {}
        for g in groups:
            for ext in g.extensions:
                self._map.setdefault(normalize_extension(ext), g.folder)

    def folder_for(self, filename: str) -> str | None:
        """Destination folder name for a file, or None to leave it in place."""
        ext = extension_of(filename)
        if ext in self._map:
            return self._map[ext]
        # A compound suffix not configured explicitly falls back to its last part (e.g. .gz).
        if "." in ext:
            last = ext.rsplit(".", 1)[1]
            if last in self._map:
                return self._map[last]
        return self.other_folder

    def destination_folders(self) -> list[str]:
        folders = [g.folder for g in self.groups]
        if self.other_folder:
            folders.append(self.other_folder)
        return list(dict.fromkeys(folders))
