export interface Group {
  name: string;
  folder: string;
  extensions: string[];
  icon?: string | null;
}

export interface Config {
  watched_folder: string;
  watched_folders: string[];
  groups: Group[];
  temp_extensions: string[];
  debounce_ms: number;
  toasts_enabled: boolean;
  start_with_windows: boolean;
  start_minimized: boolean;
  sort_existing_on_startup: boolean;
  auto_clean_new_folders: boolean;
  onboarding_completed: boolean;
  other_enabled: boolean;
  other_folder: string;
}

export interface MoveEntry {
  id: string;
  batch_id: string;
  src: string;
  dst: string;
  group: string;
  time: number;
  undone: boolean;
}

export interface AppSnapshot {
  config: Config;
  paused: boolean;
  entries: MoveEntry[];
  undoable_count: number;
}

export interface PlanItem {
  path: string;
  file_name: string;
  group: string;
  folder: string;
}

export interface Plan {
  items: PlanItem[];
  counts: Record<string, number>;
}

export interface CleanupResult {
  moved: number;
  skipped: number;
  failed: number;
}

export interface UndoResult {
  restored: number;
  skipped: number;
  failed: number;
}

export interface UpdateInfo {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  release_url: string;
  download_url: string | null;
  asset_name: string | null;
  notes: string;
}

export function fileNameFromPath(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export function parentNameFromPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : p;
}

export function formatTime(unixSecs: number): string {
  const d = new Date(unixSecs * 1000);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) {
    return `${hh}:${mm}`;
  }
  if (d.getFullYear() === now.getFullYear()) {
    const mon = d.toLocaleString("en-US", { month: "short" });
    return `${mon} ${d.getDate()}, ${hh}:${mm}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hh}:${mm}`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

export function plural(n: number, word: string): string {
  return `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
}
