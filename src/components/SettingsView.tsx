import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Plus, X } from "@phosphor-icons/react";
import { Config, UpdateInfo } from "../types";
import { Toggle } from "./Toggle";

interface Props {
  config: Config;
  initialUpdate?: UpdateInfo | null;
  onSaved: (cfg: Config) => void;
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
  const [appVersion, setAppVersion] = useState("0.1.1");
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
          ? `v${info.latest_version} available`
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
        setStatus({ text: "Folder is already watched", kind: "muted" });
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
      setStatus({ text: "Wait time must be between 0 and 60,000 ms", kind: "error" });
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
        <h1 className="text-[20px] font-medium tracking-[-0.01em] text-neutral-100">Settings</h1>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto pr-1 pb-4">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[14px] font-medium text-neutral-400">Watched folders</h2>
            <button
              type="button"
              onClick={handleAddFolder}
              className="inline-flex h-8 items-center gap-2 rounded-[8px] border border-neutral-700 bg-neutral-800 px-3 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
            >
              <Plus size={14} weight="regular" className="text-neutral-400" />
              Add folder
            </button>
          </div>
          <div className="divide-y divide-neutral-800 rounded-[12px] border border-neutral-800 bg-neutral-850">
            {folders.map((folder, idx) => (
              <div key={`${idx}-${folder}`} className="flex h-12 items-center gap-3 px-4">
                <FolderOpen size={16} weight="regular" className="shrink-0 text-neutral-500" />
                <span title={folder} className="min-w-0 flex-1 truncate text-[14px] text-neutral-100">
                  {folder}
                </span>
                <button
                  type="button"
                  onClick={() => invoke("open_folder", { path: folder })}
                  className="h-8 rounded-[8px] px-2 text-[14px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-100"
                >
                  Open
                </button>
                <button
                  type="button"
                  disabled={folders.length <= 1}
                  onClick={() => handleRemoveFolder(idx)}
                  aria-label={`Remove ${folder}`}
                  title={folders.length <= 1 ? "At least one folder is required" : "Remove folder"}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-status-danger disabled:opacity-30"
                >
                  <X size={16} weight="regular" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-[14px] font-medium text-neutral-400">General</h2>
          <div className="divide-y divide-neutral-800 rounded-[12px] border border-neutral-800 bg-neutral-850">
            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Start with Windows</p>
              <Toggle
                checked={startWithWindows}
                label="Start with Windows"
                onChange={(v) => {
                  setStartWithWindows(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Start minimized to tray</p>
              <Toggle
                checked={startMinimized}
                label="Start minimized to tray"
                onChange={(v) => {
                  setStartMinimized(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Sort existing files on startup</p>
              <Toggle
                checked={sortOnStartup}
                label="Sort existing files on startup"
                onChange={(v) => {
                  setSortOnStartup(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Auto-clean added folders</p>
              <Toggle
                checked={autoCleanNewFolders}
                label="Auto-clean added folders"
                onChange={(v) => {
                  setAutoCleanNewFolders(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <div>
                <p className="text-[16px] text-neutral-100">Other folder</p>
                <p className="text-[14px] text-neutral-500">Unmatched file types</p>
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
                  className="h-10 w-32 rounded-[8px] border border-neutral-800 bg-neutral-900 px-3 text-[14px] text-neutral-100 disabled:opacity-40"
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

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Sort notifications</p>
              <Toggle
                checked={toastsEnabled}
                label="Sort notifications"
                onChange={(v) => {
                  setToastsEnabled(v);
                  markDirty();
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <div>
                <p className="text-[16px] text-neutral-100">Stability wait</p>
                <p className="text-[14px] text-neutral-500">Default 250 ms</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={debounceMs}
                  aria-label="Stability wait in milliseconds"
                  onChange={(e) => {
                    setDebounceMs(e.target.value);
                    markDirty();
                  }}
                  className="h-10 w-24 rounded-[8px] border border-neutral-800 bg-neutral-900 px-3 text-right text-[14px] tabular-nums text-neutral-100"
                />
                <span className="text-[14px] text-neutral-500">ms</span>
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-[14px] font-medium text-neutral-400">Updates</h2>
          <div className="flex items-center justify-between gap-6 rounded-[12px] border border-neutral-800 bg-neutral-850 p-4">
            <div>
              <p className="text-[16px] text-neutral-100">
                TidyLoad{" "}
                <span className="text-[14px] tabular-nums text-neutral-500">v{appVersion}</span>
              </p>
              {updateMsg && <p className="text-[14px] text-neutral-400">{updateMsg}</p>}
            </div>
            <div className="flex items-center gap-2">
              {updateInfo?.has_update ? (
                <>
                  <button
                    type="button"
                    onClick={() => invoke("open_url", { url: updateInfo.release_url })}
                    className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-400 transition-colors duration-150 hover:bg-neutral-700 hover:text-neutral-100"
                  >
                    Notes
                  </button>
                  <button
                    type="button"
                    disabled={updateState !== "idle"}
                    onClick={handleInstallUpdate}
                    className="h-10 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-colors duration-150 hover:bg-accent-hover disabled:opacity-40"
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
                  className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700 disabled:opacity-40"
                >
                  {updateState === "checking" ? "Checking…" : "Check now"}
                </button>
              )}
            </div>
          </div>
        </section>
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
            Save settings
          </button>
        </div>
      </div>
    </div>
  );
}
