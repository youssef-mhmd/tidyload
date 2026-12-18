import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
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
      className="flex h-10 shrink-0 items-center justify-between border-b border-[#ededed]/[0.08] bg-[#0f0f10] pl-4 select-none"
    >
      <div data-tauri-drag-region className="flex h-full items-center gap-2">
        <TidyLoadMark className="h-5 w-5 shrink-0" />
        <span data-tauri-drag-region className="text-[13px] font-medium text-[#ededed]">
          TidyLoad
        </span>
      </div>

      <div data-tauri-drag-region className="h-full flex-1" />

      <div className="flex h-full items-center">
        <button
          onClick={() => win.minimize()}
          aria-label="Minimize window"
          className="flex h-full w-11 items-center justify-center text-[#85858b] transition-colors duration-150 hover:bg-[#ededed]/[0.06] hover:text-[#ededed]"
        >
          <Minus className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button
          onClick={() => win.toggleMaximize()}
          aria-label={maximized ? "Restore window" : "Maximize window"}
          className="flex h-full w-11 items-center justify-center text-[#85858b] transition-colors duration-150 hover:bg-[#ededed]/[0.06] hover:text-[#ededed]"
        >
          {maximized ? (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            <Square className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
        </button>
        <button
          onClick={() => win.hide()}
          aria-label="Hide window to system tray"
          title="Hide to system tray"
          className="flex h-full w-11 items-center justify-center text-[#85858b] transition-colors duration-150 hover:bg-[#e5484d] hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
