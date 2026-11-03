/**
 * Pins where "Transcribe with AI" appears (Phase 5): only signed in, with AI
 * on, for documents that can become page images.
 */
import { screen } from '@testing-library/react-native';

import type { LocalDocument } from '@/lib/library/types';
import { renderWithQueryClient } from '@/test/render';
import { TranscribeAction } from '../TranscribeAction';

let mockAuthed = true;
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: mockAuthed }) }));
let mockAi = true;
jest.mock('@/lib/ai/provider', () => ({ aiAvailable: () => mockAi }));
jest.mock('@/hooks/useAiQuota', () => ({ useAiQuota: () => ({ data: undefined }) }));
jest.mock('@/hooks/useLibrary', () => ({ useLibraryMutations: () => ({ setText: { mutateAsync: jest.fn() } }) }));
let mockRaster = true;
jest.mock('@/lib/pdf/raster', () => ({
  get pdfRasterAvailable() {
    return mockRaster;
  },
}));

const doc = (fileType: string) => ({ id: 'd', name: 'Note', fileType, filePath: 'docs/d' }) as LocalDocument;
const LABEL = 'Handwritten? Transcribe with AI';

describe('TranscribeAction gating', () => {
  beforeEach(() => {
    mockAuthed = true;
    mockAi = true;
    mockRaster = true;
  });

  it('shows for images and renderable PDFs when signed in with AI on', () => {
    renderWithQueryClient(<TranscribeAction doc={doc('jpg')} />);
    expect(screen.getByText(LABEL)).toBeOnTheScreen();
  });

  it('hides for guests, with AI off, without the renderer, and for non-page files', () => {
    for (const [setup, fileType] of [
      [() => (mockAuthed = false), 'jpg'],
      [() => (mockAi = false), 'jpg'],
      [() => (mockRaster = false), 'pdf'],
      [() => undefined, 'docx'],
    ] as const) {
      mockAuthed = true;
      mockAi = true;
      mockRaster = true;
      setup();
      const { unmount } = renderWithQueryClient(<TranscribeAction doc={doc(fileType)} />);
      expect(screen.queryByText(LABEL)).toBeNull();
      unmount();
    }
  });
});
