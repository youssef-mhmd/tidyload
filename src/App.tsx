import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Activity, ChevronUp, FolderOpen, Layers, Pause, Play, Settings } from "lucide-react";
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
      <div className="flex h-full items-center justify-center bg-[#141415] text-sm text-[#85858b]">
        Loading
      </div>
    );
  }

  const navItems: { id: Page; label: string; keycap: string; icon: typeof Activity }[] = [
    { id: "activity", label: "Activity", keycap: "1", icon: Activity },
    { id: "groups", label: "Groups", keycap: "2", icon: Layers },
    { id: "settings", label: "Settings", keycap: "3", icon: Settings },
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
    <div className="flex h-full flex-col overflow-hidden border border-[#ededed]/[0.08] bg-[#141415] text-[#ededed]">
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
        {/* Quiet Graphite Sidebar — 224px, strict 4px grid */}
        <aside className="flex w-[224px] shrink-0 flex-col border-r border-[#ededed]/[0.08] bg-[#0f0f10] p-4">
          <nav aria-label="Primary" className="space-y-1">
            {navItems.map(({ id, label, keycap, icon: Icon }) => {
              const active = page === id;
              return (
                <button
                  key={id}
                  onClick={() => setPage(id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-3 text-[14px] transition-colors duration-150 ${
                    active
                      ? "bg-[#232325] font-medium text-[#ededed] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                      : "font-normal text-[#a1a1a6] hover:bg-[#19191b] hover:text-[#ededed]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? "text-[#ededed]" : "text-[#85858b]"}`}
                      strokeWidth={1.5}
                    />
                    {label}
                  </span>
                  <kbd className="rounded px-1.5 py-0.5 font-mono text-[11px] text-[#85858b]">
                    {keycap}
                  </kbd>
                </button>
              );
            })}
          </nav>

          <div className="flex-1" />

          {/* Minimal Status & Folder Footer */}
          <div className="space-y-1 border-t border-[#ededed]/[0.08] pt-4">
            {availableUpdate?.has_update && (
              <button
                onClick={() => setPage("settings")}
                className="mb-1 flex h-8 w-full items-center justify-between rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-3 text-[12px] text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
              >
                <span>Update available</span>
                <span className="font-mono text-[11px] text-[#ff5a36]">
                  v{availableUpdate.latest_version}
                </span>
              </button>
            )}
            <div className="flex h-8 items-center gap-2.5 px-3 text-[13px] text-[#a1a1a6]">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  snapshot.paused ? "bg-[#d99b26]" : "bg-[#4cc38a]"
                }`}
              />
              <span>{snapshot.paused ? "Paused" : "Watching"}</span>
            </div>

            <button
              onClick={handleTogglePause}
              className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[13px] text-[#a1a1a6] transition-colors duration-150 hover:bg-[#19191b] hover:text-[#ededed]"
            >
              {snapshot.paused ? (
                <Play className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
              ) : (
                <Pause className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
              )}
              <span>{snapshot.paused ? "Resume sorting" : "Pause sorting"}</span>
            </button>

            <div className="relative">
              {showFoldersMenu && folders.length > 1 && (
                <div
                  role="menu"
                  className="absolute right-0 bottom-11 left-0 z-40 rounded-xl border border-[#ededed]/[0.1] bg-[#19191b] p-1"
                >
                  <p className="px-2.5 py-1 text-[11px] text-[#85858b]">Open folder</p>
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
                      <span className="truncate">
                        {parentNameFromPath(`${folder}\\x`) || folder}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <button
                onClick={() => {
                  if (folders.length === 1) {
                    invoke("open_folder", { path: folders[0] });
                  } else {
                    setShowFoldersMenu((v) => !v);
                  }
                }}
                title={folders.join("\n")}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-lg px-3 text-[13px] text-[#a1a1a6] transition-colors duration-150 hover:bg-[#19191b] hover:text-[#ededed]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FolderOpen className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                  <span className="truncate">{folderLabel}</span>
                </span>
                {folders.length > 1 && (
                  <ChevronUp
                    className={`h-3.5 w-3.5 shrink-0 text-[#85858b] transition-transform duration-150 ${
                      showFoldersMenu ? "rotate-180" : ""
                    }`}
                    strokeWidth={1.5}
                  />
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 overflow-hidden bg-[#141415]">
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
