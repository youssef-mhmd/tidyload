"""Tray/app icon: a folder with a down arrow, drawn with Pillow (no image files to ship)."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ACTIVE = (37, 99, 235)  # blue
PAUSED = (148, 163, 184)  # slate grey


def make_icon(size: int = 64, paused: bool = False) -> Image.Image:
    s = size / 64
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    color = PAUSED if paused else ACTIVE
    # folder tab + body
    d.rounded_rectangle([4 * s, 10 * s, 28 * s, 22 * s], radius=4 * s, fill=color)
    d.rounded_rectangle([4 * s, 16 * s, 60 * s, 56 * s], radius=6 * s, fill=color)
    # arrow (white) pointing down into the folder
    white = (255, 255, 255, 255)
    d.rectangle([28 * s, 22 * s, 36 * s, 38 * s], fill=white)
    d.polygon([(20 * s, 36 * s), (44 * s, 36 * s), (32 * s, 49 * s)], fill=white)
    if paused:
        d.rectangle([44 * s, 40 * s, 49 * s, 56 * s], fill=(30, 41, 59))
        d.rectangle([53 * s, 40 * s, 58 * s, 56 * s], fill=(30, 41, 59))
    return img


def save_icon_files(directory: Path) -> tuple[Path, Path]:
    """Write icon.png (for toasts) and icon.ico; returns their paths."""
    directory.mkdir(parents=True, exist_ok=True)
    png, ico = directory / "icon.png", directory / "icon.ico"
    big = make_icon(256)
    big.save(png)
    big.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return png, ico
