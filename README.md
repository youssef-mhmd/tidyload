# tidyload — Download Sorter for Windows

Keeps your Downloads folder tidy. When a download finishes, it is moved into a folder for its kind of file (Images, Documents, Videos, …) within about a second. It never touches a file that is still downloading, and it never overwrites or deletes anything.

Spec: [docs/PRD.md](docs/PRD.md).

## Development

Requires [uv](https://docs.astral.sh/uv/).

```powershell
uv sync
uv run pytest

# try it headless against a scratch folder
uv run python -m download_sorter --headless --folder C:\temp\dl --data-dir C:\temp\dl-data
```

## Status

| Version | Scope |
|---|---|
| V0.1 | Core logic: sorting rules, collision-safe mover, move log + undo, config |
| V0.2 | Headless sorter: completion detection, watcher, worker; ~290 ms typical latency |
| V0.3 | Tray icon + menu, toasts (batched), pause/resume, start with Windows, single instance |
| V0.4 | Window: recent activity with per-row undo, Cleanup preview, Settings with drag-and-drop groups editor |
