import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowCounterClockwise,
  ArrowUUpLeft,
  CaretDown,
  FolderOpen,
  MagnifyingGlass,
  X,
} from "@phosphor-icons/react";
import { AppSnapshot, UndoResult, fileNameFromPath, formatTime, plural } from "../types";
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
    return parts.join(", ");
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
          <h1 className="text-[20px] font-medium tracking-[-0.01em] text-neutral-100">
            Activity
          </h1>
          <button
            type="button"
            onClick={() => {
              if (folders.length === 1) {
                invoke("open_folder", { path: folders[0] });
              } else {
                setShowFoldersMenu((v) => !v);
              }
            }}
            title={folders.join("\n")}
            className="mt-1 inline-flex max-w-full items-center gap-2 text-[14px] text-neutral-400 transition-colors duration-150 hover:text-neutral-100"
          >
            <FolderOpen size={14} weight="regular" className="shrink-0 text-neutral-500" />
            <span className="truncate">
              {folders.length === 1 ? folders[0] : plural(folders.length, "folder")}
            </span>
            {folders.length > 1 && (
              <CaretDown
                size={14}
                weight="regular"
                className={`shrink-0 text-neutral-500 transition-transform duration-150 ${
                  showFoldersMenu ? "rotate-180" : ""
                }`}
              />
            )}
          </button>

          {showFoldersMenu && folders.length > 1 && (
            <div
              role="menu"
              className="animate-surface-enter absolute top-14 left-0 z-40 w-80 rounded-[12px] border border-neutral-700 bg-neutral-850 p-1"
            >
              {folders.map((folder) => (
                <button
                  key={folder}
                  type="button"
                  role="menuitem"
                  title={folder}
                  onClick={() => {
                    invoke("open_folder", { path: folder });
                    setShowFoldersMenu(false);
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[14px] text-neutral-100 transition-colors duration-150 hover:bg-neutral-800"
                >
                  <FolderOpen size={14} weight="regular" className="shrink-0 text-neutral-500" />
                  <span className="truncate">{folder}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleUndoLast}
            disabled={snapshot.undoable_count === 0 || busyId !== null}
            className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-[background-color,transform] duration-150 hover:bg-neutral-700 active:scale-[0.98] disabled:opacity-40"
          >
            <ArrowCounterClockwise size={14} weight="regular" className="text-neutral-400" />
            Undo last
          </button>
          <button
            type="button"
            onClick={onOpenCleanup}
            className="inline-flex h-10 items-center rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98]"
          >
            Clean up
          </button>
        </div>
      </div>

      {/* Inline Feedback */}
      {banner && (
        <div
          role="status"
          className="animate-surface-enter mb-4 flex h-10 items-center justify-between rounded-[8px] border border-neutral-700 bg-neutral-850 pr-1 pl-4 text-[14px] text-neutral-100"
        >
          <span className="truncate">{banner}</span>
          <button
            type="button"
            onClick={() => onSetBanner(null)}
            aria-label="Dismiss"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-100"
          >
            <X size={16} weight="regular" />
          </button>
        </div>
      )}

      {/* Search */}
      {snapshot.entries.length > 0 && (
        <div className="relative mb-4">
          <MagnifyingGlass
            size={14}
            weight="regular"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500"
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by file or group"
            aria-label="Filter by file or group"
            className="h-10 w-full rounded-[8px] border border-neutral-800 bg-neutral-850 pr-16 pl-10 text-[14px] text-neutral-100 transition-colors duration-150 placeholder:text-neutral-500 focus:border-neutral-600 focus:bg-neutral-800"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute top-1/2 right-1 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[4px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-700 hover:text-neutral-100"
            >
              <X size={16} weight="regular" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[14px] text-neutral-500">
              Ctrl K
            </kbd>
          )}
        </div>
      )}

      {/* Move List */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px] border border-neutral-800 bg-neutral-850">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
            <p className="text-[16px] font-medium text-neutral-100">
              {query ? "No matching files" : "No files sorted yet"}
            </p>
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
              >
                Clear filter
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenCleanup}
                className="h-10 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98]"
              >
                Clean up
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-neutral-800">
            {rows.map((entry) => {
              const fname = fileNameFromPath(entry.dst);
              return (
                <div
                  key={entry.id}
                  className="flex h-12 items-center gap-4 px-4 transition-colors duration-150 hover:bg-neutral-800"
                >
                  <div className="flex w-36 shrink-0 items-center gap-2 text-[14px] text-neutral-400">
                    <GroupIcon
                      group={entry.group}
                      icon={iconByGroup.get(entry.group.toLowerCase())}
                      size={14}
                      className="shrink-0 text-neutral-500"
                    />
                    <span className="truncate">{entry.group}</span>
                  </div>

                  <span
                    title={entry.dst}
                    className={`min-w-0 flex-1 truncate text-[16px] ${
                      entry.undone ? "text-neutral-500 line-through" : "text-neutral-100"
                    }`}
                  >
                    {fname}
                  </span>

                  <span className="shrink-0 text-[14px] tabular-nums text-neutral-500">
                    {formatTime(entry.time)}
                  </span>

                  <div className="flex w-32 shrink-0 items-center justify-end gap-1">
                    {entry.undone ? (
                      <span className="px-2 text-[14px] text-neutral-500">Undone</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => invoke("reveal_in_explorer", { path: entry.dst })}
                          aria-label={`Show ${fname} in Explorer`}
                          className="h-8 rounded-[8px] px-2 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-700 hover:text-neutral-100"
                        >
                          Show
                        </button>
                        <button
                          type="button"
                          disabled={busyId === entry.id}
                          onClick={() => handleUndoEntry(entry.id)}
                          aria-label={`Undo move of ${fname}`}
                          className="inline-flex h-8 items-center gap-1 rounded-[8px] px-2 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-700 hover:text-neutral-100 disabled:opacity-40"
                        >
                          <ArrowUUpLeft size={14} weight="regular" />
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
