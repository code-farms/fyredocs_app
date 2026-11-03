/**
 * Hands a freshly generated deck to the review screen (Phase 23). Route
 * params are strings and a deck can be kilobytes, so the deck crosses in
 * memory — one slot, taken once. A saved deck instead opens by docId and
 * is read from its library file.
 */

import type { Flashcard } from './parse';

let pending: { title: string; cards: Flashcard[] } | null = null;

export const setPendingDeck = (title: string, cards: Flashcard[]): void => {
  pending = { title, cards };
};

export const takePendingDeck = (): { title: string; cards: Flashcard[] } | null => {
  const deck = pending;
  pending = null;
  return deck;
};
