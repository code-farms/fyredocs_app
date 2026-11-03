/**
 * Pins the flashcard review screen (Phase 23 §2): a handed-over deck flips
 * on tap, "Again" cards come back in a review round, and a saved deck opens
 * from its library file by docId.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { setPendingDeck } from '@/lib/ai/flashcardSession';
import { flashcardsToMarkdown } from '@/lib/ai/parse';
import { renderWithQueryClient } from '@/test/render';
import FlashcardsScreen from '../flashcards';

let mockParams: { docId?: string } = {};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }),
}));
jest.mock('@/hooks/useLibrary', () => ({
  useLocalDocument: (id: string) => ({ data: id ? { id, name: 'Saved deck', filePath: 'docs/x.txt' } : undefined }),
}));
const mockRead = jest.fn();
jest.mock('@/lib/library/files', () => ({ readTextFile: (p: string) => mockRead(p) }));
jest.mock('@/lib/library/importers', () => ({ saveTextToLibrary: jest.fn() }));

const cards = [
  { front: 'Capital of France?', back: 'Paris' },
  { front: 'Capital of Japan?', back: 'Tokyo' },
];

describe('FlashcardsScreen', () => {
  beforeEach(() => {
    mockParams = {};
  });

  it('flips, re-reviews "again" cards, then finishes', () => {
    setPendingDeck('Geo', cards);
    renderWithQueryClient(<FlashcardsScreen />);
    expect(screen.getByText('Card 1 of 2')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Question: Capital of France?'));
    expect(screen.getByText('Paris')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Again'));
    fireEvent.press(screen.getByText('Know it'));
    expect(screen.getByText('1 to review again')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Review 1 again'));
    expect(screen.getByText('Card 1 of 1 · review round 2')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Know it'));
    expect(screen.getByText('All cards known — nice work.')).toBeOnTheScreen();
    expect(screen.getByText('Save deck to library')).toBeOnTheScreen();
  });

  it('opens a saved deck from its library file', async () => {
    mockParams = { docId: 'd9' };
    mockRead.mockResolvedValue(flashcardsToMarkdown('Geo', cards));
    renderWithQueryClient(<FlashcardsScreen />);
    await waitFor(() => expect(screen.getByText('Card 1 of 2')).toBeOnTheScreen());
    expect(mockRead).toHaveBeenCalledWith('docs/x.txt');
    expect(screen.queryByText('Save deck to library')).toBeNull();
  });

  it('says so when there is nothing to review', () => {
    renderWithQueryClient(<FlashcardsScreen />);
    expect(screen.getByText('No flashcards to review')).toBeOnTheScreen();
  });
});
