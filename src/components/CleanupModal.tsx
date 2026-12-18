import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "@phosphor-icons/react";
import { CleanupResult, Plan, formatNumber, plural } from "../types";
import { GroupIcon } from "./GroupIcon";

interface Props {
  onClose: () => void;
  onDone: (message: string) => void;
}

export function CleanupModal({ onClose, onDone }: Props) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    invoke<Plan>("cleanup_plan").then(setPlan);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !applying) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [applying, onClose]);

  const handleOrganize = async () => {
    if (!plan || applying) return;
    setApplying(true);
    try {
      const res = await invoke<CleanupResult>("cleanup_apply", { plan });
      const parts = [`Moved ${plural(res.moved, "file")}`];
      if (res.skipped) parts.push(`${res.skipped} skipped`);
      if (res.failed) parts.push(`${res.failed} failed`);
      onDone(parts.join(", "));
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const count = plan?.items.length ?? 0;
  const countsEntries = plan ? Object.entries(plan.counts) : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Clean up watched folders"
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onClick={() => !applying && onClose()}
    >
      {/* Outer radius 24px = inner radius 8px + padding 16px */}
      <div
        className="animate-surface-enter flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-[24px] border border-neutral-700 bg-neutral-850 p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4">
          <h2 className="text-[20px] font-medium tracking-[-0.01em] text-neutral-100">
            {!plan
              ? "Scanning"
              : count === 0
                ? "Nothing to clean up"
                : `Move ${plural(count, "file")}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-100 disabled:opacity-40"
          >
            <X size={16} weight="regular" />
          </button>
        </div>

        {countsEntries.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-2 pb-4 text-[14px] text-neutral-400">
            {countsEntries.map(([group, n]) => (
              <span key={group} className="inline-flex items-center gap-2">
                <GroupIcon group={group} size={14} className="shrink-0 text-neutral-500" />
                <span>{group}</span>
                <span className="tabular-nums text-neutral-500">{formatNumber(n)}</span>
              </span>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto rounded-[8px] border border-neutral-800 bg-neutral-900">
          {!plan ? (
            <div className="py-12 text-center text-[14px] text-neutral-500">Scanning</div>
          ) : count === 0 ? (
            <div className="py-12 text-center text-[14px] text-neutral-500">
              All files are sorted
            </div>
          ) : (
            <div className="divide-y divide-neutral-800">
              {plan.items.slice(0, 300).map((item) => (
                <div
                  key={item.path}
                  className="flex h-10 items-center justify-between gap-4 px-3 text-[14px]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GroupIcon
                      group={item.group}
                      size={14}
                      className="shrink-0 text-neutral-500"
                    />
                    <span title={item.file_name} className="truncate text-neutral-100">
                      {item.file_name}
                    </span>
                  </span>
                  <span className="shrink-0 text-[14px] text-neutral-500">{item.group}</span>
                </div>
              ))}
              {count > 300 && (
                <div className="py-3 text-center text-[14px] text-neutral-500">
                  {formatNumber(count - 300)} more files
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            className="h-10 rounded-[8px] border border-neutral-700 bg-neutral-800 px-4 text-[14px] font-medium text-neutral-100 transition-colors duration-150 hover:bg-neutral-700 disabled:opacity-40"
          >
            Cancel
          </button>
          {count === 0 ? (
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-colors duration-150 hover:bg-accent-hover"
            >
              Done
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOrganize}
              disabled={!plan || applying}
              className="h-10 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-neutral-50 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
            >
              {applying ? "Moving…" : `Move ${plural(count, "file")}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
