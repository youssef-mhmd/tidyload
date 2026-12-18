import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Plus, X } from "lucide-react";
import { Config, UpdateInfo } from "../types";

interface Props {
  config: Config;
  initialUpdate?: UpdateInfo | null;
  onSaved: (cfg: Config) => void;
}

function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
        checked ? "bg-[#ff5a36]" : "bg-[#2e2e32]"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform duration-150 ${
          checked ? "translate-x-[18px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

function initialFolders(cfg: Config): string[] {
  return cfg.watched_folders?.length > 0 ? [...cfg.watched_folders] : [cfg.watched_folder];
}

export function SettingsView({ config, initialUpdate = null, onSaved }: Props) {
  const [folders, setFolders] = useState<string[]>(() => initialFolders(config));
  const [startWithWindows, setStartWithWindows] = useState(config.start_with_windows);
  const [startMinimized, setStartMinimized] = useState(config.start_minimized);
  const [sortOnStartup, setSortOnStartup] = useState(config.sort_existing_on_startup);
  const [autoCleanNewFolders, setAutoCleanNewFolders] = useState(config.auto_clean_new_folders);
  const [otherEnabled, setOtherEnabled] = useState(config.other_enabled);
  const [otherFolder, setOtherFolder] = useState(config.other_folder);
  const [toastsEnabled, setToastsEnabled] = useState(config.toasts_enabled);
  const [debounceMs, setDebounceMs] = useState(String(config.debounce_ms));
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ text: string; kind: "muted" | "ok" | "error" }>({
    text: "Saved",
    kind: "muted",
  });
  const [appVersion, setAppVersion] = useState("0.1.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(initialUpdate);
  const [updateState, setUpdateState] = useState<"idle" | "checking" | "installing">("idle");
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  useEffect(() => {
    invoke<string>("get_app_version").then(setAppVersion).catch(() => {});
  }, []);

  useEffect(() => {
    if (initialUpdate) setUpdateInfo(initialUpdate);
  }, [initialUpdate]);

  const handleCheckUpdate = async () => {
    setUpdateState("checking");
    setUpdateMsg(null);
    try {
      const info = await invoke<UpdateInfo>("check_for_update");
      setUpdateInfo(info);
      setUpdateMsg(
        info.has_update
          ? `Version v${info.latest_version} is available`
          : `Up to date (v${info.current_version})`
      );
    } catch (err) {
      setUpdateMsg(String(err));
    } finally {
      setUpdateState("idle");
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.download_url || !updateInfo.asset_name) {
      if (updateInfo?.release_url) invoke("open_url", { url: updateInfo.release_url });
      return;
    }
    setUpdateState("installing");
    setUpdateMsg("Downloading update…");
    try {
      await invoke("install_update", {
        downloadUrl: updateInfo.download_url,
        assetName: updateInfo.asset_name,
      });
    } catch (err) {
      setUpdateMsg(String(err));
      setUpdateState("idle");
    }
  };

  useEffect(() => {
    if (!dirty) {
      setFolders(initialFolders(config));
      setStartWithWindows(config.start_with_windows);
      setStartMinimized(config.start_minimized);
      setSortOnStartup(config.sort_existing_on_startup);
      setAutoCleanNewFolders(config.auto_clean_new_folders);
      setOtherEnabled(config.other_enabled);
      setOtherFolder(config.other_folder);
      setToastsEnabled(config.toasts_enabled);
      setDebounceMs(String(config.debounce_ms));
    }
  }, [config, dirty]);

  const markDirty = () => {
    setDirty(true);
    setStatus({ text: "Unsaved changes", kind: "muted" });
  };

  const handleAddFolder = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: folders[0] || undefined,
      title: "Add folder to watch",
    });
    if (typeof selected === "string" && selected) {
      const normalized = selected.trim();
      if (folders.some((f) => f.toLowerCase() === normalized.toLowerCase())) {
        setStatus({ text: "Folder is already being watched", kind: "muted" });
        return;
      }
      setFolders((prev) => [...prev, normalized]);
      markDirty();
    }
  };

  const handleRemoveFolder = (idx: number) => {
    if (folders.length <= 1) return;
    setFolders((prev) => prev.filter((_, i) => i !== idx));
    markDirty();
  };

  const handleSave = async () => {
    const parsedDebounce = Number.parseInt(debounceMs.trim(), 10);
    if (Number.isNaN(parsedDebounce) || parsedDebounce < 0 || parsedDebounce > 60000) {
      setStatus({ text: "Wait time must be between 0 and 60000 ms", kind: "error" });
      return;
    }
    const cleanedFolders = folders.map((f) => f.trim()).filter(Boolean);
    if (cleanedFolders.length === 0) {
      setStatus({ text: "Add at least one folder to watch", kind: "error" });
      return;
    }

    try {
      const updated = await invoke<Config>("save_config", {
        config: {
          ...config,
          watched_folder: cleanedFolders[0],
          watched_folders: cleanedFolders,
          start_with_windows: startWithWindows,
          start_minimized: startMinimized,
          sort_existing_on_startup: sortOnStartup,
          auto_clean_new_folders: autoCleanNewFolders,
          other_enabled: otherEnabled,
          other_folder: otherFolder.trim() || "Other",
          toasts_enabled: toastsEnabled,
          debounce_ms: parsedDebounce,
        },
      });
      setFolders(initialFolders(updated));
      setDirty(false);
      setStatus({ text: "Saved", kind: "ok" });
      onSaved(updated);
    } catch (err) {
      setStatus({ text: String(err), kind: "error" });
    }
  };

  const handleDiscard = () => {
    setFolders(initialFolders(config));
    setStartWithWindows(config.start_with_windows);
    setStartMinimized(config.start_minimized);
    setSortOnStartup(config.sort_existing_on_startup);
    setAutoCleanNewFolders(config.auto_clean_new_folders);
    setOtherEnabled(config.other_enabled);
    setOtherFolder(config.other_folder);
    setToastsEnabled(config.toasts_enabled);
    setDebounceMs(String(config.debounce_ms));
    setDirty(false);
    setStatus({ text: "Discarded", kind: "muted" });
  };

  return (
    <div className="flex h-full flex-col px-8 py-6">
      <div className="pb-6">
        <h1 className="text-2xl font-medium tracking-[-0.01em] text-[#ededed]">Settings</h1>
        <p className="mt-1 text-[13px] text-[#85858b]">
          Changes apply to the next finished download
        </p>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto pr-1 pb-4">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-medium text-[#a1a1a6]">Watched folders</h2>
            <button
              onClick={handleAddFolder}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#ededed]/[0.08] bg-[#232325] px-2.5 text-[12px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
            >
              <Plus className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              Add folder
            </button>
          </div>
          <div className="divide-y divide-[#ededed]/[0.06] rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
            {folders.map((folder, idx) => (
              <div key={`${idx}-${folder}`} className="flex h-11 items-center gap-3 px-4">
                <FolderOpen className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                <span title={folder} className="min-w-0 flex-1 truncate text-[13px] text-[#ededed]">
                  {folder}
                </span>
                <button
                  onClick={() => invoke("open_folder", { path: folder })}
                  className="rounded-md px-2 py-1 text-[12px] text-[#a1a1a6] transition-colors duration-150 hover:bg-[#ededed]/[0.08] hover:text-[#ededed]"
                >
                  Open
                </button>
                <button
                  disabled={folders.length <= 1}
                  onClick={() => handleRemoveFolder(idx)}
                  aria-label={`Remove ${folder}`}
                  title={folders.length <= 1 ? "At least one folder is required" : "Remove folder"}
                  className="rounded-md p-1 text-[#85858b] transition-colors duration-150 hover:bg-[#ededed]/[0.08] hover:text-[#e5484d] disabled:opacity-25"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-[13px] font-medium text-[#a1a1a6]">General</h2>
          <div className="divide-y divide-[#ededed]/[0.06] rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Start with Windows</p>
                <p className="text-[12px] text-[#85858b]">Launch automatically at sign-in</p>
              </div>
              <Toggle
                checked={startWithWindows}
                label="Start with Windows"
                onChange={(v) => {
                  setStartWithWindows(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Start minimized to tray</p>
                <p className="text-[12px] text-[#85858b]">
                  Keep the window hidden in the system tray on startup
                </p>
              </div>
              <Toggle
                checked={startMinimized}
                label="Start minimized to tray"
                onChange={(v) => {
                  setStartMinimized(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Sort existing files on startup</p>
                <p className="text-[12px] text-[#85858b]">
                  Organize loose files when TidyLoad opens
                </p>
              </div>
              <Toggle
                checked={sortOnStartup}
                label="Sort existing files on startup"
                onChange={(v) => {
                  setSortOnStartup(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Auto-clean added folders</p>
                <p className="text-[12px] text-[#85858b]">
                  Organize existing files automatically when you add a new folder to watch
                </p>
              </div>
              <Toggle
                checked={autoCleanNewFolders}
                label="Auto-clean added folders"
                onChange={(v) => {
                  setAutoCleanNewFolders(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Other folder</p>
                <p className="text-[12px] text-[#85858b]">Move unmatched file types here</p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  value={otherFolder}
                  disabled={!otherEnabled}
                  aria-label="Other folder name"
                  onChange={(e) => {
                    setOtherFolder(e.target.value);
                    markDirty();
                  }}
                  className="h-8 w-28 rounded-lg border border-[#ededed]/[0.08] bg-[#141415] px-2.5 text-[13px] text-[#ededed] disabled:opacity-35"
                />
                <Toggle
                  checked={otherEnabled}
                  label="Enable Other folder"
                  onChange={(v) => {
                    setOtherEnabled(v);
                    markDirty();
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Notifications</p>
                <p className="text-[12px] text-[#85858b]">Show a toast when files are sorted</p>
              </div>
              <Toggle
                checked={toastsEnabled}
                label="Notifications"
                onChange={(v) => {
                  setToastsEnabled(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 px-4 py-3.5">
              <div>
                <p className="text-[14px] text-[#ededed]">Stability wait</p>
                <p className="text-[12px] text-[#85858b]">
                  Time unchanged before moving (default 250 ms)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={debounceMs}
                  aria-label="Stability wait in milliseconds"
                  onChange={(e) => {
                    setDebounceMs(e.target.value);
                    markDirty();
                  }}
                  className="h-8 w-20 rounded-lg border border-[#ededed]/[0.08] bg-[#141415] px-2.5 text-right font-mono text-[13px] tabular-nums text-[#ededed]"
                />
                <span className="font-mono text-[12px] text-[#85858b]">ms</span>
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-[13px] font-medium text-[#a1a1a6]">Updates</h2>
          <div className="flex items-center justify-between gap-6 rounded-xl border border-[#ededed]/[0.08] bg-[#19191b] px-4 py-3.5">
            <div>
              <p className="text-[14px] text-[#ededed]">
                TidyLoad{" "}
                <span className="font-mono text-[12px] text-[#85858b]">v{appVersion}</span>
              </p>
              <p className="text-[12px] text-[#85858b]">
                {updateMsg ?? "Checks GitHub Releases for newer versions"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {updateInfo?.has_update ? (
                <>
                  <button
                    type="button"
                    onClick={() => invoke("open_url", { url: updateInfo.release_url })}
                    className="h-8 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-3 text-[12px] text-[#a1a1a6] transition-colors duration-150 hover:text-[#ededed]"
                  >
                    Notes
                  </button>
                  <button
                    type="button"
                    disabled={updateState !== "idle"}
                    onClick={handleInstallUpdate}
                    className="h-8 rounded-lg bg-[#ededed] px-3 text-[12px] font-medium text-[#141415] transition-colors duration-150 hover:bg-white disabled:opacity-45"
                  >
                    {updateState === "installing"
                      ? "Installing…"
                      : `Install v${updateInfo.latest_version}`}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={updateState !== "idle"}
                  onClick={handleCheckUpdate}
                  className="h-8 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-3 text-[12px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f] disabled:opacity-45"
                >
                  {updateState === "checking" ? "Checking…" : "Check now"}
                </button>
              )}
            </div>
          </div>
        </section>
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
            Save settings
          </button>
        </div>
      </div>
    </div>
  );
}
