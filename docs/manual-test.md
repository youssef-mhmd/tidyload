# Manual acceptance test (PRD §11)

Run these against the packaged `dist\DownloadSorter.exe` on a real desktop, with your real Downloads folder.
The automated suite (`uv run pytest`) already covers the simulated browser patterns, collisions, undo, burst and latency.

Build first: `.\build.ps1`, then start `dist\DownloadSorter.exe`.

| # | Check | How | Pass? |
|---|---|---|---|
| 1 | PDF from **Chrome** lands in `Downloads\Documents` within ~1 s of "done", and opens | Download any small PDF; open it from Explorer | |
| 2 | Same in **Edge** | | |
| 3 | Same in **Firefox** | | |
| 4 | Large download (>1 GB) untouched while in progress, moved after | e.g. a Linux ISO; watch Downloads while it runs. The browser must not report "Failed" | |
| 5 | Same name twice → `report.pdf` and `report (1).pdf` | Download the same PDF twice | |
| 6 | Cleanup preview matches what moves; Undo puts everything back | Put a few loose files in Downloads (pause first), Clean up Downloads… → Organize → Undo last batch | |
| 7 | Pause stops sorting; Resume works; files from while paused are **not** sorted | Tray → Pause sorting, download a file, Resume, download another | |
| 8 | Reboot: app is in the tray and sorting, no window | Settings → Start with Windows on, restart Windows | |
| 9 | Idle CPU ~0% over 5 minutes | Task Manager → Details → DownloadSorter.exe | |
| 10 | Moving an extension to another group applies to the very next download | Settings: drag `pdf` onto Images → Save → download a PDF | |
| 11 | Toast "file → Group"; clicking it opens Explorer with the file selected | | |
| 12 | Launching the exe again focuses the existing window (no second tray icon) | | |

Measured during development (scratch folder, packaged exe): typical latency ~290 ms after rename,
0 ms CPU over 30 s idle, ~26 MB headless.
