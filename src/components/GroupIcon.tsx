import {
  BookOpen,
  Box,
  Briefcase,
  Camera,
  Cpu,
  Database,
  Download,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  Gamepad2,
  Globe,
  Image,
  Music,
  Package,
  Palette,
  Presentation,
  Shield,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface IconOption {
  id: string;
  label: string;
  Icon: LucideIcon;
}

export const GROUP_ICON_OPTIONS: IconOption[] = [
  { id: "file-text", label: "Documents", Icon: FileText },
  { id: "image", label: "Images", Icon: Image },
  { id: "film", label: "Videos", Icon: Film },
  { id: "music", label: "Audio", Icon: Music },
  { id: "file-archive", label: "Archives", Icon: FileArchive },
  { id: "package", label: "Installers", Icon: Package },
  { id: "file-code", label: "Code", Icon: FileCode },
  { id: "download", label: "Torrents", Icon: Download },
  { id: "book-open", label: "Books", Icon: BookOpen },
  { id: "camera", label: "Photos", Icon: Camera },
  { id: "palette", label: "Design", Icon: Palette },
  { id: "box", label: "3D & Models", Icon: Box },
  { id: "gamepad-2", label: "Games", Icon: Gamepad2 },
  { id: "database", label: "Data", Icon: Database },
  { id: "terminal", label: "Scripts", Icon: Terminal },
  { id: "file-spreadsheet", label: "Spreadsheets", Icon: FileSpreadsheet },
  { id: "presentation", label: "Slides", Icon: Presentation },
  { id: "briefcase", label: "Work", Icon: Briefcase },
  { id: "shield", label: "Security", Icon: Shield },
  { id: "globe", label: "Web", Icon: Globe },
  { id: "cpu", label: "Hardware", Icon: Cpu },
  { id: "wrench", label: "Tools", Icon: Wrench },
  { id: "folder", label: "Folder", Icon: Folder },
  { id: "file", label: "General", Icon: File },
];

const BY_ID: Record<string, LucideIcon> = Object.fromEntries(
  GROUP_ICON_OPTIONS.map((o) => [o.id, o.Icon])
);

const DEFAULT_BY_GROUP: Record<string, string> = {
  images: "image",
  documents: "file-text",
  videos: "film",
  audio: "music",
  archives: "file-archive",
  installers: "package",
  code: "file-code",
  torrents: "download",
};

export function resolveIconId(groupName: string, explicitIcon?: string | null): string {
  if (explicitIcon && explicitIcon in BY_ID) return explicitIcon;
  const key = groupName.trim().toLowerCase();
  return DEFAULT_BY_GROUP[key] ?? "file";
}

interface Props {
  group: string;
  icon?: string | null;
  className?: string;
}

/**
 * Quiet, uniform Lucide topic icon (16px, stroke 1.5, inherits text role color).
 */
export function GroupIcon({ group, icon, className = "h-4 w-4 shrink-0" }: Props) {
  const id = resolveIconId(group, icon);
  const Icon = BY_ID[id] ?? File;
  return <Icon className={className} strokeWidth={1.5} aria-hidden="true" />;
}
