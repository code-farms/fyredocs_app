/**
 * Pins the over-limit OCR runner: parts run ONE AT A TIME (one active job per
 * user), merge mode joins the OCR'd parts into one library PDF with
 * page-aligned text, separate mode saves one document per part, and a failed
 * part resumes from that part instead of starting over.
 */
import { act, renderHook } from '@testing-library/react-native';

import { useOcrParts } from '../useOcrParts';

const mockUploadAll = jest.fn(async (files: { name: string }[]) => [`up:${files[0].name}`]);
jest.mock('@/hooks/useFileUpload', () => ({ useFileUpload: () => ({ uploadAll: mockUploadAll, reset: jest.fn() }) }));

let mockFailOn: string | null = null;
const mockCreateJob = jest.fn();
jest.mock('@/hooks/useJob', () => ({
  useJob: (opts: { onComplete: (j: unknown) => void; onError: (m: string) => void }) => ({
    createJob: (tool: string, ids: string[], options: unknown) => {
      mockCreateJob(tool, ids, options);
      if (mockFailOn && ids[0].includes(mockFailOn)) {
        opts.onError('The job failed to complete — try again.');
        return;
      }
      opts.onComplete({
        id: `job:${ids[0]}`,
        result: { downloadUrl: `https://x/${ids[0]}`, fileName: 'out.pdf', fileSize: 1, extractedText: `text ${ids[0]}` },
      });
    },
    cancelJob: jest.fn(),
  }),
}));

jest.mock('@/lib/download', () => ({ downloadToCache: jest.fn(async (url: string) => `file://cache/${url.slice(-12)}`) }));
jest.mock('@/lib/library/files', () => ({
  readBase64Uri: jest.fn(async (uri: string) => `b64:${uri}`),
  writeTempCacheFile: () => 'file://tmp.pdf',
}));
const mockSavePdf = jest.fn(async (name: string) => ({ id: `doc:${name}` }));
const mockSaveJob = jest.fn(async (_r: unknown, name: string) => ({ id: `doc:${name}` }));
jest.mock('@/lib/library/importers', () => ({
  savePdfToLibrary: (name: string) => mockSavePdf(name),
  saveJobResultToLibrary: (r: unknown, name: string) => mockSaveJob(r, name),
}));
const mockSetText = jest.fn(async () => undefined);
jest.mock('@/lib/library/store', () => ({ setDocumentText: (...a: unknown[]) => mockSetText(...(a as [])) }));
const mockExtract = jest.fn(async () => new Uint8Array(4));
const mockMerge = jest.fn(async () => new Uint8Array(8));
jest.mock('@/lib/pdf/writer', () => ({
  extractPageRange: (...a: unknown[]) => mockExtract(...(a as [])),
  mergePdfBytes: (...a: unknown[]) => mockMerge(...(a as [])),
}));

const parts = [
  { from: 1, to: 9 },
  { from: 10, to: 18 },
  { from: 19, to: 25 },
];
const plan = (merge: boolean) => ({ base64: 'src', stem: 'Rent', parts, merge, options: { language: 'eng' } as never });

describe('useOcrParts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFailOn = null;
  });

  it('runs every part in order and merges into one PDF with joined text', async () => {
    const { result } = renderHook(() => useOcrParts());
    let docs: unknown;
    await act(async () => {
      docs = await result.current.start(plan(true));
    });
    expect(mockExtract.mock.calls).toEqual([
      ['src', 0, 9],
      ['src', 9, 18],
      ['src', 18, 25],
    ]);
    expect(mockCreateJob.mock.calls.map((c) => c[1][0])).toEqual([
      'up:Rent (part 1 of 3).pdf',
      'up:Rent (part 2 of 3).pdf',
      'up:Rent (part 3 of 3).pdf',
    ]);
    expect(mockMerge).toHaveBeenCalledTimes(1);
    expect(mockSavePdf).toHaveBeenCalledWith('Rent (OCR)');
    expect(docs).toEqual([{ id: 'doc:Rent (OCR)' }]);
    expect(mockSetText).toHaveBeenCalledWith(
      'doc:Rent (OCR)',
      'text up:Rent (part 1 of 3).pdf\ftext up:Rent (part 2 of 3).pdf\ftext up:Rent (part 3 of 3).pdf',
      'ocr',
      'eng'
    );
  });

  it('separate mode saves one document per part', async () => {
    const { result } = renderHook(() => useOcrParts());
    let docs: unknown;
    await act(async () => {
      docs = await result.current.start(plan(false));
    });
    expect(mockMerge).not.toHaveBeenCalled();
    expect(docs).toEqual([
      { id: 'doc:Rent (part 1 of 3)' },
      { id: 'doc:Rent (part 2 of 3)' },
      { id: 'doc:Rent (part 3 of 3)' },
    ]);
  });

  it('a failed part resumes from that part', async () => {
    mockFailOn = 'part 2';
    const { result } = renderHook(() => useOcrParts());
    await act(async () => {
      await expect(result.current.start(plan(true))).rejects.toThrow('Part 2 of 3 failed');
    });
    mockFailOn = null;
    mockCreateJob.mockClear();
    await act(async () => {
      await result.current.resume();
    });
    expect(mockCreateJob.mock.calls.map((c) => c[1][0])).toEqual([
      'up:Rent (part 2 of 3).pdf',
      'up:Rent (part 3 of 3).pdf',
    ]);
    expect(mockSavePdf).toHaveBeenCalledWith('Rent (OCR)');
  });
});
