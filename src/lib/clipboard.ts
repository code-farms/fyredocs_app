/**
 * Feature-detected clipboard access. expo-clipboard is a native module added
 * in Phase 5 — until the dev client is rebuilt with it, the require throws
 * and Copy actions hide themselves (same pattern as skiaAvailable).
 */

type ClipboardModule = { setStringAsync: (text: string) => Promise<boolean> };

let clipboardMod: ClipboardModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-clipboard') as Partial<ClipboardModule> | undefined;
  if (typeof mod?.setStringAsync === 'function') {
    clipboardMod = mod as ClipboardModule;
  }
} catch {
  clipboardMod = null;
}

/** True when the clipboard native module exists in this runtime. */
export const clipboardAvailable = clipboardMod !== null;

export const copyToClipboard = async (text: string): Promise<void> => {
  if (!clipboardMod) throw new Error('Clipboard unavailable in this runtime');
  await clipboardMod.setStringAsync(text);
};
