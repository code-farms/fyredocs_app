/**
 * Pins the document AI tab (Phase 23 §2): guests get a sign-in hint rather
 * than a broken button, a document without text routes to the Text tab, an
 * op streams into a result card whose [p.N] citations open the viewer at
 * that page, list ops render as bullets, failures say a specific sentence,
 * and over-budget documents refuse to send the whole thing.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { registerAiProvider } from '@/lib/ai/provider';
import { createStubProvider } from '@/lib/ai/stubProvider';
import type { LocalDocument } from '@/lib/library/types';
import { renderWithQueryClient } from '@/test/render';
import { AiPanel } from '../AiPanel';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

let mockAuthed = true;
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: mockAuthed }) }));

let mockContent: string | null = 'Revenue grew.\fCosts fell.';
jest.mock('@/hooks/useLibrary', () => ({
  useDocumentText: () => ({ isLoading: false, data: mockContent === null ? null : { content: mockContent } }),
}));

jest.mock('@/lib/openDocument', () => ({ canOpenInViewer: () => true }));

let mockQuota: { remainingTokens: number; limitTokens: number; resetsAt: string } | undefined;
jest.mock('@/hooks/useAiQuota', () => ({ useAiQuota: () => ({ data: mockQuota }) }));

const mockConfirm = jest.fn(async () => true);
jest.mock('@/components/ui/ConfirmSheet', () => ({ confirm: (...a: unknown[]) => mockConfirm(...(a as [])) }));

const mockToastError = jest.fn();
jest.mock('@/lib/toast', () => ({ toast: { error: (m: string) => mockToastError(m), success: jest.fn(), info: jest.fn() } }));

const mockSetPendingDeck = jest.fn();
jest.mock('@/lib/ai/flashcardSession', () => ({ setPendingDeck: (...a: unknown[]) => mockSetPendingDeck(...a) }));
jest.mock('@/components/library/PageRangeSheet', () => ({ PageRangeSheet: () => null }));
// The real sheet fires actions after its dismiss animation; inline buttons
// keep the test on the panel's behaviour.
jest.mock('@/components/ui/ActionSheet', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    ActionSheet: ({ visible, actions }: { visible: boolean; actions: { label: string; onPress: () => void }[] }) =>
      visible
        ? actions.map((a) => (
            <Pressable key={a.label} onPress={a.onPress}>
              <Text>{a.label}</Text>
            </Pressable>
          ))
        : null,
  };
});

const doc = { id: 'd1', name: 'Report', fileType: 'pdf' } as LocalDocument;

const renderPanel = (onNeedText = jest.fn()) => renderWithQueryClient(<AiPanel doc={doc} onNeedText={onNeedText} />);

describe('AiPanel', () => {
  beforeEach(() => {
    mockAuthed = true;
    mockContent = 'Revenue grew.\fCosts fell.';
    mockPush.mockClear();
    mockQuota = undefined;
    mockConfirm.mockClear();
    mockToastError.mockClear();
  });
  afterEach(() => registerAiProvider(null));

  it('shows guests a sign-in hint instead of the ops', () => {
    mockAuthed = false;
    renderPanel();
    expect(screen.getByText('Sign in to use AI')).toBeOnTheScreen();
    expect(screen.queryByText('Summarize')).toBeNull();
    fireEvent.press(screen.getByText('Sign in'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/sign-in');
  });

  it('sends a document without text to the Text tab', () => {
    mockContent = '';
    const onNeedText = jest.fn();
    renderPanel(onNeedText);
    fireEvent.press(screen.getByText('Go to Text'));
    expect(onNeedText).toHaveBeenCalled();
  });

  it('streams a summary and opens the viewer at a cited page', async () => {
    const stub = createStubProvider({ chunks: () => ['Revenue grew ', '[p.1] and costs fell [p.2].'] });
    registerAiProvider(stub);
    renderPanel();
    fireEvent.press(screen.getByText('Summarize'));
    await waitFor(() => expect(screen.getByText('Save to library')).toBeOnTheScreen());
    expect(stub.calls[0]).toEqual({
      op: 'summarize',
      pages: [
        { index: 0, text: 'Revenue grew.' },
        { index: 1, text: 'Costs fell.' },
      ],
    });
    fireEvent.press(screen.getByLabelText('Go to page 2'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/viewer', params: { docId: 'd1', page: '1' } });
  });

  it('renders list ops as bullets', async () => {
    registerAiProvider(createStubProvider({ chunks: () => ['- First point\n- Second point'] }));
    renderPanel();
    fireEvent.press(screen.getByText('Key points'));
    await waitFor(() => expect(screen.getByText('Second point')).toBeOnTheScreen());
    expect(screen.getByText('First point')).toBeOnTheScreen();
  });

  it('says the specific sentence on quota exhaustion and offers a retry', async () => {
    registerAiProvider(createStubProvider({ failWith: 'AI_QUOTA_EXCEEDED' }));
    renderPanel();
    fireEvent.press(screen.getByText('Explain'));
    await waitFor(() => expect(screen.getByText("You've used this period's AI quota — it resets automatically.")).toBeOnTheScreen());
    expect(screen.getByText('Try again')).toBeOnTheScreen();
  });

  it('refuses to send an over-budget document whole', () => {
    mockContent = Array.from({ length: 60 }, (_, i) => `page ${i}`).join('\f');
    const stub = createStubProvider();
    registerAiProvider(stub);
    renderPanel();
    expect(screen.getByText('Pick up to 50 pages')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Summarize'));
    expect(stub.calls).toHaveLength(0);
  });

  it('hands a generated deck to the review screen', async () => {
    registerAiProvider(createStubProvider({ chunks: () => ['Q: One?\nA: 1\n\nQ: Two?\nA: 2'] }));
    renderPanel();
    fireEvent.press(screen.getByText('Flashcards'));
    await waitFor(() => expect(screen.getByText('2 flashcards ready.')).toBeOnTheScreen());
    fireEvent.press(screen.getByText('Review'));
    expect(mockSetPendingDeck).toHaveBeenCalledWith('Report', [
      { front: 'One?', back: '1' },
      { front: 'Two?', back: '2' },
    ]);
    expect(mockPush).toHaveBeenCalledWith('/ai/flashcards');
  });

  it('translates into a picked language and shows page headings', async () => {
    const stub = createStubProvider({ chunks: () => ['<<page 1>>\nIngresos.\n<<page 2>>\nCostos.'] });
    registerAiProvider(stub);
    renderPanel();
    fireEvent.press(screen.getByText('Translate…'));
    fireEvent.press(screen.getByText('Spanish'));
    await waitFor(() => expect(screen.getByText('Translation · Spanish')).toBeOnTheScreen());
    expect(stub.calls[0].targetLang).toBe('Spanish');
    await waitFor(() => expect(screen.getByText(/Page 2 Costos\./)).toBeOnTheScreen());
  });

  it('refuses a run the quota cannot cover, with the reset date', () => {
    mockQuota = { remainingTokens: 100, limitTokens: 300000, resetsAt: '2026-12-01T00:00:00Z' };
    const stub = createStubProvider();
    registerAiProvider(stub);
    renderPanel();
    expect(screen.getByText('100 of 300k AI tokens left this month')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Summarize'));
    return waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining('Not enough AI quota left this month'));
      expect(stub.calls).toHaveLength(0);
    });
  });

  it('summarizes an over-budget document in confirmed parts, then reduces', async () => {
    mockContent = Array.from({ length: 120 }, (_, i) => `page ${i}`).join('\f');
    let n = 0;
    const stub = createStubProvider({ chunks: () => [`part ${++n}`] });
    registerAiProvider(stub);
    renderPanel();
    fireEvent.press(screen.getByText('Summarize all 120 pages in parts'));
    await waitFor(() => expect(stub.calls).toHaveLength(4));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Run 4 AI requests?' }));
    expect(stub.calls.slice(0, 3).map((c) => c.pages.length)).toEqual([50, 50, 20]);
    expect(stub.calls[3].pages.map((p) => p.index)).toEqual([0, 50, 100]);
    expect(stub.calls[3].pages.map((p) => p.text)).toEqual(['part 1', 'part 2', 'part 3']);
  });
});
