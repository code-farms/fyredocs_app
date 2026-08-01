/**
 * Merges device preferences over a tool's registry defaults (Phase 8). Pure
 * — the tool screen calls this at init and reset so a user's chosen export
 * format / compression / OCR language becomes the pre-selected option
 * without touching the static registry.
 */

import type { ToolDefinition, ToolOptions } from '@/types';
import type { Preferences } from './preferences';

export const resolveDefaultOptions = (
  tool: ToolDefinition,
  prefs: Preferences
): ToolOptions => {
  const base = { ...((tool.defaultOptions as Record<string, unknown>) ?? {}) };
  switch (tool.id) {
    case 'pdf-to-image':
      base.format = prefs.exportFormat;
      base.dpi = prefs.exportDpi;
      break;
    case 'compress':
      base.quality = prefs.compressionQuality;
      break;
    case 'ocr':
      // The ocr tool is English-only server-side for now; the pref still
      // flows so it lights up the moment more packs land.
      base.language = prefs.ocrLanguage;
      break;
    default:
      break;
  }
  return base as ToolOptions;
};
