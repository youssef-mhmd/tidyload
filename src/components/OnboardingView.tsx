import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Plus, X } from "lucide-react";
import { CleanupResult, Config, Plan, plural } from "../types";
import { TidyLoadMark } from "./TidyLoadMark";

interface Props {
  config: Config;
  onComplete: (cfg: Config, message: string | null) => void;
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
          msg = `Organized ${plural(res.moved, "existing file")}`;
        }
      }
      onComplete(updated, msg);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto bg-[#141415] px-8 py-8">
      <div className="w-full max-w-[560px]">
        <div className="flex items-center gap-3 pb-6">
          <TidyLoadMark className="h-10 w-10 shrink-0" />
          <div>
            <h1 className="text-2xl font-medium tracking-[-0.01em] text-[#ededed]">
              Set up TidyLoad
            </h1>
            <p className="mt-0.5 text-[13px] text-[#85858b]">
              Three quick choices before TidyLoad runs in the background
            </p>
          </div>
        </div>

        <div className="divide-y divide-[#ededed]/[0.06] rounded-xl border border-[#ededed]/[0.08] bg-[#19191b]">
          {/* 1a. Start with Windows */}
          <div className="flex items-center justify-between gap-6 p-5">
            <div>
              <p className="text-[14px] font-medium text-[#ededed]">Start with Windows</p>
              <p className="mt-0.5 text-[12px] text-[#85858b]">
                Launch automatically when you sign in to Windows
              </p>
            </div>
            <Toggle
              checked={startWithWindows}
              label="Start with Windows"
              onChange={setStartWithWindows}
            />
          </div>

          {/* 1b. Start minimized */}
          <div className="flex items-center justify-between gap-6 p-5">
            <div>
              <p className="text-[14px] font-medium text-[#ededed]">Start minimized to tray</p>
              <p className="mt-0.5 text-[12px] text-[#85858b]">
                Keep the window hidden in the system tray on startup
              </p>
            </div>
            <Toggle
              checked={startMinimized}
              label="Start minimized to tray"
              onChange={setStartMinimized}
            />
          </div>

          {/* 2. Folders to watch */}
          <div className="p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-medium text-[#ededed]">Folders to watch</p>
                <p className="mt-0.5 text-[12px] text-[#85858b]">
                  Finished files in these folders are sorted into subfolders by type
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddFolder}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-3 text-[12px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
              >
                <Plus className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                Add folder
              </button>
            </div>

            <div className="mt-3 divide-y divide-[#ededed]/[0.06] rounded-lg border border-[#ededed]/[0.08] bg-[#141415]">
              {folders.map((folder, idx) => (
                <div key={`${idx}-${folder}`} className="flex h-10 items-center gap-2.5 px-3">
                  <FolderOpen className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                  <span title={folder} className="min-w-0 flex-1 truncate text-[13px] text-[#ededed]">
                    {folder}
                  </span>
                  <button
                    type="button"
                    disabled={folders.length <= 1}
                    onClick={() => handleRemoveFolder(idx)}
                    aria-label={`Remove ${folder}`}
                    className="rounded p-1 text-[#85858b] transition-colors duration-150 hover:text-[#e5484d] disabled:opacity-25"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Auto-clean option */}
          <div className="flex items-center justify-between gap-6 p-5">
            <div>
              <p className="text-[14px] font-medium text-[#ededed]">Auto-clean existing files</p>
              <p className="mt-0.5 text-[12px] text-[#85858b]">
                Organize loose files right now and whenever you add a new folder later
              </p>
            </div>
            <Toggle
              checked={autoClean}
              label="Auto-clean existing files"
              onChange={setAutoClean}
            />
          </div>
        </div>

        {error && <p className="mt-3 text-[13px] text-[#e5484d]">{error}</p>}

        <div className="mt-6 flex items-center justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={handleFinish}
            className="h-10 rounded-lg bg-[#ededed] px-5 text-[13px] font-medium text-[#141415] transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-45"
          >
            {busy ? "Setting up…" : "Start TidyLoad"}
          </button>
        </div>
      </div>
    </div>
  );
}
