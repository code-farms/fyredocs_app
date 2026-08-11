/**
 * Low-memory response (Phase 17). Subscribes once to React Native's
 * AppState 'memoryWarning' event (UIApplicationDidReceiveMemoryWarning on
 * iOS, onTrimMemory on Android) and fans it out: this module drops the
 * thumbnail memory tier itself, and screens holding big bitmaps (the
 * viewer) subscribe to shrink their render windows. Without this, the OS
 * kills a 1000-page reading session instead of it degrading gracefully.
 */

import { AppState } from 'react-native';

import { clearThumbMemory } from '@/lib/pdf/thumbCache';

type Listener = () => void;

const listeners = new Set<Listener>();
let subscribed = false;

const ensureSubscribed = (): void => {
  if (subscribed) return;
  subscribed = true;
  AppState.addEventListener('memoryWarning', () => {
    // Cheapest first: the thumb memory tier re-reads from disk on demand.
    clearThumbMemory();
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // One bad listener must not starve the rest of the warning.
      }
    }
  });
};

/** Registers a low-memory callback; returns the unsubscribe. */
export const onMemoryWarning = (listener: Listener): (() => void) => {
  ensureSubscribed();
  listeners.add(listener);
  return () => listeners.delete(listener);
};
