/// <reference types="jest" />
/**
 * Policy tests for the pure toast queue: visibility cap, drop-oldest,
 * dedupe-refresh, dismissal.
 */

import { clearAll, dismiss, enqueue, getVisible, subscribe } from '../toastQueue';

beforeEach(() => clearAll());

describe('toastQueue', () => {
  it('enqueues with kind-specific defaults', () => {
    enqueue('success', 'Saved');
    enqueue('error', 'Failed');
    const [a, b] = getVisible();
    expect(a).toMatchObject({ kind: 'success', message: 'Saved', duration: 3500 });
    expect(b).toMatchObject({ kind: 'error', message: 'Failed', duration: 6000 });
  });

  it('caps visible toasts at 3, dropping the oldest', () => {
    enqueue('info', 'one');
    enqueue('info', 'two');
    enqueue('info', 'three');
    enqueue('info', 'four');
    expect(getVisible().map((t) => t.message)).toEqual(['two', 'three', 'four']);
  });

  it('dedupes an identical visible message by refreshing it to the tail', () => {
    enqueue('info', 'working');
    enqueue('info', 'other');
    const refreshedId = enqueue('info', 'working');
    const visible = getVisible();
    expect(visible).toHaveLength(2);
    expect(visible[1]).toMatchObject({ id: refreshedId, message: 'working' });
  });

  it('same message with a different kind is NOT a duplicate', () => {
    enqueue('info', 'upload');
    enqueue('error', 'upload');
    expect(getVisible()).toHaveLength(2);
  });

  it('dismiss removes exactly the given toast', () => {
    const id = enqueue('info', 'a');
    enqueue('info', 'b');
    dismiss(id);
    expect(getVisible().map((t) => t.message)).toEqual(['b']);
    dismiss(9999); // unknown id is a no-op
    expect(getVisible()).toHaveLength(1);
  });

  it('notifies subscribers on every change and on subscribe', () => {
    const seen: number[] = [];
    const unsub = subscribe((toasts) => seen.push(toasts.length));
    enqueue('info', 'x');
    dismiss(getVisible()[0].id);
    unsub();
    enqueue('info', 'y'); // after unsubscribe — not observed
    expect(seen).toEqual([0, 1, 0]);
  });
});
