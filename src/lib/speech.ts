/**
 * Feature-detected text-to-speech (Phase 13 read-aloud). New native module —
 * until the dev client is rebuilt the require throws and Read-aloud hides
 * itself (same pattern as clipboard/print/mail/brightness).
 *
 * The platform asymmetry is surfaced, not papered over: `pause()`/`resume()`
 * DO NOT EXIST on Android. Callers gate on `speechPauseSupported`; Android
 * pause is emulated upstream as stop-and-remember, resuming from the
 * sentence boundary (the UI captions this).
 */

import { Platform } from 'react-native';

export interface SpeechVoice {
  identifier: string;
  language: string;
  name: string;
  quality?: string;
}

type SpeechModule = {
  speak: (text: string, options?: Record<string, unknown>) => void;
  stop: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  getAvailableVoicesAsync: () => Promise<SpeechVoice[]>;
  maxSpeechInputLength: number;
};

let speechMod: SpeechModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-speech') as Partial<SpeechModule> | undefined;
  if (typeof mod?.speak === 'function' && typeof mod?.stop === 'function') {
    speechMod = mod as SpeechModule;
  }
} catch {
  speechMod = null;
}

/** True when the speech native module exists in this runtime. */
export const speechAvailable = speechMod !== null;

/** True where the engine can truly pause mid-utterance (iOS only). */
export const speechPauseSupported = speechAvailable && Platform.OS === 'ios';

/** Per-utterance length cap. Android's engine rejects ~4000+ chars; iOS
 *  reports MAX_VALUE. Capped to the same value on BOTH platforms so sentence
 *  chunking — and therefore pause/resume boundaries — is identical
 *  everywhere. */
const nativeMax = speechMod?.maxSpeechInputLength;
export const maxUtteranceLength =
  typeof nativeMax === 'number' && Number.isFinite(nativeMax)
    ? Math.max(500, Math.min(nativeMax - 100, 3800))
    : 3800;

export interface SpeakOptions {
  /** Voice identifier from `getVoices()`; omit for the system default. */
  voice?: string;
  rate?: number;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: () => void;
}

/** Speaks one utterance. The engine queues, but read-aloud never relies on
 *  that: `stop()` deletes the WHOLE queue, so position tracking requires
 *  one-utterance-at-a-time driving via `onDone`. */
export const speak = (text: string, opts: SpeakOptions = {}): void => {
  try {
    speechMod?.speak(text, {
      ...(opts.voice ? { voice: opts.voice } : null),
      rate: opts.rate ?? 1,
      onDone: opts.onDone,
      onStopped: opts.onStopped,
      onError: opts.onError,
    });
  } catch {
    opts.onError?.();
  }
};

export const stopSpeaking = (): void => {
  try {
    void speechMod?.stop();
  } catch {
    // Best-effort.
  }
};

export const pauseSpeaking = (): void => {
  if (!speechPauseSupported) return;
  try {
    void speechMod?.pause();
  } catch {
    // Best-effort.
  }
};

export const resumeSpeaking = (): void => {
  if (!speechPauseSupported) return;
  try {
    void speechMod?.resume();
  } catch {
    // Best-effort.
  }
};

/** Available voices, sorted language → name. `[]` when unavailable/failed. */
export const getVoices = async (): Promise<SpeechVoice[]> => {
  try {
    const voices = (await speechMod?.getAvailableVoicesAsync()) ?? [];
    return [...voices].sort(
      (a, b) => a.language.localeCompare(b.language) || a.name.localeCompare(b.name)
    );
  } catch {
    return [];
  }
};
