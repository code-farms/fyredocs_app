import { ToolDefinition, ToolNavGroup } from '@/types';
import { getAllTools } from '@/config/tools';

/**
 * Navigation structure derived from the tool registry. Ported from the web
 * app; the web's Tailwind class strings are replaced with plain color tokens
 * (hex) that the RN components consume directly.
 */

export interface NavGroupMeta {
  id: ToolNavGroup;
  title: string;
  shortTitle: string;
  /** Accent color for this group (matches tailwind.config `cat-*` tokens). */
  color: string;
}

export const NAV_GROUPS: NavGroupMeta[] = [
  { id: 'organize', title: 'Organize PDF', shortTitle: 'Organize', color: '#6366f1' },
  { id: 'optimize', title: 'Optimize PDF', shortTitle: 'Optimize', color: '#0ea5e9' },
  { id: 'convert-to-pdf', title: 'Convert to PDF', shortTitle: 'To PDF', color: '#16a34a' },
  { id: 'convert-from-pdf', title: 'Convert from PDF', shortTitle: 'From PDF', color: '#d97706' },
  { id: 'libreoffice', title: 'LibreOffice', shortTitle: 'LibreOffice', color: '#8b5cf6' },
  { id: 'edit', title: 'Edit PDF', shortTitle: 'Edit', color: '#ec4899' },
  { id: 'security', title: 'PDF Security', shortTitle: 'Security', color: '#ef4444' },
];

export const getNavGroupMeta = (id: ToolNavGroup): NavGroupMeta =>
  NAV_GROUPS.find((g) => g.id === id) ?? NAV_GROUPS[0];

export const getToolsByNavGroup = (group: ToolNavGroup): ToolDefinition[] =>
  getAllTools().filter((tool) => tool.navGroup === group);

/** Tool display name in navigation contexts (navLabel wins over name). */
export const toolNavName = (tool: ToolDefinition): string => tool.navLabel ?? tool.name;
