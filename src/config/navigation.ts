import { ToolDefinition, ToolNavGroup } from '@/types';
import { getAllTools } from '@/config/tools';

/**
 * Navigation groups derived from the tool registry. `categoryKey` maps each
 * group onto the theme's category color tokens (see src/theme/colors.ts), so
 * consumers use `useColors().category[categoryKey]` for theme-aware accents.
 */

export type CategoryKey =
  | 'organize'
  | 'optimize'
  | 'convert-to'
  | 'convert-from'
  | 'libreoffice'
  | 'edit'
  | 'security';

export interface NavGroupMeta {
  id: ToolNavGroup;
  title: string;
  shortTitle: string;
  categoryKey: CategoryKey;
}

export const NAV_GROUPS: NavGroupMeta[] = [
  { id: 'organize', title: 'Organize PDF', shortTitle: 'Organize', categoryKey: 'organize' },
  { id: 'optimize', title: 'Optimize PDF', shortTitle: 'Optimize', categoryKey: 'optimize' },
  { id: 'convert-to-pdf', title: 'Convert to PDF', shortTitle: 'To PDF', categoryKey: 'convert-to' },
  { id: 'convert-from-pdf', title: 'Convert from PDF', shortTitle: 'From PDF', categoryKey: 'convert-from' },
  { id: 'libreoffice', title: 'LibreOffice', shortTitle: 'LibreOffice', categoryKey: 'libreoffice' },
  { id: 'edit', title: 'Edit PDF', shortTitle: 'Edit', categoryKey: 'edit' },
  { id: 'security', title: 'PDF Security', shortTitle: 'Security', categoryKey: 'security' },
];

export const getNavGroupMeta = (id: ToolNavGroup): NavGroupMeta =>
  NAV_GROUPS.find((g) => g.id === id) ?? NAV_GROUPS[0];

export const getToolsByNavGroup = (group: ToolNavGroup): ToolDefinition[] =>
  getAllTools().filter((tool) => tool.navGroup === group);

/** Tool display name in navigation contexts (navLabel wins over name). */
export const toolNavName = (tool: ToolDefinition): string => tool.navLabel ?? tool.name;

/**
 * Where pressing a tool goes. scan-to-pdf is the one special case: it opens
 * the camera scanner flow instead of the generic tool screen. Every surface
 * that renders tools (ToolCard, quick-tools grid) routes through this — the
 * special case must never be duplicated at call sites.
 */
export const toolHref = (tool: Pick<ToolDefinition, 'id'>): string =>
  tool.id === 'scan-to-pdf' ? '/scanner' : `/tool/${tool.id}`;
