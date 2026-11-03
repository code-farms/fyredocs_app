/**
 * Pins the viewer AI sheet (Phase 23 §2): page ops send ONLY the current
 * page, citations close the sheet and jump the reader, an over-budget
 * document says which window Ask covers, and guests get a sign-in hint.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { registerAiProvider } from '@/lib/ai/provider';
import { createStubProvider } from '@/lib/ai/stubProvider';
import { renderWithQueryClient } from '@/test/render';
import { ViewerAiSheet } from '../ViewerAiSheet';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
let mockAuthed = true;
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: mockAuthed }) }));
let mockContent = 'Page one.\fPage two.\fPage three.';
jest.mock('@/hooks/useLibrary', () => ({
  useDocumentText: () => ({ isLoading: false, data: { content: mockContent } }),
}));

const renderSheet = (over: Partial<React.ComponentProps<typeof ViewerAiSheet>> = {}) => {
  const props = { visible: true, onClose: jest.fn(), docId: 'd1', currentPage: 1, onJump: jest.fn(), ...over };
  renderWithQueryClient(<ViewerAiSheet {...props} />);
  return props;
};

describe('ViewerAiSheet', () => {
  beforeEach(() => {
    mockAuthed = true;
    mockContent = 'Page one.\fPage two.\fPage three.';
  });
  afterEach(() => registerAiProvider(null));

  it('explains only the current page and jumps on a citation', async () => {
    const stub = createStubProvider({ chunks: () => ['Builds on [p.1].'] });
    registerAiProvider(stub);
    const props = renderSheet();
    fireEvent.press(screen.getByText('Explain this page'));
    await waitFor(() => expect(screen.getByLabelText('Go to page 1')).toBeOnTheScreen());
    expect(stub.calls[0]).toEqual({ op: 'explain', pages: [{ index: 1, text: 'Page two.' }] });
    fireEvent.press(screen.getByLabelText('Go to page 1'));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onJump).toHaveBeenCalledWith(0);
  });

  it('states the Ask window for an over-budget document', () => {
    mockContent = Array.from({ length: 80 }, (_, i) => `p${i}`).join('\f');
    renderSheet({ currentPage: 70 });
    fireEvent.press(screen.getByText('Ask'));
    expect(screen.getByText(/Asking about pages 31–80/)).toBeOnTheScreen();
  });

  it('gives guests a sign-in hint', () => {
    mockAuthed = false;
    renderSheet();
    expect(screen.queryByText('Explain this page')).toBeNull();
    fireEvent.press(screen.getByText('Sign in'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/sign-in');
  });
});
