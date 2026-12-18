<p align="center">
  <img src="brand/final/tidyload-horizontal.svg" alt="TidyLoad" width="320">
</p>

<p align="center">
  <strong>Download a file. Find it already in the right folder.</strong><br>
  A small Windows desktop app that watches your Downloads folders and sorts
  finished files by type within a second — no polling, no broken downloads.
</p>

<p align="center">
  <a href="https://github.com/youssef-mhmd/tidyload/releases">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-to-use-it">How to use it</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#development">Development</a>
</p>

---

## What is TidyLoad?

TidyLoad is a quiet Windows background app that keeps your Downloads folder
from turning into one long unsorted list. The moment a browser finishes writing
a download, TidyLoad moves it into a subfolder for its kind of file (`Images`,
`Documents`, `Videos`, `Archives`, …) in under a second.

It never touches a file while Chrome, Edge, Firefox, or a torrent client is
still writing it, and it never overwrites or deletes anything. Behind the
scenes is a small Rust engine that sleeps at ~0% CPU until the OS reports a new
file.

## Features

| | |
|---|---|
| **Sub-second sorting** | Event-driven via Windows `ReadDirectoryChangesW` — finished downloads move in ~300 ms with ~0% idle CPU. |
| **Never breaks a download** | Ignores `.crdownload`, `.part`, `.partial`, `.tmp`, hidden/system files, zero-byte Firefox placeholders, and locked files (`CreateFileW` exclusive-open check). |
| **Never overwrites or deletes** | Name collisions become `report (1).pdf`, `report (2).pdf`, … using atomic same-volume renames. |
| **Multiple watched folders** | Watch your Downloads folder plus any extra folders you add in Settings. Each sorts into its own subfolders. |
| **One-click Cleanup & Undo** | Preview every loose file and its target folder before moving, or undo any single row or whole batch in one click. |
| **Custom groups & topic icons** | Add, rename, or remove groups, pick a topic icon, and drag extensions between groups. |
| **Auto-clean new folders** | Optionally organize existing files automatically whenever you add a new watched folder. |
| **First-run setup** | On first launch, choose startup, minimized-to-tray, folders to watch, and whether to auto-clean right away. |
| **Self-updating** | Checks this repository's GitHub Releases and updates in place when you choose to install. |

## Install

1. Open the [Releases page](https://github.com/youssef-mhmd/tidyload/releases).
2. Download and run `TidyLoad_…_x64-setup.exe` from the latest release.
3. Open TidyLoad. On first launch, a short setup screen asks whether to
   start with Windows, start minimized to the tray, which folders to watch, and
   whether to clean existing files.

## How to use it

1. **Let it run in the tray.** Closing the window hides TidyLoad to the system
   tray; right-click the tray icon for Pause/Resume, Sort existing files, Undo
   last, Open Downloads, or Quit.
2. **Activity** (<kbd>Ctrl</kbd>+<kbd>1</kbd>) shows the last 50 sorted files
   with <kbd>Ctrl</kbd>+<kbd>K</kbd> search, **Show** (opens Explorer with the
   file selected), **Undo** per row, **Undo last**, and **Clean up**.
3. **Groups** (<kbd>Ctrl</kbd>+<kbd>2</kbd>) lets you pick topic icons, rename
   destination folders, add extensions, and drag extension pills between groups.
4. **Settings** (<kbd>Ctrl</kbd>+<kbd>3</kbd>) manages watched folders, startup
   and tray options, auto-clean on new folders, notifications, stability wait
   time, and app updates (**Check now**).

## How it works

```
 browser finishes ──▶ ReadDirectoryChangesW ──▶ readiness checks ──▶ safe rename ──▶ folder + moves.jsonl
                      (notify, non-recursive)   (temp/0B/stable/     (name (1).ext)  (undoable for 20 batches)
                                                 exclusive lock)
```

- **Readiness before moving:** a file is only moved once it has no partial
  extension, is not hidden/system/`desktop.ini`/`~$*`, is non-empty (or stays
  0 bytes for 10 s with no `.part` sibling), stays unchanged across the
  debounce window (250 ms default), and opens exclusively (`dwShareMode = 0`).
- **Zero idle polling:** the worker thread blocks on a condition variable when
  nothing is pending.
- **App data:** `config.json` and `moves.jsonl` live in
  `%APPDATA%\DownloadSorter\`. A corrupt `config.json` is backed up to
  `config.bad.json` and reset to defaults.

## Privacy

No accounts, no telemetry, no analytics. TidyLoad only connects to **GitHub**
(`api.github.com/repos/youssef-mhmd/tidyload/releases/latest`) when checking
for or downloading a new release. Everything else runs locally on your machine.

## Development

Built with Rust, [Tauri v2](https://tauri.app), React 19, TypeScript, and
Tailwind CSS v4.

**Prerequisites:** Rust (stable), Node.js 22+, and [pnpm](https://pnpm.io/).

```powershell
pnpm install
pnpm tauri dev                 # run with hot reload

cd src-tauri; cargo test       # Rust unit + browser-pattern integration tests
pnpm build                     # TypeScript check + frontend bundle
pnpm tauri build --no-bundle   # release binary -> src-tauri\target\release\tidyload.exe
```

To test against a scratch folder without touching your real Downloads:

```powershell
.\src-tauri\target\release\tidyload.exe --folder "$env:TEMP\tidyload-test\dl" --data-dir "$env:TEMP\tidyload-test\data"
```

### Project layout

| Path | What's there |
|---|---|
| `src/` | React + TypeScript + Tailwind desktop UI (`Activity`, `Groups`, `Settings`, `Onboarding`, frameless `Titlebar`). |
| `src-tauri/src/` | Rust core: `rules`, `config`, `readiness`, `mover`, `cleanup`, `watcher`, `worker`, `startup`, `notify_toast`, `updater`, and Tauri IPC/tray wiring. |
| `brand/` | Brand marks, concepts, and final SVG/PNG/ICO assets. |
| `docs/` | [Product requirements](docs/PRD.md) and [manual test checklist](docs/manual-test.md). |

## Credits

- Built with [Tauri v2](https://tauri.app) and [notify](https://github.com/notify-rs/notify).
- UI icons from [Lucide](https://lucide.dev) (ISC license).
