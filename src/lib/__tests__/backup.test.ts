/// <reference types="jest" />
/**
 * Pins what a backup sends beyond the bytes (web roadmap D3): the saved
 * extraction (docType only for ID documents) and the text SimHash, the
 * fallback when the server rejects those bonus fields, and the post-
 * extraction push for documents that already have a server copy.
 */
import { ApiHttpError } from '@/api/client';
import { encodeExtractionBlob, decodeExtraction } from '@/lib/ai/extraction';
import { aiFieldsFor, backupDocument, pushExtractionIfSynced } from '../backup';
import type { LocalDocument } from '@/lib/library/types';

const mockApi = {
  createDocument: jest.fn(),
  updateDocument: jest.fn(async () => ({})),
  saveDocumentExtraction: jest.fn(async () => undefined),
};
jest.mock('@/api/documentsApi', () => ({
  createDocument: (...a: unknown[]) => mockApi.createDocument(...a),
  updateDocument: (...a: unknown[]) => (mockApi.updateDocument as jest.Mock)(...a),
  saveDocumentExtraction: (...a: unknown[]) => (mockApi.saveDocumentExtraction as jest.Mock)(...a),
}));
jest.mock('@/api/backupApi', () => ({
  registerBackup: async () => ({ storageKey: 'backups/u/1/a.pdf', contentType: 'application/pdf', fileSize: 10 }),
}));
const mockStore = {
  getExtractionRow: jest.fn(),
  getDocumentText: jest.fn(),
  getDocument: jest.fn(),
  updateServerLink: jest.fn(async () => undefined),
  markSynced: jest.fn(async () => undefined),
};
jest.mock('@/lib/library/store', () => ({
  getExtractionRow: (...a: unknown[]) => mockStore.getExtractionRow(...a),
  getDocumentText: (...a: unknown[]) => mockStore.getDocumentText(...a),
  getDocument: (...a: unknown[]) => mockStore.getDocument(...a),
  updateServerLink: (...a: unknown[]) => (mockStore.updateServerLink as jest.Mock)(...a),
  markSynced: (...a: unknown[]) => (mockStore.markSynced as jest.Mock)(...a),
}));
jest.mock('@/lib/library/files', () => ({ toAbsoluteUri: (p: string) => p }));

const receipt = decodeExtraction({ docType: 'receipt', confidence: 0.9, title: 'Cafe', fields: { total: 240, currency: 'INR' }, tables: [] })!;
const aadhaar = decodeExtraction({ docType: 'id_document', subtype: 'aadhaar', confidence: 0.9, title: 'ID', fields: { documentNumber: '1234 5678 9012' }, tables: [] })!;
const longText = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
const row = (e: typeof receipt) => ({ docType: e.docType, data: encodeExtractionBlob(e), extractedAt: 1 });

const doc = (over: Partial<LocalDocument> = {}): LocalDocument =>
  ({ id: 'local-1', name: 'Cafe', fileType: 'pdf', fileSize: 10, filePath: 'docs/a.pdf', mimeType: 'application/pdf', ...over }) as LocalDocument;
const upload = async () => ['upload-1'];

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockClear());
  Object.values(mockStore).forEach((f) => f.mockReset());
  mockStore.updateServerLink.mockResolvedValue(undefined);
  mockStore.markSynced.mockResolvedValue(undefined);
  mockApi.createDocument.mockResolvedValue({ id: 'srv-1' });
});

describe('aiFieldsFor', () => {
  it('sends the extraction and a fingerprint', () => {
    const f = aiFieldsFor(row(receipt), longText);
    expect(f.docType).toBe('receipt');
    expect(f.extraction?.fields).toEqual({ total: 240, currency: 'INR' });
    expect(f.simhash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('keeps ID details on the device', () => {
    expect(aiFieldsFor(row(aadhaar), null)).toEqual({ docType: 'id_document' });
  });

  it('sends nothing for missing, corrupt or too-short input', () => {
    expect(aiFieldsFor(null, 'short text')).toEqual({});
    expect(aiFieldsFor({ docType: 'receipt', data: '{bad' }, null)).toEqual({});
  });
});

describe('backupDocument', () => {
  it('creates the server document with the AI fields', async () => {
    mockStore.getExtractionRow.mockResolvedValue(row(receipt));
    mockStore.getDocumentText.mockResolvedValue({ content: longText });
    await expect(backupDocument(doc(), upload)).resolves.toBe('srv-1');
    expect(mockApi.createDocument).toHaveBeenCalledWith(
      expect.objectContaining({ storagePath: 'backups/u/1/a.pdf', docType: 'receipt', simhash: expect.any(String), extraction: expect.any(Object) })
    );
  });

  it('still backs up the bytes when the server rejects the AI fields', async () => {
    mockStore.getExtractionRow.mockResolvedValue(row(receipt));
    mockStore.getDocumentText.mockResolvedValue(null);
    mockApi.createDocument.mockRejectedValueOnce(new ApiHttpError('extraction is too large', 400, 'INVALID_INPUT'));
    await expect(backupDocument(doc(), upload)).resolves.toBe('srv-1');
    expect(mockApi.createDocument).toHaveBeenCalledTimes(2);
    expect(mockApi.createDocument.mock.calls[1][0]).not.toHaveProperty('docType');
  });

  it('does not mask other failures', async () => {
    mockStore.getExtractionRow.mockResolvedValue(row(receipt));
    mockStore.getDocumentText.mockResolvedValue(null);
    mockApi.createDocument.mockRejectedValueOnce(new ApiHttpError('down', 503));
    await expect(backupDocument(doc(), upload)).rejects.toThrow('down');
  });

  it('re-syncs name and AI fields on an existing server twin', async () => {
    mockStore.getExtractionRow.mockResolvedValue(row(receipt));
    mockStore.getDocumentText.mockResolvedValue({ content: longText });
    mockApi.saveDocumentExtraction.mockRejectedValueOnce(new Error('offline'));
    await expect(backupDocument(doc({ serverId: 'srv-9', orgId: 'o1' }), upload)).resolves.toBe('srv-9');
    expect(mockApi.updateDocument).toHaveBeenCalledWith('srv-9', { name: 'Cafe' }, 'o1');
    expect(mockApi.saveDocumentExtraction).toHaveBeenCalledWith('srv-9', 'receipt', expect.any(Object), 'o1');
    expect(mockStore.markSynced).toHaveBeenCalledWith('local-1');
  });
});

describe('pushExtractionIfSynced', () => {
  it('does nothing before the first backup', async () => {
    mockStore.getDocument.mockResolvedValue(doc());
    await pushExtractionIfSynced('local-1');
    expect(mockApi.saveDocumentExtraction).not.toHaveBeenCalled();
  });

  it('pushes details and fingerprint to the server copy, never throwing', async () => {
    mockStore.getDocument.mockResolvedValue(doc({ serverId: 'srv-2' }));
    mockStore.getExtractionRow.mockResolvedValue(row(aadhaar));
    mockStore.getDocumentText.mockResolvedValue({ content: longText });
    await pushExtractionIfSynced('local-1');
    expect(mockApi.saveDocumentExtraction).toHaveBeenCalledWith('srv-2', 'id_document', undefined, undefined);
    expect(mockApi.updateDocument).toHaveBeenCalledWith('srv-2', { simhash: expect.any(String) }, undefined);

    mockStore.getDocument.mockRejectedValue(new Error('db'));
    await expect(pushExtractionIfSynced('local-1')).resolves.toBeUndefined();
  });
});
