/**
 * Pins single-page text from the viewer (Phase 5): a page with a real text
 * layer is filled with NO upload or job; a scanned page runs ONE ocr job on a
 * one-page slice; results merge at the page's slot keeping the row's source;
 * empty pages and encrypted/oversized PDFs come back as honest outcomes.
 */
import { act, renderHook } from '@testing-library/react-native';

import type { LocalDocument } from '@/lib/library/types';
import { usePageOcr } from '../usePageOcr';

const mockUploadAll = jest.fn(async () => ['up1']);
jest.mock('@/hooks/useFileUpload', () => ({ useFileUpload: () => ({ uploadAll: mockUploadAll, reset: jest.fn() }) }));

let mockJobText = 'scanned words';
const mockCreateJob = jest.fn();
jest.mock('@/hooks/useJob', () => ({
  useJob: (opts: { onComplete: (j: unknown) => void }) => ({
    createJob: (...a: unknown[]) => {
      mockCreateJob(...a);
      opts.onComplete({ result: { extractedText: mockJobText } });
    },
    cancelJob: jest.fn(),
  }),
}));

const mockSetText = jest.fn(async () => undefined);
jest.mock('@/hooks/useLibrary', () => ({ useLibraryMutations: () => ({ setText: { mutateAsync: mockSetText } }) }));

let mockExisting: { content: string; source: string; language?: string } | null = null;
jest.mock('@/lib/library/store', () => ({ getDocumentText: async () => mockExisting }));
jest.mock('@/lib/library/files', () => ({ readBase64File: async () => 'b64', writeTempCacheFile: () => 'file://tmp.pdf' }));

let mockLayer: { text: string } | null = null;
jest.mock('@/lib/pdf/oracle/pageText', () => ({ pageTextFor: async () => mockLayer }));
let mockEncrypted = false;
jest.mock('@/lib/pdf/writer', () => ({
  WRITER_MAX_BYTES: 25 * 1024 * 1024,
  readPdfPageInfo: async () => ({ pageCount: 3, encrypted: mockEncrypted }),
  extractPageRange: jest.fn(async () => new Uint8Array(10)),
}));
jest.mock('@/lib/preferences', () => ({ getPreferences: () => ({ ocrLanguage: 'eng+hin' }) }));

const doc = { id: 'd1', name: 'Scan', fileType: 'pdf', fileSize: 1000, filePath: 'docs/d1.pdf' } as LocalDocument;

const run = async (page: number) => {
  const { result } = renderHook(() => usePageOcr());
  let outcome: string | undefined;
  await act(async () => {
    outcome = await result.current.run(doc, page, 3);
  });
  return outcome;
};

describe('usePageOcr', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExisting = null;
    mockLayer = null;
    mockEncrypted = false;
    mockJobText = 'scanned words';
  });

  it('uses the text layer with no upload or job', async () => {
    mockLayer = { text: 'A real text layer sentence on this page.' };
    expect(await run(1)).toBe('text-layer');
    expect(mockUploadAll).not.toHaveBeenCalled();
    expect(mockCreateJob).not.toHaveBeenCalled();
    expect(mockSetText).toHaveBeenCalledWith(
      expect.objectContaining({ content: '\fA real text layer sentence on this page.\f', source: 'text-layer' }),
    );
  });

  it('OCRs a scanned page as one job in the Settings language and keeps the row source', async () => {
    mockExisting = { content: 'one\f\fthree', source: 'edited' };
    expect(await run(1)).toBe('ocr');
    expect(mockCreateJob).toHaveBeenCalledWith('ocr', ['up1'], { language: 'eng+hin' });
    expect(mockSetText).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'one\fscanned words\fthree', source: 'edited', language: 'eng+hin' }),
    );
  });

  it('reports an empty page without storing anything', async () => {
    mockJobText = '   ';
    expect(await run(0)).toBe('empty');
    expect(mockSetText).not.toHaveBeenCalled();
  });

  it('refuses encrypted, out-of-range and non-PDF documents', async () => {
    mockEncrypted = true;
    expect(await run(0)).toBe('unsupported');
    mockEncrypted = false;
    expect(await run(9)).toBe('unsupported');
    const { result } = renderHook(() => usePageOcr());
    let out: string | undefined;
    await act(async () => {
      out = await result.current.run({ ...doc, fileType: 'jpg' }, 0, 1);
    });
    expect(out).toBe('unsupported');
  });
});
