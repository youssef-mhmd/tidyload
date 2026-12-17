"""Edits to the groups in a Config (used by the Settings editor). Pure; raise ValueError on bad input."""

from __future__ import annotations

from .config import Config, ConfigError, _folder_name
from .rules import Group, normalize_extension

_BAD_EXT_CHARS = set('<>:"/\\|?* ')


def _check_ext(ext: str) -> str:
    n = normalize_extension(ext)
    if not n or any(c in _BAD_EXT_CHARS for c in n):
        raise ValueError(f"{ext.strip()!r} is not a valid extension")
    return n


def _check_name(cfg: Config, name: str, what: str, skip: int | None = None) -> str:
    try:
        name = _folder_name(name, what)
    except ConfigError as e:
        raise ValueError(str(e)) from None
    for i, g in enumerate(cfg.groups):
        if i != skip and g.name.lower() == name.lower():
            raise ValueError(f"there is already a group called {g.name}")
    return name


def group_of(cfg: Config, ext: str) -> int | None:
    n = normalize_extension(ext)
    for i, g in enumerate(cfg.groups):
        if n in g.extensions:
            return i
    return None


def add_extension(cfg: Config, group_index: int, ext: str) -> str | None:
    """Add ext to a group. If another group had it, it moves; returns that group's name."""
    n = _check_ext(ext)
    prev = group_of(cfg, n)
    if prev == group_index:
        return None
    moved_from = None
    if prev is not None:
        cfg.groups[prev].extensions.remove(n)
        moved_from = cfg.groups[prev].name
    cfg.groups[group_index].extensions.append(n)
    return moved_from


def move_extension(cfg: Config, ext: str, to_index: int) -> None:
    add_extension(cfg, to_index, ext)


def remove_extension(cfg: Config, group_index: int, ext: str) -> None:
    n = normalize_extension(ext)
    if n in cfg.groups[group_index].extensions:
        cfg.groups[group_index].extensions.remove(n)


def add_group(cfg: Config, name: str) -> int:
    name = _check_name(cfg, name, "group name")
    cfg.groups.append(Group(name, name, []))
    return len(cfg.groups) - 1


def rename_group(cfg: Config, index: int, name: str, folder: str | None = None) -> None:
    g = cfg.groups[index]
    name = _check_name(cfg, name, "group name", skip=index)
    if folder is not None:
        try:
            folder = _folder_name(folder, "folder name")
        except ConfigError as e:
            raise ValueError(str(e)) from None
    g.name = name
    g.folder = folder if folder is not None else g.folder


def delete_group(cfg: Config, index: int) -> None:
    del cfg.groups[index]
