"""Entry point: python -m download_sorter [--headless | --background] [--folder PATH]."""

from __future__ import annotations

import argparse
import logging
import time
from pathlib import Path

from .app import App, setup_logging

log = logging.getLogger("download_sorter")


def parse_args(argv=None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="download_sorter", description="Sort finished downloads into folders by type.")
    p.add_argument("--headless", action="store_true", help="no tray or window; log to the console")
    p.add_argument("--background", action="store_true", help="start to the tray without showing the window")
    p.add_argument("--folder", help="watch this folder instead of the configured one (not saved)")
    p.add_argument("--data-dir", type=Path, help="where config.json, moves.jsonl and app.log live")
    return p.parse_args(argv)


def run_headless(app: App) -> None:
    app.start()
    log.info("headless: press Ctrl+C to stop")
    try:
        while True:
            time.sleep(3600)  # interruptible by Ctrl+C; no work happens here
    except KeyboardInterrupt:
        pass
    finally:
        app.stop()


def main(argv=None) -> None:
    args = parse_args(argv)
    app = App(data_dir=args.data_dir, folder_override=args.folder)
    setup_logging(app.data_dir, console=True)
    # The tray UI arrives in V0.3; until then every mode runs headless.
    run_headless(app)


if __name__ == "__main__":
    main()
