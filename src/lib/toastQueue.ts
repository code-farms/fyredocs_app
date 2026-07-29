/**
 * Pure toast queue — no React, unit-tested. The host component subscribes
 * and renders whatever `getVisible()` returns; all policy lives here:
 * max 3 visible (oldest dropped), identical consecutive messages deduped
 * (their timer refreshes instead of stacking duplicates).
 */

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  /** ms the toast stays up; the host schedules expiry. */
  duration: number;
}

const MAX_VISIBLE = 3;

/** Async-outcome durations (mirrors the web app): errors linger longest. */
export const TOAST_DURATION: Record<ToastKind, number> = {
  success: 3500,
  info: 4000,
  error: 6000,
};

type Listener = (toasts: ToastItem[]) => void;

let nextId = 1;
let toasts: ToastItem[] = [];
const listeners = new Set<Listener>();

const emit = () => {
  for (const l of listeners) l([...toasts]);
};

export const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  listener([...toasts]);
  return () => {
    listeners.delete(listener);
  };
};

export const getVisible = (): ToastItem[] => [...toasts];

/** Adds a toast; returns its id. Dedupes an identical still-visible message. */
export const enqueue = (kind: ToastKind, message: string, duration?: number): number => {
  const existing = toasts.find((t) => t.kind === kind && t.message === message);
  if (existing) {
    // Refresh instead of stacking — re-inserting at the tail restarts its
    // lifetime in the host (new object identity ⇒ new expiry timer).
    toasts = toasts.filter((t) => t.id !== existing.id);
    const refreshed: ToastItem = { ...existing, id: nextId++ };
    toasts.push(refreshed);
    emit();
    return refreshed.id;
  }
  const item: ToastItem = {
    id: nextId++,
    kind,
    message,
    duration: duration ?? TOAST_DURATION[kind],
  };
  toasts.push(item);
  if (toasts.length > MAX_VISIBLE) toasts = toasts.slice(toasts.length - MAX_VISIBLE);
  emit();
  return item.id;
};

export const dismiss = (id: number): void => {
  const before = toasts.length;
  toasts = toasts.filter((t) => t.id !== id);
  if (toasts.length !== before) emit();
};

/** Test/reset hook. */
export const clearAll = (): void => {
  toasts = [];
  emit();
};
