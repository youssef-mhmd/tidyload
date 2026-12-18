import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, FolderOpen, RotateCcw, Search, Undo2, X } from "lucide-react";
import {
  AppSnapshot,
  UndoResult,
  fileNameFromPath,
  formatTime,
  groupBadgeStyle,
  plural,
} from "../types";
import { GroupIcon } from "./GroupIcon";

interface Props {
  snapshot: AppSnapshot;
  banner: string | null;
  onSetBanner: (msg: string | null) => void;
  onOpenCleanup: () => void;
  onRefresh: () => void;
}

export function ActivityView({
  snapshot,
  banner,
  onSetBanner,
  onOpenCleanup,
  onRefresh,
}: Props) {
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showFoldersMenu, setShowFoldersMenu] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const iconByGroup = useMemo(() => {
    const map = new Map<string, string | null | undefined>();
    for (const g of snapshot.config.groups) {
      map.set(g.name.toLowerCase(), g.icon);
    }
    return map;
  }, [snapshot.config.groups]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const recent = snapshot.entries.slice(-50).reverse();
    if (!q) return recent;
    return recent.filter(
      (e) =>
        fileNameFromPath(e.dst).toLowerCase().includes(q) ||
        e.group.toLowerCase().includes(q)
    );
  }, [snapshot.entries, query]);

  const formatUndoMsg = (r: UndoResult) => {
    if (r.restored === 0 && r.skipped === 0 && r.failed === 0) return "Nothing to undo";
    const parts = [`Restored ${plural(r.restored, "file")}`];
    if (r.skipped) parts.push(`${r.skipped} skipped`);
    if (r.failed) parts.push(`${r.failed} failed`);
    return parts.join(" · ");
  };

  const handleUndoEntry = async (id: string) => {
    setBusyId(id);
    try {
      const r = await invoke<UndoResult>("undo_entry", { entryId: id });
      onSetBanner(formatUndoMsg(r));
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleUndoLast = async () => {
    setBusyId("__last__");
    try {
      const r = await invoke<UndoResult>("undo_last");
      onSetBanner(formatUndoMsg(r));
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const folders =
    snapshot.config.watched_folders?.length > 0
      ? snapshot.config.watched_folders
      : [snapshot.config.watched_folder];

  return (
    <div className="flex h-full flex-col px-8 py-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 pb-6">
        <div className="relative min-w-0">
          <h1 className="text-2xl font-medium tracking-[-0.01em] text-[#ededed]">Activity</h1>
          <button
            onClick={() => {
              if (folders.length === 1) {
                invoke("open_folder", { path: folders[0] });
              } else {
                setShowFoldersMenu((v) => !v);
              }
            }}
            title={folders.join("\n")}
            className="mt-1 inline-flex max-w-full items-center gap-1.5 text-[13px] text-[#85858b] transition-colors duration-150 hover:text-[#ededed]"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate">
              {folders.length === 1 ? folders[0] : `Watching ${plural(folders.length, "folder")}`}
            </span>
            {folders.length > 1 && (
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  showFoldersMenu ? "rotate-180" : ""
                }`}
                strokeWidth={1.5}
              />
            )}
          </button>

          {showFoldersMenu && folders.length > 1 && (
            <div
              role="menu"
              className="absolute top-14 left-0 z-40 w-80 rounded-xl border border-[#ededed]/[0.1] bg-[#19191b] p-1"
            >
              <p className="px-2.5 py-1 text-[11px] text-[#85858b]">Open watched folder</p>
              {folders.map((folder) => (
                <button
                  key={folder}
                  role="menuitem"
                  title={folder}
                  onClick={() => {
                    invoke("open_folder", { path: folder });
                    setShowFoldersMenu(false);
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12px] text-[#ededed] transition-colors duration-150 hover:bg-[#232325]"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                  <span className="truncate">{folder}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={handleUndoLast}
            disabled={snapshot.undoable_count === 0 || busyId !== null}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-4 text-[13px] font-medium text-[#ededed] transition-[background-color,transform] duration-150 hover:bg-[#2c2c2f] active:scale-[0.98] disabled:opacity-35"
          >
            <RotateCcw className="h-4 w-4 text-[#a1a1a6]" strokeWidth={1.5} />
            Undo last
          </button>
          <button
            onClick={onOpenCleanup}
            className="inline-flex h-9 items-center rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#141415] transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98]"
          >
            Clean up
          </button>
        </div>
      </div>

      {/* Inline Feedback */}
      {banner && (
        <div
          role="status"
          className="mb-4 flex h-10 items-center justify-between rounded-lg border border-[#ededed]/[0.08] bg-[#19191b] px-4 text-[13px] text-[#ededed]"
        >
          <span>{banner}</span>
          <button
            onClick={() => onSetBanner(null)}
            aria-label="Dismiss"
            className="rounded p-1 text-[#85858b] transition-colors duration-150 hover:text-[#ededed]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* Search */}
      {snapshot.entries.length > 0 && (
        <div className="relative mb-4">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#85858b]"
            strokeWidth={1.5}
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by file or folder"
            aria-label="Filter by file or folder"
            className="h-9 w-full rounded-lg border border-[#ededed]/[0.08] bg-[#19191b] pr-16 pl-9 text-[13px] text-[#ededed] transition-colors duration-150 placeholder:text-[#85858b] focus:border-[#ededed]/25 focus:bg-[#232325]"
          />
          {query ? (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-[#85858b] hover:text-[#ededed]"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-[#ededed]/[0.08] bg-[#232325] px-1.5 py-0.5 font-mono text-[11px] text-[#85858b]">
              Ctrl K
            </kbd>
          )}
        </div>
      )}

      {/* Move List */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-[15px] font-medium text-[#ededed]">
              {query ? "No matching files" : "No files sorted yet"}
            </p>
            <p className="mt-1 max-w-sm text-[13px] text-[#85858b]">
              {query
                ? "Clear the filter to see recent moves"
                : "Finished downloads are sorted automatically and appear here"}
            </p>
            {query ? (
              <button
                onClick={() => setQuery("")}
                className="mt-4 h-9 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-4 text-[13px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
              >
                Clear filter
              </button>
            ) : (
              <button
                onClick={onOpenCleanup}
                className="mt-4 h-9 rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#141415] transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98]"
              >
                Clean up existing files
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#ededed]/[0.06]">
            {rows.map((entry) => {
              const style = groupBadgeStyle(entry.group);
              const fname = fileNameFromPath(entry.dst);
              return (
                <div
                  key={entry.id}
                  className="group flex h-11 items-center gap-4 px-4 transition-colors duration-150 hover:bg-[#232325]/70"
                >
                  <div className="flex w-32 shrink-0 items-center gap-2 text-[13px] text-[#a1a1a6]">
                    <GroupIcon
                      group={entry.group}
                      icon={iconByGroup.get(entry.group.toLowerCase())}
                      className="h-4 w-4 shrink-0 text-[#85858b]"
                    />
                    <span className="truncate">{entry.group}</span>
                    <span className={`ml-auto h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
                  </div>

                  <span
                    title={entry.dst}
                    className={`min-w-0 flex-1 truncate text-[14px] ${
                      entry.undone ? "text-[#85858b] line-through" : "text-[#ededed]"
                    }`}
                  >
                    {fname}
                  </span>

                  <span className="shrink-0 font-mono text-[12px] tabular-nums text-[#85858b]">
                    {formatTime(entry.time)}
                  </span>

                  <div className="flex w-28 shrink-0 items-center justify-end gap-1">
                    {entry.undone ? (
                      <span className="text-[12px] text-[#85858b]">Undone</span>
                    ) : (
                      <>
                        <button
                          onClick={() => invoke("reveal_in_explorer", { path: entry.dst })}
                          aria-label={`Show ${fname} in Explorer`}
                          className="rounded-md px-2 py-1 text-[12px] text-[#a1a1a6] transition-colors duration-150 hover:bg-[#ededed]/[0.08] hover:text-[#ededed]"
                        >
                          Show
                        </button>
                        <button
                          disabled={busyId === entry.id}
                          onClick={() => handleUndoEntry(entry.id)}
                          aria-label={`Undo move of ${fname}`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-[#a1a1a6] transition-colors duration-150 hover:bg-[#ededed]/[0.08] hover:text-[#ededed] disabled:opacity-40"
                        >
                          <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Undo
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
