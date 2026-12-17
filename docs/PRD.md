# PRD — Download Sorter (Windows)

> Hand this file to Claude Code as the spec. Build in the order given in **§10 Milestones**, test-first where there is logic to test.

## 1. Summary

A small Windows app that keeps the Downloads folder tidy. It runs in the background from startup. Each time a download **finishes**, it moves the file into a folder for its kind of file (Images, Documents, Videos, …) within about a second. A small window shows recent activity, lets the user edit the groups, run a one-off cleanup of files already in Downloads, and undo moves.

## 2. Why

Downloads turns into one long, unsorted list, and finding a file means scrolling or searching. Sorting by hand is tedious, so it never happens. The app should do it automatically and quickly enough that the user never sees the mess build up.

## 3. Goals

- **G1 — Auto-sort new downloads, fast.** A finished download is moved in **≤ 1 s** (target 300–500 ms) after the browser finishes writing it.
- **G2 — Never break a download in progress.** Never move or lock a file that is still being written.
- **G3 — Never lose or overwrite a file.** If the name is already taken, rename the incoming file; never delete.
- **G4 — Light on resources.** Idle CPU ≈ 0% (event-driven, no polling loop); RAM under ~60 MB.
- **G5 — One-click cleanup and undo** for files already in Downloads.
- **G6 — The user can edit groups** (which extensions go to which folder).

## 4. Non-goals (v1)

- No sorting by date, by source website, or by file contents; extension only.
- No cloud sync, no other watched folders beyond one (the setting is in place for later), no macOS/Linux.
- No recursion: only files sitting directly in Downloads are sorted. Existing subfolders are left alone.

## 5. Anti-goals (fails even if it "works")

- It moves a file the browser is still writing, and the download breaks or "Failed – file missing".
- It moves a file just as the user clicks "Open" in the browser and the open fails. Mitigation: the move happens after the file is complete, and the browser's download list still points to the old path. This is accepted. The tray toast shows the new location (see §7.4).
- It overwrites or deletes anything.
- It quietly uses noticeable CPU or battery.

## 6. Approaches considered

| Approach | Speed | Trade-off | Verdict |
|---|---|---|---|
| **A. Python + `watchdog` (ReadDirectoryChangesW) + tray app** | Instant OS events | Python runtime bundled by PyInstaller (~25–40 MB exe) | **Chosen.** Event-driven, simple, fast enough by a wide margin |
| B. Polling the folder every N seconds | Up to N s lag, wasted CPU | Simplest code | Rejected: conflicts with "really fast" and G4 |
| C. Native C#/.NET `FileSystemWatcher` | Instant | Different stack, more UI boilerplate | Not needed; the delay comes from waiting for the browser, not from the language |

**Key insight for speed:** the OS notifies us within milliseconds either way. What determines the real delay is **knowing when the download is complete.** The work goes into the completion detection in §7.2, not into faster file operations. Moves on the same drive use `os.replace`, a metadata rename, which is instant even for multi-GB files.

## 7. Functional requirements

### 7.1 Watcher
- Watch the configured folder (default: the user's real Downloads path, resolved via `SHGetKnownFolderPath(FOLDERID_Downloads)` so a relocated Downloads folder still works) **non-recursively**.
- React to `created` and `moved` events (the destination name for `moved`, since browsers rename `x.crdownload` → `x.pdf`). Also handle `modified` to re-check pending files.
- On startup, do **not** auto-sort existing files. That is what the Cleanup button is for. *(Builder's call: may add a setting "Also sort existing files on startup", default off.)*

### 7.2 "Download finished" detection (the critical part)
A file is a candidate only if **all** hold:
1. Its extension is **not** a temp/partial one: `.crdownload` (Chrome/Edge/Brave), `.part` (Firefox), `.partial` (old Edge), `.download` (Safari), `.tmp`, `.opdownload` (Opera), `.!ut`, `.!qb` (torrent clients). Keep this list in config.
2. It is not hidden/system, and not `desktop.ini` or `~$*` Office lock files.
3. It is **not zero bytes**. Firefox creates an empty placeholder with the final name while `.part` fills, then replaces it. Zero-byte files are ignored until a later event shows them non-empty. *(A genuinely empty finished file: sort it if it is still 0 bytes after 10 s with no `.part` sibling.)*
4. **Stable:** size and mtime unchanged across a short debounce, **250 ms** by default and configurable.
5. **Not locked:** opening it with exclusive access (`CreateFileW` with share mode 0, or try `os.rename` to itself) succeeds. If it fails, retry with backoff (250 ms, 500 ms, 1 s, 2 s, then every 5 s) for up to 10 min, then give up and log it.

Implement this as a **pending set + one worker thread**: events only add the path to the pending set (deduplicated). The worker checks pending paths and moves ready ones. This keeps the event thread non-blocking and collapses bursts of events into one check per file.

### 7.3 Sorting rules
- Map extension (case-insensitive, last suffix; special-case `.tar.gz`, `.tar.bz2`, `.tar.xz` → Archives) → group folder name.
- Default groups:

| Folder | Extensions |
|---|---|
| Images | jpg, jpeg, png, gif, webp, svg, heic, bmp, tiff, ico, avif |
| Documents | pdf, doc, docx, txt, rtf, odt, xls, xlsx, csv, ppt, pptx, md, epub |
| Videos | mp4, mkv, mov, avi, webm, wmv, flv, m4v |
| Audio | mp3, wav, flac, m4a, aac, ogg, wma, opus |
| Archives | zip, rar, 7z, tar, gz, bz2, xz, tar.gz, iso |
| Installers | exe, msi, msix, appx, appinstaller |
| Code | py, js, ts, html, css, json, xml, yml, yaml, sh, ps1, bat, java, c, cpp, cs, go, rs, ipynb |
| Torrents | torrent |
| Other | *(anything unmatched, including no extension)* |

- Group folders are created inside Downloads on first use (`Downloads\Images\…`).
- Destination folder name is configurable per group. "Other" can be turned off, in which case unknown files are left in place.

### 7.4 Moving
- Same-volume move with `os.replace` after checking the destination name is free. On a name collision, pick `name (1).ext`, `name (2).ext`, … Compute and claim the name atomically enough: check, then move. If the move fails because the name was taken in between, retry with the next number.
- After each move: append to the **move log** (§7.6) and show a **Windows toast**: "report.pdf → Documents", clicking it opens the folder with the file selected (`explorer /select,`). Toasts can be turned off and are batched when > 3 files land within 2 s ("5 files sorted").

### 7.5 Tray + window
- **Tray icon** (always, while running). Menu: *Open*, *Pause sorting / Resume*, *Sort existing files now*, *Undo last*, *Open Downloads*, *Quit*.
- **Window** (opened from tray), single screen:
  - Status line: "Watching C:\Users\…\Downloads · Active" with a Pause toggle.
  - **Recent activity** list (last 50 moves): file, from → to, time, and an *Undo* per row.
  - **Cleanup** button: preview list of existing files and their target folders, then **Organize** to apply. Preview shows counts per group.
  - **Undo last batch** button.
  - **Settings** tab: watched folder, groups editor (add/rename group, add/remove extensions, drag an extension between groups), debounce ms, toasts on/off, start with Windows on/off, "Other" folder on/off.
- Closing the window hides it to tray; *Quit* in the tray exits.
- Single instance only: a second launch focuses the existing window (named mutex).

### 7.6 Undo + log
- Move log: `%APPDATA%\DownloadSorter\moves.jsonl`, one line per move `{batch_id, src, dst, time}`. Auto-sort moves within 2 s share a batch; a Cleanup run is one batch.
- Undo moves files back to their original path. If the original name is taken now, use the `(1)` rule. Skip files that no longer exist at `dst` and report how many were skipped.
- Undo is available for the last 20 batches; the log is trimmed to ~5,000 lines.

### 7.7 Startup
- "Start with Windows" (default **on** after first run) writes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\DownloadSorter` → exe path with `--background` (starts to tray, no window).

### 7.8 Config
- `%APPDATA%\DownloadSorter\config.json`: watched folder, groups, temp extensions, debounce, toggles. Validated on load; if it is corrupt, back it up as `config.bad.json` and fall back to defaults.
- Changes from Settings take effect immediately without restart.

## 8. Non-functional

| Requirement | Target |
|---|---|
| Finish→moved latency (same drive) | p95 ≤ 1 s, typical ≤ 500 ms |
| Idle CPU | ~0% (no polling while nothing is pending) |
| Memory | < 60 MB |
| Burst | 500 files dropped at once sorted in < 5 s, UI stays responsive |
| Robustness | Survives Downloads being temporarily unavailable (e.g. OneDrive/redirected): retry watch every 10 s |
| Logging | Rotating `app.log` in `%APPDATA%\DownloadSorter\`, 1 MB × 3 |

## 9. Tech stack

- **Python 3.12+**
- `watchdog`: filesystem events (uses ReadDirectoryChangesW on Windows)
- `pystray` + `Pillow`: tray icon
- `customtkinter` (on tkinter): window. Light, no Qt dependency. *(Builder may swap for PySide6 if the groups drag-and-drop editor is awkward in Tk.)*
- `win11toast` or `windows-toasts`: notifications
- `pywin32` or `ctypes`: Known Folder path, exclusive-open check, single-instance mutex
- `pytest`: tests
- **PyInstaller** `--onefile --noconsole` → `DownloadSorter.exe`

### Suggested layout
```
download-sorter/
  src/download_sorter/
    __main__.py        # arg parsing (--background), single instance, wires everything
    config.py          # load/save/validate, defaults
    rules.py           # extension → group (pure, heavily tested)
    readiness.py       # temp-ext / zero-byte / stable / locked checks
    watcher.py         # watchdog handler → pending set
    worker.py          # pending loop, retries, calls mover
    mover.py           # collision-safe move, move log, undo
    tray.py            # pystray icon + menu
    ui/                # window, activity list, cleanup preview, settings
    notify.py          # toasts + batching
    startup.py         # HKCU Run key
  tests/
  pyproject.toml
  build.ps1            # PyInstaller build
```

## 10. Milestones (build in this order)

1. **Core logic + tests, no UI:** `rules.py`, `mover.py` (collision naming, log, undo), `config.py`. Unit tests for every default extension, `.tar.gz`, no-extension, uppercase `.PDF`, collisions, undo with missing file.
2. **Readiness + watcher + worker, headless:** `python -m download_sorter --headless` sorts new files in the folder and logs them. Integration tests that simulate the browser patterns in a temp dir:
   - Chrome: write `x.crdownload` in chunks, then rename to `x.pdf` → moved once, after rename.
   - Firefox: create empty `x.pdf` + growing `x.pdf.part`, then replace `x.pdf` → moved once with the full size.
   - File held open with an exclusive lock → not moved until released.
   - 500 files at once → all moved, no duplicates, < 5 s.
   - Latency test: time from rename to moved, assert p95 < 1 s.
3. **Tray + toasts + pause/resume + start with Windows.**
4. **Window:** activity list with per-row undo, Cleanup with preview, Settings and groups editor.
5. **Packaging:** `build.ps1` → single exe; manual test on a real Chrome, Edge and Firefox download (small file and a >1 GB file).

## 11. Acceptance criteria

- [ ] Download a PDF in Chrome, Edge and Firefox: each lands in `Downloads\Documents` within ~1 s of the browser showing "done", and opens fine.
- [ ] A large download (>1 GB) is never touched while in progress, and is moved after it finishes.
- [ ] Downloading `report.pdf` twice gives `Documents\report.pdf` and `Documents\report (1).pdf`.
- [ ] Cleanup preview matches what is moved; Undo puts everything back.
- [ ] Pause stops sorting; Resume picks up again (files that arrived while paused are **not** auto-sorted. Use Cleanup).
- [ ] Rebooting: the app is in the tray and sorting, with no window shown.
- [ ] Idle CPU ~0% in Task Manager over 5 minutes.
- [ ] Moving an extension to another group in Settings applies to the very next download.

## 12. Left to the builder

- Exact UI styling and icon art (simple folder-with-arrow tray icon is fine).
- Toast library choice, as long as clicking opens the file's folder.
- Whether to use `pywin32` or plain `ctypes`.
- Exact retry timings within the ranges above.
