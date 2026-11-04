/// <reference types="jest" />
import { ExtractionError, requestExtraction } from '../extractRun';

// jest.mock calls are hoisted above the import by babel-jest.
const mockPost = jest.fn();
jest.mock('@/api/aiApi', () => ({ postExtract: (b: unknown) => mockPost(b) }));
jest.mock('@/lib/library/store', () => ({ upsertExtractionRow: jest.fn(async () => undefined) }));
jest.mock('@/lib/backup', () => ({ pushExtractionIfSynced: jest.fn(async () => undefined) }));
jest.mock('@/lib/library/files', () => ({ toAbsoluteUri: (p: string) => p }));
jest.mock('@/lib/pdf/imageInput', () => ({ imageDataUrlForAi: jest.fn(), AI_IMAGE_MAX_EDGE: 1600 }));
jest.mock('@/lib/pdf/raster', () => ({ pdfRasterAvailable: false }));


describe('requestExtraction', () => {
  beforeEach(() => mockPost.mockReset());

  it('sends page-tagged text and images and decodes the reply', async () => {
    mockPost.mockResolvedValue({ docType: 'receipt', title: 'T', fields: {}, tables: [] });
    const r = await requestExtraction('one\ftwo', ['data:image/jpeg;base64,AA']);
    expect(mockPost).toHaveBeenCalledWith({
      pages: [
        { index: 0, text: 'one' },
        { index: 1, text: 'two' },
      ],
      images: ['data:image/jpeg;base64,AA'],
    });
    expect(r.docType).toBe('receipt');
  });

  it('sends at most the page budget', async () => {
    mockPost.mockResolvedValue({ docType: 'other' });
    await requestExtraction(Array.from({ length: 80 }, (_, i) => `p${i}`).join('\f'), []);
    expect(mockPost.mock.calls[0][0].pages).toHaveLength(50);
  });

  it('refuses a document with nothing to read', async () => {
    await expect(requestExtraction('  \f ', [])).rejects.toBeInstanceOf(ExtractionError);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('treats an undecodable reply as unavailable', async () => {
    mockPost.mockResolvedValue('nonsense');
    await expect(requestExtraction('x', [])).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });
});

describe('saveExtraction', () => {
  it('stores locally, then pushes to the server copy in the background', async () => {
    const { saveExtraction } = jest.requireActual('../extractRun') as typeof import('../extractRun');
    const upsert = jest.requireMock('@/lib/library/store').upsertExtractionRow as jest.Mock;
    const push = jest.requireMock('@/lib/backup').pushExtractionIfSynced as jest.Mock;
    await saveExtraction('doc-1', { docType: 'receipt', confidence: 1, title: 'T', fields: {}, tables: [] } as never);
    expect(upsert).toHaveBeenCalledWith('doc-1', 'receipt', expect.any(String));
    expect(push).toHaveBeenCalledWith('doc-1');
  });
});
