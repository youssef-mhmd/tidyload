# tidyload — Download Sorter for Windows

Keeps your Downloads folder tidy. When a download finishes, it is moved into a folder for its kind of file (Images, Documents, Videos, …) within about a second. It never touches a file that is still downloading, and it never overwrites or deletes anything.

Spec: [docs/PRD.md](docs/PRD.md).

## Development

Requires [uv](https://docs.astral.sh/uv/).

```powershell
uv sync
uv run pytest
```

## Status

| Version | Scope |
|---|---|
| V0.1 | Core logic: sorting rules, collision-safe mover, move log + undo, config |
