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

export interface BadgeStyle {
  pill: string;
  dot: string;
  bar: string;
}

const PALETTE: BadgeStyle[] = [
  {
    pill: "bg-sky-500/12 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300 ring-sky-600/20",
    dot: "bg-sky-600 dark:bg-sky-400",
    bar: "bg-sky-500 dark:bg-sky-400",
  },
  {
    pill: "bg-rose-500/12 text-rose-800 dark:bg-rose-400/15 dark:text-rose-300 ring-rose-600/20",
    dot: "bg-rose-500 dark:bg-rose-400",
    bar: "bg-rose-500 dark:bg-rose-400",
  },
  {
    pill: "bg-violet-500/12 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300 ring-violet-600/20",
    dot: "bg-violet-500 dark:bg-violet-400",
    bar: "bg-violet-500 dark:bg-violet-400",
  },
  {
    pill: "bg-teal-500/12 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300 ring-teal-600/20",
    dot: "bg-teal-600 dark:bg-teal-400",
    bar: "bg-teal-500 dark:bg-teal-400",
  },
  {
    pill: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 ring-amber-600/25",
    dot: "bg-amber-500 dark:bg-amber-400",
    bar: "bg-amber-500 dark:bg-amber-400",
  },
  {
    pill: "bg-orange-500/12 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300 ring-orange-600/20",
    dot: "bg-orange-500 dark:bg-orange-400",
    bar: "bg-orange-500 dark:bg-orange-400",
  },
  {
    pill: "bg-emerald-500/12 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300 ring-emerald-600/20",
    dot: "bg-emerald-600 dark:bg-emerald-400",
    bar: "bg-emerald-500 dark:bg-emerald-400",
  },
  {
    pill: "bg-indigo-500/12 text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-300 ring-indigo-600/20",
    dot: "bg-indigo-500 dark:bg-indigo-400",
    bar: "bg-indigo-500 dark:bg-indigo-400",
  },
];

const KNOWN: Record<string, number> = {
  documents: 0,
  images: 1,
  videos: 2,
  audio: 3,
  archives: 4,
  installers: 5,
  code: 6,
  torrents: 7,
};

const OTHER_STYLE: BadgeStyle = {
  pill: "bg-stone-500/12 text-stone-700 dark:bg-stone-400/15 dark:text-stone-300 ring-stone-500/20",
  dot: "bg-stone-400",
  bar: "bg-stone-400",
};

export function groupBadgeStyle(name: string): BadgeStyle {
  const key = name.trim().toLowerCase();
  if (!key || key === "other") return OTHER_STYLE;
  if (key in KNOWN) return PALETTE[KNOWN[key]];
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash += key.charCodeAt(i);
  return PALETTE[hash % PALETTE.length];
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

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
