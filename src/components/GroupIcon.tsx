import {
  BookOpen,
  Briefcase,
  Camera,
  Cpu,
  Cube,
  Database,
  DownloadSimple,
  File,
  FileArchive,
  FileCode,
  FileText,
  FileXls,
  FilmStrip,
  Folder,
  GameController,
  Globe,
  Image,
  MusicNotes,
  Package,
  Palette,
  PresentationChart,
  Shield,
  TerminalWindow,
  Wrench,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";

export interface IconOption {
  id: string;
  label: string;
  Icon: PhosphorIcon;
}

export const GROUP_ICON_OPTIONS: IconOption[] = [
  { id: "file-text", label: "Documents", Icon: FileText },
  { id: "image", label: "Images", Icon: Image },
  { id: "film", label: "Videos", Icon: FilmStrip },
  { id: "music", label: "Audio", Icon: MusicNotes },
  { id: "file-archive", label: "Archives", Icon: FileArchive },
  { id: "package", label: "Installers", Icon: Package },
  { id: "file-code", label: "Code", Icon: FileCode },
  { id: "download", label: "Torrents", Icon: DownloadSimple },
  { id: "book-open", label: "Books", Icon: BookOpen },
  { id: "camera", label: "Photos", Icon: Camera },
  { id: "palette", label: "Design", Icon: Palette },
  { id: "box", label: "3D & Models", Icon: Cube },
  { id: "gamepad-2", label: "Games", Icon: GameController },
  { id: "database", label: "Data", Icon: Database },
  { id: "terminal", label: "Scripts", Icon: TerminalWindow },
  { id: "file-spreadsheet", label: "Spreadsheets", Icon: FileXls },
  { id: "presentation", label: "Slides", Icon: PresentationChart },
  { id: "briefcase", label: "Work", Icon: Briefcase },
  { id: "shield", label: "Security", Icon: Shield },
  { id: "globe", label: "Web", Icon: Globe },
  { id: "cpu", label: "Hardware", Icon: Cpu },
  { id: "wrench", label: "Tools", Icon: Wrench },
  { id: "folder", label: "Folder", Icon: Folder },
  { id: "file", label: "General", Icon: File },
];

const BY_ID: Record<string, PhosphorIcon> = Object.fromEntries(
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
  size?: number;
  className?: string;
}

export function GroupIcon({ group, icon, size = 16, className = "shrink-0" }: Props) {
  const id = resolveIconId(group, icon);
  const Icon = BY_ID[id] ?? File;
  return <Icon size={size} weight="regular" className={className} aria-hidden="true" />;
}
