import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  CaretUp,
  ClockCounterClockwise,
  FolderOpen,
  GearSix,
  Pause,
  Play,
  Stack,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { AppSnapshot, Config, UpdateInfo, parentNameFromPath } from "./types";
import { Titlebar } from "./components/Titlebar";
import { ActivityView } from "./components/ActivityView";
import { GroupsView } from "./components/GroupsView";
import { SettingsView } from "./components/SettingsView";
import { CleanupModal } from "./components/CleanupModal";
import { OnboardingView } from "./components/OnboardingView";

type Page = "activity" | "groups" | "settings";

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [page, setPage] = useState<Page>("activity");
  const [showCleanup, setShowCleanup] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [showFoldersMenu, setShowFoldersMenu] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);

  const refresh = useCallback(async () => {
    const snap = await invoke<AppSnapshot>("get_snapshot");
    setSnapshot(snap);
  }, []);

  useEffect(() => {
    refresh();
    const unlistenAct = listen("activity-updated", () => refresh());
    const unlistenState = listen("state-changed", () => refresh());
    const unlistenUpdate = listen<UpdateInfo>("update-available", (e) => {
      setAvailableUpdate(e.payload);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "1") setPage("activity");
        else if (e.key === "2") setPage("groups");
        else if (e.key === "3") setPage("settings");
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      unlistenAct.then((u) => u());
      unlistenState.then((u) => u());
      unlistenUpdate.then((u) => u());
      window.removeEventListener("keydown", onKey);
    };
  }, [refresh]);

  const handleTogglePause = async () => {
    if (!snapshot) return;
    await invoke<boolean>("set_paused", { paused: !snapshot.paused });
    refresh();
  };

  const handleConfigSaved = (cfg: Config) => {
    setSnapshot((prev) => (prev ? { ...prev, config: cfg } : prev));
  };

  if (!snapshot) {
    return (
      <div className="flex h-full items-center justify-center bg-neutral-900 text-[14px] text-neutral-500">
        Loading
      </div>
    );
  }

  const navItems: { id: Page; label: string; keycap: string; Icon: PhosphorIcon }[] = [
    { id: "activity", label: "Activity", keycap: "1", Icon: ClockCounterClockwise },
    { id: "groups", label: "Groups", keycap: "2", Icon: Stack },
    { id: "settings", label: "Settings", keycap: "3", Icon: GearSix },
  ];

  const folders =
    snapshot.config.watched_folders?.length > 0
      ? snapshot.config.watched_folders
      : [snapshot.config.watched_folder];
  const folderLabel =
    folders.length === 1
      ? parentNameFromPath(`${folders[0]}\\x`) || "Downloads"
      : `${folders.length} folders`;

  return (
    <div className="flex h-full flex-col overflow-hidden border border-neutral-800 bg-neutral-900 text-neutral-100">
      <Titlebar />

      {!snapshot.config.onboarding_completed ? (
        <OnboardingView
          config={snapshot.config}
          onComplete={(cfg, msg) => {
            setSnapshot((prev) => (prev ? { ...prev, config: cfg } : prev));
            if (msg) setBanner(msg);
            refresh();
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Sidebar */}
          <aside className="flex w-[224px] shrink-0 flex-col border-r border-neutral-800 bg-neutral-950 p-3">
            <nav aria-label="Primary" className="space-y-1">
              {navItems.map(({ id, label, keycap, Icon }) => {
                const active = page === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPage(id)}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-10 w-full items-center justify-between rounded-[8px] px-3 text-[14px] transition-colors duration-150 ${
                      active
                        ? "bg-neutral-800 font-medium text-neutral-100"
                        : "font-normal text-neutral-400 hover:bg-neutral-850 hover:text-neutral-100"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        size={14}
                        weight="regular"
                        className={active ? "text-accent" : "text-neutral-500"}
                      />
                      {label}
                    </span>
                    <kbd className="text-[14px] tabular-nums text-neutral-500">{keycap}</kbd>
                  </button>
                );
              })}
            </nav>

            <div className="flex-1" />

            {/* Status & Folder Controls */}
            <div className="space-y-1 pt-4">
              {availableUpdate?.has_update && (
                <button
                  type="button"
                  onClick={() => setPage("settings")}
                  className="mb-2 flex h-10 w-full items-center justify-between rounded-[8px] border border-neutral-700 bg-neutral-850 px-3 text-[14px] text-neutral-100 transition-colors duration-150 hover:bg-neutral-800"
                >
                  <span>Update</span>
                  <span className="tabular-nums text-accent">
                    v{availableUpdate.latest_version}
                  </span>
                </button>
              )}

              <div className="flex h-8 items-center gap-2 px-3 text-[14px] text-neutral-400">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    snapshot.paused ? "bg-status-paused" : "bg-status-active"
                  }`}
                />
                <span>{snapshot.paused ? "Paused" : "Watching"}</span>
              </div>

              <button
                type="button"
                onClick={handleTogglePause}
                className="flex h-10 w-full items-center gap-2 rounded-[8px] px-3 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-850 hover:text-neutral-100"
              >
                {snapshot.paused ? (
                  <Play size={14} weight="regular" className="shrink-0 text-neutral-500" />
                ) : (
                  <Pause size={14} weight="regular" className="shrink-0 text-neutral-500" />
                )}
                <span>{snapshot.paused ? "Resume sorting" : "Pause sorting"}</span>
              </button>

              <div className="relative">
                {showFoldersMenu && folders.length > 1 && (
                  <div
                    role="menu"
                    className="animate-surface-enter absolute right-0 bottom-12 left-0 z-40 rounded-[12px] border border-neutral-700 bg-neutral-850 p-1"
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
                        <FolderOpen
                          size={14}
                          weight="regular"
                          className="shrink-0 text-neutral-500"
                        />
                        <span className="truncate">
                          {parentNameFromPath(`${folder}\\x`) || folder}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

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
                  className="flex h-10 w-full items-center justify-between gap-2 rounded-[8px] px-3 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-850 hover:text-neutral-100"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderOpen
                      size={14}
                      weight="regular"
                      className="shrink-0 text-neutral-500"
                    />
                    <span className="truncate">{folderLabel}</span>
                  </span>
                  {folders.length > 1 && (
                    <CaretUp
                      size={14}
                      weight="regular"
                      className={`shrink-0 text-neutral-500 transition-transform duration-150 ${
                        showFoldersMenu ? "rotate-180" : ""
                      }`}
                    />
                  )}
                </button>
              </div>
            </div>
          </aside>

          {/* Main Content */}
          <main className="min-w-0 flex-1 overflow-hidden bg-neutral-900">
            {page === "activity" && (
              <ActivityView
                snapshot={snapshot}
                banner={banner}
                onSetBanner={setBanner}
                onOpenCleanup={() => setShowCleanup(true)}
                onRefresh={refresh}
              />
            )}
            {page === "groups" && (
              <GroupsView config={snapshot.config} onSaved={handleConfigSaved} />
            )}
            {page === "settings" && (
              <SettingsView
                config={snapshot.config}
                initialUpdate={availableUpdate}
                onSaved={handleConfigSaved}
              />
            )}
          </main>
        </div>
      )}

      {showCleanup && (
        <CleanupModal
          onClose={() => setShowCleanup(false)}
          onDone={(msg) => {
            setBanner(msg);
            refresh();
          }}
        />
      )}
    </div>
  );
}

export default App;
