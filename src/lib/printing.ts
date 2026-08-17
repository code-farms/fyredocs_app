/**
 * Feature-detected printing. expo-print is a native module added in Phase 6 —
 * until the dev client is rebuilt with it, the require throws and Print
 * actions hide themselves (same pattern as clipboard.ts / skiaAvailable).
 *
 * Paper size, margins, orientation, and duplex (double-sided) are chosen in
 * the OS print dialog (AirPrint on iOS, the Android print framework) —
 * printFile only hands the document over. expo-print exposes no duplex
 * option (verified against its PrintOptions type), so there is deliberately
 * no parameter for it here.
 */

import { recordActivity } from '@/lib/library/store';

type PrintModule = { printAsync: (options: { uri: string }) => Promise<void> };

let printMod: PrintModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-print') as Partial<PrintModule> | undefined;
  if (typeof mod?.printAsync === 'function') {
    printMod = mod as PrintModule;
  }
} catch {
  printMod = null;
}

/** True when the print native module exists in this runtime. */
export const printAvailable = printMod !== null;

/** Opens the OS print dialog for a local file (PDF or image). Rejects when
 *  the user cancels the dialog on iOS — callers treat that as a no-op. */
export const printFile = async (uri: string): Promise<void> => {
  if (!printMod) throw new Error('Printing unavailable in this runtime');
  await printMod.printAsync({ uri });
  // After the await: an iOS cancel rejects above and never records.
  void recordActivity({ eventType: 'share.printed' });
};
