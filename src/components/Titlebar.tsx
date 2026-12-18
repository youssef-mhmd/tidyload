import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CornersIn, Minus, Square, X } from "@phosphor-icons/react";
import { TidyLoadMark } from "./TidyLoadMark";

export function Titlebar() {
  const [maximized, setMaximized] = useState(false);
  const win = getCurrentWindow();

  useEffect(() => {
    win.isMaximized().then(setMaximized).catch(() => {});
    const unlisten = win.onResized(() => {
      win.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => {
      unlisten.then((u) => u()).catch(() => {});
    };
  }, [win]);

  const handleDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    win.toggleMaximize();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
      className="flex h-10 shrink-0 items-center justify-between border-b border-neutral-800 bg-neutral-950 pl-4 select-none"
    >
      <div data-tauri-drag-region className="flex h-full items-center gap-2">
        <TidyLoadMark className="h-5 w-5 shrink-0" />
        <span data-tauri-drag-region className="text-[14px] font-medium text-neutral-100">
          TidyLoad
        </span>
      </div>

      <div data-tauri-drag-region className="h-full flex-1" />

      <div className="flex h-full items-center">
        <button
          type="button"
          onClick={() => win.minimize()}
          aria-label="Minimize window"
          className="flex h-10 w-12 items-center justify-center text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-100"
        >
          <Minus size={16} weight="regular" />
        </button>
        <button
          type="button"
          onClick={() => win.toggleMaximize()}
          aria-label={maximized ? "Restore window" : "Maximize window"}
          className="flex h-10 w-12 items-center justify-center text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-100"
        >
          {maximized ? (
            <CornersIn size={16} weight="regular" />
          ) : (
            <Square size={16} weight="regular" />
          )}
        </button>
        <button
          type="button"
          onClick={() => win.hide()}
          aria-label="Hide window to system tray"
          title="Hide to system tray"
          className="flex h-10 w-12 items-center justify-center text-neutral-400 transition-colors duration-150 hover:bg-status-danger hover:text-neutral-50"
        >
          <X size={16} weight="regular" />
        </button>
      </div>
    </header>
  );
}
