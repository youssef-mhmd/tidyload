# CLAUDE.md — tidyload (Download Sorter for Windows)

The full spec is `docs/PRD.md`. Read the relevant PRD section before changing behaviour; this file is the short version plus working rules.

## What it is

A small Windows background app (tray + window) that watches the Downloads folder and, when a download **finishes**, moves it into a group folder by extension (`Downloads\Images`, `Downloads\Documents`, …) within ~1 s. It offers a one-off Cleanup of existing files, a move log, and Undo.

## Hard rules (never break these)

- **Never move or lock a file that is still being written** (PRD §7.2). Readiness = not a temp extension, not hidden/system/`desktop.ini`/`~$*`, not 0 bytes (unless still 0 bytes after 10 s with no `.part` sibling), size+mtime stable across the debounce (250 ms default), and exclusive open succeeds.
- **Never overwrite or delete a user file.** Name collisions get `name (1).ext`, `name (2).ext`, … — check then move, retry with the next number if the move loses a race.
- **No polling loops while idle.** Event-driven (`watchdog`); the worker sleeps on a condition when nothing is pending. Idle CPU ≈ 0%, RAM < 60 MB.
- Non-recursive: only files directly in the watched folder. Subfolders are left alone.
- Existing files are **not** auto-sorted on startup or after Resume — that is what Cleanup is for.

## Tooling — always use `uv`

- Python is managed by **uv** (pinned in `.python-version`, currently 3.13). Never call `pip` or a bare `python` for project work.
- Run things: `uv run python -m download_sorter --headless`, `uv run pytest`
- Add deps: `uv add <pkg>` / dev deps: `uv add --dev <pkg>`. Commit `uv.lock`.
- Tests: `uv run pytest` (fast unit tests) — integration tests live in `tests/integration/` and use temp dirs, never the real Downloads folder.

## Layout

```
src/download_sorter/
  __main__.py   # args (--background, --headless), single instance, wiring
  config.py     # load/save/validate config.json, defaults, corrupt → config.bad.json
  rules.py      # extension → group (pure)
  readiness.py  # temp-ext / hidden / zero-byte / stable / locked checks
  watcher.py    # watchdog handler → pending set (never blocks)
  worker.py     # one thread: pending set, debounce, retries/backoff, calls mover
  mover.py      # collision-safe move, moves.jsonl log, batches, undo
  tray.py       # pystray icon + menu
  notify.py     # toasts + batching (>3 files in 2 s → "N files sorted")
  startup.py    # HKCU\...\Run\DownloadSorter → "<exe> --background"
  ui/           # window: activity, cleanup preview, settings/groups editor
tests/
build.ps1       # uv + PyInstaller --onefile --noconsole → dist/DownloadSorter.exe (entry: packaging/launcher.py)
```

App data lives in `%APPDATA%\DownloadSorter\` (`config.json`, `moves.jsonl`, `app.log` rotating 1 MB × 3). Code that touches these takes the directory as a parameter so tests can use a temp dir.

## Milestones / versions

Each PRD milestone is a version `V0.#`. When a milestone is done: all tests pass → commit → tag `v0.#` → push to GitHub.

| Version | Scope | Status |
|---|---|---|
| V0.1 | Core logic + tests: `rules.py`, `mover.py` (collisions, log, undo), `config.py` | ✅ done |
| V0.2 | Readiness + watcher + worker, headless (`--headless`); browser-pattern integration tests, 500-file burst, latency p95 < 1 s | ✅ done |
| V0.3 | Tray + toasts + pause/resume + start with Windows | ✅ done |
| V0.4 | Window: activity list + per-row undo, Cleanup preview, Settings + groups editor | ✅ done |
| V0.5 | Packaging: `build.ps1` → single exe; manual browser tests | ✅ built (manual browser checklist: docs/manual-test.md) |

Update the Status column when a milestone ships.

## Conventions

- Test-first for logic (rules, mover, readiness, worker). Keep `rules.py` pure.
- Pass time/clock and paths in rather than reading globals, so tests are fast and deterministic.
- Use `ctypes` for Win32 calls (Known Folder, exclusive open, mutex, Run key via `winreg`) — no pywin32 dependency.
- Logging via the stdlib `logging` module; never `print` in app code.
- `watcher.py` subclasses watchdog's Windows reader (`_LowLatencyReader`) because stock watchdog batches events for a full 1 s; a shorter observer timeout costs measurable idle CPU instead. It touches watchdog internals, so watchdog is pinned `<8` — the latency test in `tests/integration` guards it. Re-check it when bumping watchdog.
- `app.py` (`App`) wires config + move log + worker + watcher; tray/UI build on it. `--folder` overrides are never saved.
- Threads: Tk owns the main thread (`gui.py`); pystray runs detached; worker/watcher have their own threads. Tcl is built threaded, so other threads hand work to the UI with `gui.post(fn)` (`root.after`). Slow operations (cleanup, undo) run on short-lived threads, never on the Tk thread.
- Undo must go through `App.undo_*`, which tells the worker to leave restored files alone (`Worker.suppress`, keyed on size+mtime); calling `MoveLog.undo_*` directly would let the watcher re-sort them.
- Start with Windows: the packaged exe writes the Run key on start (default on). Running from source never writes it unless the user turns it on in Settings. Tests use a throwaway key (`Software\TidyLoadTest\Run`).
- Integration tests never touch the real Downloads folder. Don't run the app against the real Downloads during development; use `--folder <temp dir> --data-dir <temp dir>`.
- Commit messages: `V0.#: <summary>` for milestone commits.
