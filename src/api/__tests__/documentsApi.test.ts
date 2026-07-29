/// <reference types="jest" />
/**
 * Pure-logic tests for the document↔job linkage: the download-URL derivation
 * (mirrors the web app's downloadUrlFor) and the job matcher behind
 * findDocumentByJob's retry loop.
 */

import { documentDownloadUrl, matchDocumentByJob, type ApiDocument } from '../documentsApi';

const doc = (overrides: Partial<ApiDocument>): ApiDocument => ({
  id: 'd1',
  name: 'Doc',
  fileSize: 100,
  status: 'ready',
  createdAt: '2026-07-29T00:00:00Z',
  updatedAt: '2026-07-29T00:00:00Z',
  ...overrides,
});

describe('documentDownloadUrl', () => {
  it('builds the job download URL from server-finalized metadata (toolType)', () => {
    const url = documentDownloadUrl(doc({ metadata: { jobId: 'job-123', toolType: 'merge-pdf' } }));
    expect(url).toContain('job-123');
    expect(url).toContain('/download');
  });

  it('accepts history-import metadata (frontend toolId)', () => {
    const url = documentDownloadUrl(doc({ metadata: { jobId: 'job-9', toolId: 'merge' } }));
    expect(url).toContain('job-9');
    expect(url).toContain('/download');
  });

  it('returns null without a jobId — callers must hide the action', () => {
    expect(documentDownloadUrl(doc({ metadata: {} }))).toBeNull();
    expect(documentDownloadUrl(doc({}))).toBeNull();
  });

  it('returns null for an unknown toolType', () => {
    expect(documentDownloadUrl(doc({ metadata: { jobId: 'j', toolType: 'not-a-tool' } }))).toBeNull();
  });
});

describe('matchDocumentByJob', () => {
  it('finds the document whose metadata.jobId matches', () => {
    const docs = [
      doc({ id: 'a', metadata: { jobId: 'j1' } }),
      doc({ id: 'b', metadata: { jobId: 'j2' } }),
      doc({ id: 'c' }),
    ];
    expect(matchDocumentByJob(docs, 'j2')?.id).toBe('b');
    expect(matchDocumentByJob(docs, 'j3')).toBeUndefined();
    expect(matchDocumentByJob([], 'j1')).toBeUndefined();
  });
});
