import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Plus, X } from "@phosphor-icons/react";
import { CleanupResult, Config, Plan, plural } from "../types";
import { TidyLoadMark } from "./TidyLoadMark";
import { Toggle } from "./Toggle";

interface Props {
  config: Config;
  onComplete: (cfg: Config, message: string | null) => void;
}

export function OnboardingView({ config, onComplete }: Props) {
  const initialFolders =
    config.watched_folders?.length > 0 ? [...config.watched_folders] : [config.watched_folder];

  const [startWithWindows, setStartWithWindows] = useState(true);
  const [startMinimized, setStartMinimized] = useState(true);
  const [folders, setFolders] = useState<string[]>(initialFolders);
  const [autoClean, setAutoClean] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddFolder = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: folders[0] || undefined,
      title: "Select folder to watch",
    });
    if (typeof selected === "string" && selected) {
      const normalized = selected.trim();
      if (!folders.some((f) => f.toLowerCase() === normalized.toLowerCase())) {
        setFolders((prev) => [...prev, normalized]);
      }
    }
  };

  const handleRemoveFolder = (idx: number) => {
    if (folders.length <= 1) return;
    setFolders((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleFinish = async () => {
    if (busy) return;
    const cleaned = folders.map((f) => f.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setError("Select at least one folder to watch");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const updated = await invoke<Config>("save_config", {
        config: {
          ...config,
          watched_folder: cleaned[0],
          watched_folders: cleaned,
          start_with_windows: startWithWindows,
          start_minimized: startMinimized,
          auto_clean_new_folders: autoClean,
          onboarding_completed: true,
        },
      });

      let msg: string | null = null;
      if (autoClean) {
        const plan = await invoke<Plan>("cleanup_plan");
        if (plan.items.length > 0) {
          const res = await invoke<CleanupResult>("cleanup_apply", { plan });
          msg = `Moved ${plural(res.moved, "existing file")}`;
        }
      }
      onComplete(updated, msg);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto bg-neutral-900 p-8">
      <div className="w-full max-w-[560px]">
        <div className="flex items-center gap-3 pb-6">
          <TidyLoadMark className="h-10 w-10 shrink-0" />
          <h1 className="text-[20px] font-medium tracking-[-0.01em] text-neutral-100">
            Set up TidyLoad
          </h1>
        </div>

        <div className="space-y-6">
          <section>
            <div className="mb-2 flex items-center justify-between gap-4">
              <h2 className="text-[14px] font-medium text-neutral-400">Folders to watch</h2>
              <button
                type="button"
                onClick={handleAddFolder}
                className="inline-flex h-8 shrink-0 items-center gap-2 rounded-[8px] border border-neutral-700 bg-neutral-800 px-3 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700"
              >
                <Plus size={14} weight="regular" className="text-neutral-400" />
                Add folder
              </button>
            </div>

            <div className="divide-y divide-neutral-800 rounded-[12px] border border-neutral-800 bg-neutral-850">
              {folders.map((folder, idx) => (
                <div key={`${idx}-${folder}`} className="flex h-12 items-center gap-3 px-4">
                  <FolderOpen size={16} weight="regular" className="shrink-0 text-neutral-500" />
                  <span
                    title={folder}
                    className="min-w-0 flex-1 truncate text-[14px] text-neutral-100"
                  >
                    {folder}
                  </span>
                  <button
                    type="button"
                    disabled={folders.length <= 1}
                    onClick={() => handleRemoveFolder(idx)}
                    aria-label={`Remove ${folder}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-status-danger disabled:opacity-30"
                  >
                    <X size={16} weight="regular" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="divide-y divide-neutral-800 rounded-[12px] border border-neutral-800 bg-neutral-850">
            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Start with Windows</p>
              <Toggle
                checked={startWithWindows}
                label="Start with Windows"
                onChange={setStartWithWindows}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Start minimized to tray</p>
              <Toggle
                checked={startMinimized}
                label="Start minimized to tray"
                onChange={setStartMinimized}
              />
            </div>

            <div className="flex items-center justify-between gap-6 p-4">
              <p className="text-[16px] text-neutral-100">Clean up existing files now</p>
              <Toggle
                checked={autoClean}
                label="Clean up existing files now"
                onChange={setAutoClean}
              />
            </div>
          </section>
        </div>

        {error && <p className="mt-4 text-[14px] text-status-danger">{error}</p>}

        <div className="mt-6 flex items-center justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={handleFinish}
            className="h-10 rounded-[8px] bg-accent px-5 text-[14px] font-medium text-neutral-50 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
          >
            {busy ? "Setting up…" : "Start TidyLoad"}
          </button>
        </div>
      </div>
    </div>
  );
}
