import { enqueue } from './toastQueue';

/**
 * Imperative toast API, mirroring the web app's src/lib/toast.ts so muscle
 * memory transfers. Callable from anywhere — components, hooks, API modules.
 *
 * RULE (carried from web): toasts are for ASYNC OUTCOMES only — a mutation
 * succeeded, a background job failed. Inline validation renders inline;
 * blocking decisions use confirm(); menus use ActionSheet.
 */
export const toast = {
  success: (message: string, opts?: { duration?: number }) =>
    enqueue('success', message, opts?.duration),
  error: (message: string, opts?: { duration?: number }) =>
    enqueue('error', message, opts?.duration),
  info: (message: string, opts?: { duration?: number }) =>
    enqueue('info', message, opts?.duration),
};
