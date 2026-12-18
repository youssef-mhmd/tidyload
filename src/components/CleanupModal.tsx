import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import { CleanupResult, Plan, groupBadgeStyle, plural } from "../types";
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
      onDone(parts.join(" · "));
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
      aria-label="Clean up Downloads"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onClick={() => !applying && onClose()}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-2xl border border-[#ededed]/[0.08] bg-[#19191b]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
          <div>
            <h2 className="text-lg font-medium text-[#ededed]">
              {!plan
                ? "Scanning Downloads"
                : count === 0
                  ? "Nothing to clean up"
                  : `Move ${plural(count, "file")}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#85858b]">
              {!plan
                ? "Checking finished files"
                : count === 0
                  ? "All loose files are already sorted or in use"
                  : "You can undo the entire batch in one click"}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={applying}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[#85858b] transition-colors duration-150 hover:bg-[#232325] hover:text-[#ededed]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {countsEntries.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-6 pb-3 text-[12px] text-[#a1a1a6]">
            {countsEntries.map(([group, n]) => (
              <span key={group} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${groupBadgeStyle(group).dot}`} />
                {group}
                <span className="font-mono tabular-nums text-[#85858b]">{n}</span>
              </span>
            ))}
          </div>
        )}

        <div className="mx-6 flex-1 overflow-y-auto rounded-lg border border-[#ededed]/[0.08] bg-[#141415]">
          {!plan ? (
            <div className="py-12 text-center text-[13px] text-[#85858b]">Scanning</div>
          ) : count === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#85858b]">Downloads is tidy</div>
          ) : (
            <div className="divide-y divide-[#ededed]/[0.06]">
              {plan.items.slice(0, 300).map((item) => (
                <div key={item.path} className="flex h-9 items-center justify-between gap-4 px-3 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <GroupIcon group={item.group} className="h-4 w-4 shrink-0 text-[#85858b]" />
                    <span className="truncate text-[#ededed]">{item.file_name}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-[#85858b]">{item.group}</span>
                </div>
              ))}
              {count > 300 && (
                <div className="py-2 text-center text-[12px] text-[#85858b]">
                  {count - 300} more files
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4">
          <button
            onClick={onClose}
            disabled={applying}
            className="h-9 rounded-lg border border-[#ededed]/[0.08] bg-[#232325] px-4 text-[13px] font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#2c2c2f]"
          >
            Cancel
          </button>
          {count === 0 ? (
            <button
              onClick={onClose}
              className="h-9 rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#141415] transition-colors duration-150 hover:bg-white"
            >
              Done
            </button>
          ) : (
            <button
              onClick={handleOrganize}
              disabled={!plan || applying}
              className="h-9 rounded-lg bg-[#ededed] px-4 text-[13px] font-medium text-[#141415] transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-40"
            >
              {applying ? "Moving…" : `Move ${plural(count, "file")}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
