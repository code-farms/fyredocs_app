import {
  Archive,
  ArrowUpDown,
  Code,
  File,
  FileImage,
  FileMinus,
  FileOutput,
  FileSpreadsheet,
  FileText,
  FileType,
  Hash,
  Image as ImageIcon,
  Layers,
  Lock,
  Minimize2,
  Pencil,
  PenTool,
  Presentation,
  RotateCw,
  Scan,
  FileCog,
  FileStack,
  ScanText,
  Scissors,
  Stamp,
  Table,
  Unlock,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';

import { useColors } from '@/theme/colors';

/** Maps the tool registry's `icon` strings to lucide components. */
const ICONS: Record<string, LucideIcon> = {
  layers: Layers,
  scissors: Scissors,
  'arrow-up-down': ArrowUpDown,
  'file-minus': FileMinus,
  'file-output': FileOutput,
  scan: Scan,
  'minimize-2': Minimize2,
  'scan-text': ScanText,
  wrench: Wrench,
  'file-stack': FileStack,
  'file-cog': FileCog,
  'file-text': FileText,
  table: Table,
  image: ImageIcon,
  presentation: Presentation,
  code: Code,
  'file-type': FileType,
  archive: Archive,
  file: File,
  'file-spreadsheet': FileSpreadsheet,
  'file-image': FileImage,
  unlock: Unlock,
  hash: Hash,
  edit: Pencil,
  'pen-tool': PenTool,
  'rotate-cw': RotateCw,
  stamp: Stamp,
  lock: Lock,
};

export const ToolIcon = ({ name, size = 22, color }: { name: string; size?: number; color?: string }) => {
  const colors = useColors();
  const Icon = ICONS[name] ?? FileText;
  return <Icon size={size} color={color ?? colors.primary} />;
};
