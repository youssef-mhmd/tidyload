import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import { Config, Group, formatNumber, plural } from "../types";
import { GROUP_ICON_OPTIONS, GroupIcon, resolveIconId } from "./GroupIcon";

interface Props {
  config: Config;
  onSaved: (cfg: Config) => void;
}

const BAD_EXT_RE = /[<>:"/\\|?*\s]/;

export function GroupsView({ config, onSaved }: Props) {
  const [groups, setGroups] = useState<Group[]>(() => structuredClone(config.groups));
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [search, setSearch] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupIcon, setNewGroupIcon] = useState<string>("folder");
  const [iconPickerFor, setIconPickerFor] = useState<"new" | "active" | null>(null);
  const [extInput, setExtInput] = useState("");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ text: string; kind: "muted" | "ok" | "error" }>({
    text: "Saved",
    kind: "muted",
  });
  const [dragExt, setDragExt] = useState<{ fromIdx: number; ext: string } | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; ext: string } | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!dirty) {
      setGroups(structuredClone(config.groups));
    }
  }, [config.groups, dirty]);

  useEffect(() => {
    const close = () => {
      setCtxMenu(null);
      setIconPickerFor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCtxMenu(null);
        setIconPickerFor(null);
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const openContextMenu = (x: number, y: number, ext: string) => {
    const menuW = 208;
    const menuH = Math.min(groups.length * 36 + 76, 360);
    setCtxMenu({
      x: Math.max(12, Math.min(x, window.innerWidth - menuW - 12)),
      y: Math.max(12, Math.min(y, window.innerHeight - menuH - 12)),
      ext,
    });
  };

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^\.+/, "");
    return groups
      .map((g, idx) => ({ g, idx }))
      .filter(({ g }) => {
        if (!q) return true;
        return (
          g.name.toLowerCase().includes(q) ||
          g.folder.toLowerCase().includes(q) ||
          g.extensions.some((e) => e.includes(q))
        );
      });
  }, [groups, search]);

  const active = groups[selectedIdx] ?? null;

  const markDirty = (text = "Unsaved changes") => {
    setDirty(true);
    setStatus({ text, kind: "muted" });
  };

  const updateSelected = (patch: Partial<Group>) => {
    setGroups((prev) => prev.map((g, i) => (i === selectedIdx ? { ...g, ...patch } : g)));
    markDirty();
  };

  const addGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      setStatus({ text: `Group "${name}" already exists`, kind: "error" });
      return;
    }
    const next = [...groups, { name, folder: name, extensions: [], icon: newGroupIcon }];
    setGroups(next);
    setSelectedIdx(next.length - 1);
    setNewGroupName("");
    setNewGroupIcon("folder");
    setIconPickerFor(null);
    markDirty(`Added ${name}`);
  };

  const deleteGroup = (idx: number) => {
    const name = groups[idx]?.name ?? "group";
    const next = groups.filter((_, i) => i !== idx);
    setGroups(next);
    setSelectedIdx((cur) => (next.length === 0 ? -1 : Math.min(cur, next.length - 1)));
    markDirty(`Deleted ${name}`);
  };

  const moveExtension = (ext: string, toIdx: number) => {
    const targetName = groups[toIdx]?.name ?? "";
    setGroups((prev) =>
      prev.map((g, i) => {
        const without = g.extensions.filter((e) => e !== ext);
        if (i === toIdx) {
          return { ...g, extensions: without.includes(ext) ? without : [...without, ext] };
        }
        return { ...g, extensions: without };
      })
    );
    markDirty(`Moved .${ext} to ${targetName}`);
  };

  const removeExtension = (gi: number, ext: string) => {
    setGroups((prev) =>
      prev.map((g, i) =>
        i === gi ? { ...g, extensions: g.extensions.filter((e) => e !== ext) } : g
      )
    );
    markDirty(`Removed .${ext}`);
  };

  const addExtensions = () => {
    if (!active) return;
    const tokens = extInput
      .split(/[\s,;]+/)
      .map((t) => t.trim().replace(/^\.+/, "").toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;

    for (const tok of tokens) {
      if (BAD_EXT_RE.test(tok)) {
        setStatus({ text: `"${tok}" is not a valid extension`, kind: "error" });
        return;
      }
    }

    const next = groups.map((g, i) => {
      if (i === selectedIdx) {
        const merged = [...g.extensions];
        for (const tok of tokens) {
          if (!merged.includes(tok)) merged.push(tok);
        }
        return { ...g, extensions: merged };
      }
      return { ...g, extensions: g.extensions.filter((e) => !tokens.includes(e)) };
    });

    setGroups(next);
    setExtInput("");
    markDirty(`Added ${plural(tokens.length, "extension")}`);
  };

  const handleSave = async () => {
    try {
      const updated = await invoke<Config>("save_config", {
        config: { ...config, groups },
      });
      setGroups(structuredClone(updated.groups));
      setDirty(false);
      setStatus({ text: "Saved", kind: "ok" });
      onSaved(updated);
    } catch (err) {
      setStatus({ text: String(err), kind: "error" });
    }
  };

  const handleDiscard = () => {
    setGroups(structuredClone(config.groups));
    setSelectedIdx((cur) =>
      config.groups.length ? Math.min(Math.max(cur, 0), config.groups.length - 1) : -1
    );
    setConfirmDeleteIdx(null);
    setDirty(false);
    setStatus({ text: "Discarded", kind: "muted" });
  };

  return (
    <div className="flex h-full flex-col px-8 py-6">
      <div className="pb-6">
        <h1 className="text-[20px] font-medium tracking-[-0.01em] text-neutral-100">Groups</h1>
      </div>

      {/* Master-Detail Split */}
      <div className="grid min-h-0 flex-1 grid-cols-[240px_1fr] gap-4 pb-4">
        {/* Left List — outer radius 16px = inner radius 8px + padding 8px */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-[16px] border border-neutral-800 bg-neutral-850">
          <div className="border-b border-neutral-800 p-2">
            <div className="relative">
              <MagnifyingGlass
                size={14}
                weight="regular"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter"
                aria-label="Filter groups or extensions"
                className="h-10 w-full rounded-[8px] bg-neutral-900 pr-3 pl-10 text-[14px] text-neutral-100 placeholder:text-neutral-500"
              />
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {filteredGroups.map(({ g, idx }) => {
              const isSelected = idx === selectedIdx;
              const isDropTarget = dragOverIdx === idx && dragExt && dragExt.fromIdx !== idx;
              return (
                <button
                  key={`${idx}-${g.name}`}
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    setConfirmDeleteIdx(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragExt && dragExt.fromIdx !== idx) setDragOverIdx(idx);
                  }}
                  onDragLeave={() => setDragOverIdx((cur) => (cur === idx ? null : cur))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverIdx(null);
                    if (dragExt && dragExt.fromIdx !== idx) {
                      moveExtension(dragExt.ext, idx);
                    }
                    setDragExt(null);
                  }}
                  className={`flex h-10 w-full items-center justify-between gap-2 rounded-[8px] px-3 text-left text-[14px] transition-colors duration-150 ${
                    isDropTarget
                      ? "bg-accent/15 text-neutral-100 ring-1 ring-accent"
                      : isSelected
                        ? "bg-neutral-800 font-medium text-neutral-100"
                        : "text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-100"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GroupIcon
                      group={g.name}
                      icon={g.icon}
                      size={14}
                      className={isSelected ? "shrink-0 text-accent" : "shrink-0 text-neutral-500"}
                    />
                    <span className="truncate">{g.name || "Untitled"}</span>
                  </span>
                  <span className="shrink-0 text-[14px] tabular-nums text-neutral-500">
                    {formatNumber(g.extensions.length)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center gap-2 border-t border-neutral-800 p-2">
            {iconPickerFor === "new" && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="animate-surface-enter absolute right-2 bottom-14 left-2 z-40 rounded-[16px] border border-neutral-700 bg-neutral-800 p-2"
              >
                <div className="grid grid-cols-6 gap-1">
                  {GROUP_ICON_OPTIONS.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      aria-label={label}
                      onClick={() => {
                        setNewGroupIcon(id);
                        setIconPickerFor(null);
                      }}
                      className={`flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors duration-150 ${
                        newGroupIcon === id
                          ? "bg-accent text-neutral-50"
                          : "text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100"
                      }`}
                    >
                      <Icon size={16} weight="regular" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIconPickerFor((cur) => (cur === "new" ? null : "new"));
              }}
              aria-label="Choose icon for new group"
              title="Choose icon"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-neutral-800 bg-neutral-900 text-neutral-400 transition-colors duration-150 hover:text-neutral-100"
            >
              <GroupIcon group="" icon={newGroupIcon} size={16} />
            </button>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addGroup()}
              placeholder="New group"
              aria-label="New group name"
              className="h-10 min-w-0 flex-1 rounded-[8px] bg-neutral-900 px-3 text-[14px] text-neutral-100 placeholder:text-neutral-500"
            />
            <button
              type="button"
              onClick={addGroup}
              aria-label="Add group"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-neutral-700 bg-neutral-800 text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
            >
              <Plus size={16} weight="regular" />
            </button>
          </div>
        </div>

        {/* Right Inspector */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-[16px] border border-neutral-800 bg-neutral-850">
          {!active ? (
            <div className="flex flex-1 items-center justify-center text-[14px] text-neutral-500">
              Select a group
            </div>
          ) : (
            <>
              <div className="border-b border-neutral-800 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="relative flex min-w-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIconPickerFor((cur) => (cur === "active" ? null : "active"));
                      }}
                      title="Change group icon"
                      aria-label="Change group icon"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-neutral-700 bg-neutral-800 text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
                    >
                      <GroupIcon group={active.name} icon={active.icon} size={16} />
                    </button>
                    {iconPickerFor === "active" && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="animate-surface-enter absolute top-12 left-0 z-40 w-60 rounded-[16px] border border-neutral-700 bg-neutral-800 p-2"
                      >
                        <div className="grid grid-cols-6 gap-1">
                          {GROUP_ICON_OPTIONS.map(({ id, label, Icon }) => {
                            const currentId = resolveIconId(active.name, active.icon);
                            return (
                              <button
                                key={id}
                                type="button"
                                title={label}
                                aria-label={label}
                                onClick={() => {
                                  updateSelected({ icon: id });
                                  setIconPickerFor(null);
                                }}
                                className={`flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors duration-150 ${
                                  currentId === id
                                    ? "bg-accent text-neutral-50"
                                    : "text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100"
                                }`}
                              >
                                <Icon size={16} weight="regular" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <span className="truncate text-[16px] font-medium text-neutral-100">
                      {active.name || "Untitled"}
                    </span>
                    <span className="shrink-0 text-[14px] tabular-nums text-neutral-500">
                      {formatNumber(active.extensions.length)}
                    </span>
                  </div>

                  {confirmDeleteIdx === selectedIdx ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          deleteGroup(selectedIdx);
                          setConfirmDeleteIdx(null);
                        }}
                        className="h-8 rounded-[8px] bg-status-danger px-3 text-[14px] font-medium text-neutral-50 transition-colors duration-150 hover:bg-status-danger-hover"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteIdx(null)}
                        className="h-8 rounded-[8px] border border-neutral-700 bg-neutral-800 px-3 text-[14px] text-neutral-400 transition-colors duration-150 hover:text-neutral-100"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteIdx(selectedIdx)}
                      className="h-8 shrink-0 rounded-[8px] px-3 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-status-danger"
                    >
                      Delete group
                    </button>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4">
                  <label className="block">
                    <span className="text-[14px] text-neutral-400">Name</span>
                    <input
                      value={active.name}
                      onChange={(e) => updateSelected({ name: e.target.value })}
                      className="mt-2 h-10 w-full rounded-[8px] border border-neutral-800 bg-neutral-900 px-3 text-[14px] text-neutral-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[14px] text-neutral-400">Folder</span>
                    <input
                      value={active.folder}
                      onChange={(e) => updateSelected({ folder: e.target.value })}
                      className="mt-2 h-10 w-full rounded-[8px] border border-neutral-800 bg-neutral-900 px-3 text-[14px] text-neutral-100"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 border-b border-neutral-800 p-4">
                <input
                  value={extInput}
                  onChange={(e) => setExtInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addExtensions()}
                  placeholder="Add extensions, e.g. jxl, heif"
                  aria-label="Add extensions"
                  className="h-10 flex-1 rounded-[8px] border border-neutral-800 bg-neutral-900 px-3 text-[14px] text-neutral-100 placeholder:text-neutral-500"
                />
                <button
                  type="button"
                  onClick={addExtensions}
                  className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
                >
                  Add
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                {active.extensions.length === 0 ? (
                  <p className="py-8 text-center text-[14px] text-neutral-500">
                    No extensions in this group
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {active.extensions.map((ext) => (
                      <div
                        key={ext}
                        draggable
                        onDragStart={() => setDragExt({ fromIdx: selectedIdx, ext })}
                        onDragEnd={() => {
                          setDragExt(null);
                          setDragOverIdx(null);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openContextMenu(e.clientX, e.clientY, ext);
                        }}
                        className="inline-flex h-8 cursor-grab items-center gap-1 rounded-[8px] border border-neutral-700 bg-neutral-800 pr-1 pl-3 text-[14px] text-neutral-100 transition-colors duration-150 hover:border-neutral-600 active:cursor-grabbing"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            openContextMenu(rect.left, rect.bottom + 4, ext);
                          }}
                          aria-label={`Move or remove .${ext}`}
                        >
                          .{ext}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeExtension(selectedIdx, ext)}
                          aria-label={`Remove .${ext}`}
                          className="flex h-6 w-6 items-center justify-center rounded-[4px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-700 hover:text-neutral-100"
                        >
                          <X size={14} weight="regular" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-4">
        <span
          className={`text-[14px] ${
            status.kind === "error"
              ? "text-status-danger"
              : status.kind === "ok"
                ? "text-status-active"
                : "text-neutral-500"
          }`}
        >
          {status.text}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDiscard}
            disabled={!dirty}
            className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700 disabled:opacity-40"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="h-10 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98]"
          >
            Save changes
          </button>
        </div>
      </div>

      {ctxMenu && (
        <div
          role="menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="animate-surface-enter fixed z-50 w-52 rounded-[12px] border border-neutral-700 bg-neutral-800 p-1"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="px-2 py-1 text-[14px] text-neutral-500">Move .{ctxMenu.ext} to</p>
          {groups.map((g, idx) =>
            idx === selectedIdx ? null : (
              <button
                key={idx}
                type="button"
                role="menuitem"
                onClick={() => {
                  moveExtension(ctxMenu.ext, idx);
                  setCtxMenu(null);
                }}
                className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[14px] text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
              >
                <GroupIcon
                  group={g.name}
                  icon={g.icon}
                  size={14}
                  className="shrink-0 text-neutral-400"
                />
                <span className="truncate">{g.name}</span>
              </button>
            )
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              removeExtension(selectedIdx, ctxMenu.ext);
              setCtxMenu(null);
            }}
            className="mt-1 flex h-8 w-full items-center rounded-[8px] px-2 text-left text-[14px] text-status-danger transition-colors duration-150 hover:bg-status-danger/15"
          >
            Remove .{ctxMenu.ext}
          </button>
        </div>
      )}
    </div>
  );
}
