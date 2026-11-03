/**
 * Pins the Details card (Phase 23 §3): stored fields render (offline, with
 * AI off), ID numbers are masked until revealed, suggestions are one-tap
 * and never applied by themselves, and the "detect" prompt only appears
 * when AI can actually run.
 */
import { fireEvent, screen } from '@testing-library/react-native';

import { decodeExtraction } from '@/lib/ai/extraction';
import type { LocalDocument } from '@/lib/library/types';
import { renderWithQueryClient } from '@/test/render';
import { DetailsCard } from '../DetailsCard';

let mockStored: unknown = null;
const mockExtract = jest.fn();
jest.mock('@/hooks/useExtraction', () => ({
  useExtraction: () => ({ isLoading: false, data: mockStored }),
  useExtractDocument: () => ({ mutate: mockExtract, isPending: false }),
}));
const mockUpdate = jest.fn();
const mockAttach = jest.fn(async () => undefined);
const mockCreateTag = jest.fn(async ({ name }: { name: string }) => ({ id: 't-new', name }));
jest.mock('@/hooks/useLibrary', () => ({
  useLibraryMutations: () => ({
    update: { mutate: mockUpdate },
    createTag: { mutateAsync: mockCreateTag },
    attachTag: { mutateAsync: mockAttach },
  }),
  useLocalTags: () => ({ data: [] }),
  useDocumentTagIds: () => ({ data: [] }),
}));
let mockAuthed = true;
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: mockAuthed }) }));
let mockAi = true;
jest.mock('@/lib/ai/provider', () => ({ aiAvailable: () => mockAi }));

const doc = { id: 'd1', name: 'Scan Nov 4', fileType: 'pdf' } as LocalDocument;

const stored = (raw: object) => ({ extraction: decodeExtraction(raw)!, extractedAt: Date.now() });

describe('DetailsCard', () => {
  beforeEach(() => {
    mockStored = null;
    mockAuthed = true;
    mockAi = true;
    jest.clearAllMocks();
  });

  it('offers detection only when AI can run', () => {
    renderWithQueryClient(<DetailsCard doc={doc} />);
    fireEvent.press(screen.getByText('Detect details'));
    expect(mockExtract).toHaveBeenCalledWith(doc, expect.anything());
  });

  it('renders nothing without a stored result when AI is off', () => {
    mockAi = false;
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(screen.queryByText('Detect details')).toBeNull();
  });

  it('shows stored fields even signed out, without re-detect', () => {
    mockAuthed = false;
    mockStored = stored({ docType: 'receipt', title: 'Big Bazaar', fields: { merchant: 'Big Bazaar', total: 10, currency: 'INR' } });
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(screen.getByText('Receipt')).toBeOnTheScreen();
    expect(screen.getByText('INR 10.00')).toBeOnTheScreen();
    expect(screen.queryByText('Re-detect')).toBeNull();
  });

  it('masks ID numbers until revealed', () => {
    mockStored = stored({ docType: 'id_document', subtype: 'aadhaar', fields: { documentNumber: '1234 5678 9012' } });
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(screen.getByText('•••• •••• 9012')).toBeOnTheScreen();
    expect(screen.queryByText('1234 5678 9012')).toBeNull();
    fireEvent.press(screen.getByLabelText('Show number'));
    expect(screen.getByText('1234 5678 9012')).toBeOnTheScreen();
  });

  it('applies rename and tag suggestions only on tap', async () => {
    mockStored = stored({ docType: 'invoice', title: 'ACME invoice March', fields: {} });
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(mockUpdate).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Rename to “ACME invoice March”'));
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'd1', patch: { name: 'ACME invoice March' } }, expect.anything());
    fireEvent.press(screen.getByText('Tag as Invoice'));
    await screen.findByText('Tag as Invoice');
    expect(mockCreateTag).toHaveBeenCalledWith({ name: 'Invoice' });
    expect(mockAttach).toHaveBeenCalledWith({ documentId: 'd1', tagId: 't-new' });
  });

  it('flags an ID number whose format cannot be right', () => {
    mockStored = stored({ docType: 'id_document', subtype: 'aadhaar', fields: { documentNumber: '2345 6789 0125' } });
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(screen.getByText("This number doesn't match the Aadhaar format — check it against the card")).toBeOnTheScreen();
  });

  it('stays quiet for a well-formed number', () => {
    mockStored = stored({ docType: 'id_document', subtype: 'aadhaar', fields: { documentNumber: '2345 6789 0124' } });
    renderWithQueryClient(<DetailsCard doc={doc} />);
    expect(screen.queryByText(/doesn't match/)).toBeNull();
  });
});
