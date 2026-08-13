/**
 * Recently-used ink colours (Phase 7). Device-local, AsyncStorage-backed —
 * the same shape as the saved-signatures index in signatures.ts, and for the
 * same reason: this is a personal working preference, not document content,
 * so it never syncs and never reaches the backend.
 *
 * Reads are defensive by contract: a corrupt blob degrades to "no recents",
 * never a crash on entering the editor.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { isHexColor } from '@/lib/annotate/hsl';

const KEY = 'fyredocs.inkRecents.v1';
/** One row's worth — more would push the presets off the options row. */
export const MAX_RECENTS = 8;

/** Newest first, de-duplicated, all valid hex. */
export const listInkRecents = async (): Promise<string[]> => {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of parsed) {
      if (typeof v !== 'string' || !isHexColor(v)) continue;
      const c = v.toLowerCase();
      if (seen.has(c)) continue;
      seen.add(c);
      out.push(c);
      if (out.length >= MAX_RECENTS) break;
    }
    return out;
  } catch {
    return [];
  }
};

/** Pushes a colour to the front. Returns the new list so the caller can
 *  render it without a second read. Never throws — losing a recent colour is
 *  not worth failing a drawing action over. */
export const pushInkRecent = async (color: string): Promise<string[]> => {
  const c = color.toLowerCase();
  if (!isHexColor(c)) return listInkRecents();
  const current = await listInkRecents();
  const next = [c, ...current.filter((v) => v !== c)].slice(0, MAX_RECENTS);
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Best-effort: the in-memory list still updates for this session.
  }
  return next;
};
