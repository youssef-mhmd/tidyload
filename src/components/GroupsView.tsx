import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Plus, Search, X } from "lucide-react";
import { Config, Group, groupBadgeStyle, plural } from "../types";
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
    const menuW = 192;
    const menuH = Math.min(groups.length * 32 + 76, 340);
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
        <h1 className="text-2xl font-medium tracking-[-0.01em] text-[#ededed]">Groups</h1>
        <p className="mt-1 text-[13px] text-[#85858b]">
          Drag an extension onto a group or click it to move
        </p>
      </div>

      {/* Master-Detail Split */}
      <div className="grid min-h-0 flex-1 grid-cols-[224px_1fr] gap-4 pb-4">
        {/* Left List */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
          <div className="border-b border-[#ededed]/[0.08] p-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#85858b]"
                strokeWidth={1.5}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter"
                aria-label="Filter groups or extensions"
                className="h-8 w-full rounded-lg bg-[#141415] pr-2.5 pl-8 text-[13px] text-[#ededed] placeholder:text-[#85858b]"
              />
            </div>
          </div>

          <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
            {filteredGroups.map(({ g, idx }) => {
              const isSelected = idx === selectedIdx;
              const isDropTarget = dragOverIdx === idx && dragExt && dragExt.fromIdx !== idx;
              return (
                <button
                  key={`${idx}-${g.name}`}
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
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] transition-colors duration-150 ${
                    isDropTarget
                      ? "bg-[#ff5a36]/15 text-[#ededed] ring-1 ring-[#ff5a36]"
                      : isSelected
                        ? "bg-[#232325] font-medium text-[#ededed]"
                        : "text-[#a1a1a6] hover:bg-[#232325]/50 hover:text-[#ededed]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GroupIcon
                      group={g.name}
                      icon={g.icon}
                      className={`h-4 w-4 shrink-0 ${isSelected ? "text-[#ededed]" : "text-[#85858b]"}`}
                    />
                    <span className="truncate">{g.name || "Untitled"}</span>
                  </span>
                  <span className="font-mono text-[12px] tabular-nums text-[#85858b]">
                    {g.extensions.length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center gap-1.5 border-t border-[#ededed]/[0.08] p-2">
            {iconPickerFor === "new" && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-2 bottom-12 left-2 z-40 rounded-xl border border-[#ededed]/[0.1] bg-[#232325] p-2"
              >
                <p className="mb-1.5 px-1 text-[11px] text-[#85858b]">Choose icon</p>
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
                      className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150 ${
                        newGroupIcon === id
                          ? "bg-[#ededed] text-[#141415]"
                          : "text-[#a1a1a6] hover:bg-[#ededed]/[0.08] hover:text-[#ededed]"
                      }`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#ededed]/[0.08] bg-[#141415] text-[#a1a1a6] transition-colors duration-150 hover:text-[#ededed]"
            >
              <GroupIcon group="" icon={newGroupIcon} className="h-4 w-4" />
            </button>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addGroup()}
              placeholder="New group"
              aria-label="New group name"
              className="h-8 min-w-0 flex-1 rounded-lg bg-[#141415] px-2.5 text-[13px] text-[#ededed] placeholder:text-[#85858b]"
            />
            <button
              onClick={addGroup}
              aria-label="Add group"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#ededed]/[0.08] bg-[#232325] text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Right Inspector */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
          {!active ? (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[#85858b]">
              Select a group
            </div>
          ) : (
            <>
              <div className="border-b border-[#ededed]/[0.08] p-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="relative flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIconPickerFor((cur) => (cur === "active" ? null : "active"));
                      }}
                      title="Change group icon"
                      aria-label="Change group icon"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ededed]/[0.08] bg-[#232325] text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
                    >
                      <GroupIcon group={active.name} icon={active.icon} className="h-4 w-4" />
                    </button>
                    {iconPickerFor === "active" && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-10 left-0 z-40 w-56 rounded-xl border border-[#ededed]/[0.1] bg-[#232325] p-2.5"
                      >
                        <p className="mb-2 px-1 text-[11px] text-[#85858b]">Choose topic icon</p>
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
                                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 ${
                                  currentId === id
                                    ? "bg-[#ededed] text-[#141415]"
                                    : "text-[#a1a1a6] hover:bg-[#ededed]/[0.08] hover:text-[#ededed]"
                                }`}
                              >
                                <Icon className="h-4 w-4" strokeWidth={1.5} />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <span className="text-[15px] font-medium text-[#ededed]">
                      {active.name || "Untitled"}
                    </span>
                    <span className="font-mono text-[12px] text-[#85858b]">
                      {active.extensions.length}
                    </span>
                  </div>

                  {confirmDeleteIdx === selectedIdx ? (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          deleteGroup(selectedIdx);
                          setConfirmDeleteIdx(null);
                        }}
                        className="h-8 rounded-lg bg-[#e5484d] px-3 text-[12px] font-medium text-white transition-colors duration-150 hover:bg-[#dc2626]"
                      >
                        Confirm delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteIdx(null)}
                        className="h-8 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-3 text-[12px] text-[#a1a1a6] hover:text-[#ededed]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteIdx(selectedIdx)}
                      className="text-[12px] text-[#85858b] transition-colors duration-150 hover:text-[#e5484d]"
                    >
                      Delete group
                    </button>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4">
                  <label className="block">
                    <span className="text-[12px] text-[#85858b]">Name</span>
                    <input
                      value={active.name}
                      onChange={(e) => updateSelected({ name: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#ededed]/[0.08] bg-[#141415] px-3 text-[13px] text-[#ededed]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] text-[#85858b]">Folder</span>
                    <input
                      value={active.folder}
                      onChange={(e) => updateSelected({ folder: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#ededed]/[0.08] bg-[#141415] px-3 text-[13px] text-[#ededed]"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 border-b border-[#ededed]/[0.08] px-5 py-3">
                <input
                  value={extInput}
                  onChange={(e) => setExtInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addExtensions()}
                  placeholder="Add extensions, e.g. jxl, heif"
                  aria-label="Add extensions"
                  className="h-9 flex-1 rounded-lg border border-[#ededed]/[0.08] bg-[#141415] px-3 text-[13px] text-[#ededed] placeholder:text-[#85858b]"
                />
                <button
                  onClick={addExtensions}
                  className="h-9 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-4 text-[13px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
                >
                  Add
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5">
                {active.extensions.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[#85858b]">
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
                        className="inline-flex h-7 cursor-grab items-center gap-1 rounded-md border border-[#ededed]/[0.08] bg-[#232325] pr-1 pl-2 font-mono text-[12px] text-[#ededed] transition-colors duration-150 hover:border-[#ededed]/20 active:cursor-grabbing"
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
                          className="rounded p-0.5 text-[#85858b] hover:text-[#ededed]"
                        >
                          <X className="h-3 w-3" strokeWidth={1.5} />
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
      <div className="flex items-center justify-between gap-4 pt-1">
        <span
          className={`text-[13px] ${
            status.kind === "error"
              ? "text-[#e5484d]"
              : status.kind === "ok"
                ? "text-[#4cc38a]"
                : "text-[#85858b]"
          }`}
        >
          {status.text}
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDiscard}
            disabled={!dirty}
            className="h-9 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-4 text-[13px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f] disabled:opacity-35"
          >
            Discard
          </button>
          <button
            onClick={handleSave}
            className="h-9 rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#141415] transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98]"
          >
            Save changes
          </button>
        </div>
      </div>

      {ctxMenu && (
        <div
          role="menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-xl border border-[#ededed]/[0.1] bg-[#232325] p-1"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="px-2.5 py-1 text-[11px] text-[#85858b]">Move .{ctxMenu.ext} to</p>
          {groups.map((g, idx) =>
            idx === selectedIdx ? null : (
              <button
                key={idx}
                role="menuitem"
                onClick={() => {
                  moveExtension(ctxMenu.ext, idx);
                  setCtxMenu(null);
                }}
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] text-[#ededed] hover:bg-[#ededed]/[0.08]"
              >
                <span className={`h-2 w-2 rounded-full ${groupBadgeStyle(g.name).dot}`} />
                {g.name}
              </button>
            )
          )}
          <div className="my-1 h-px bg-[#ededed]/[0.08]" />
          <button
            role="menuitem"
            onClick={() => {
              removeExtension(selectedIdx, ctxMenu.ext);
              setCtxMenu(null);
            }}
            className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-[13px] text-[#e5484d] hover:bg-[#e5484d]/10"
          >
            Remove .{ctxMenu.ext}
          </button>
        </div>
      )}
    </div>
  );
}
