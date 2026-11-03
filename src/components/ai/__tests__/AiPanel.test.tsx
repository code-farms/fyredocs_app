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
jest.mock('@/components/library/PageRangeSheet', () => ({ PageRangeSheet: () => null }));

const doc = { id: 'd1', name: 'Report', fileType: 'pdf' } as LocalDocument;

const renderPanel = (onNeedText = jest.fn()) => renderWithQueryClient(<AiPanel doc={doc} onNeedText={onNeedText} />);

describe('AiPanel', () => {
  beforeEach(() => {
    mockAuthed = true;
    mockContent = 'Revenue grew.\fCosts fell.';
    mockPush.mockClear();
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
});
