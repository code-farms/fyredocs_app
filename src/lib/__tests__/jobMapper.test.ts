/**
 * Pins the OCR metadata passthrough: completed jobs surface
 * metadata.extractedText / textTruncated on the result (Phase 5 sidecar).
 */

import { mapApiJob } from '../jobMapper';

const base = {
  id: 'job-1',
  status: 'completed',
  progress: 100,
  fileName: 'scan.pdf',
  outputFileName: 'scan.pdf',
  fileSize: 1000,
  createdAt: '2026-07-31T00:00:00Z',
  updatedAt: '2026-07-31T00:01:00Z',
  completedAt: '2026-07-31T00:01:00Z',
  expiresAt: '2026-08-01T00:00:00Z',
};

describe('mapApiJob OCR metadata', () => {
  it('surfaces extractedText and textTruncated on the completed result', () => {
    const job = mapApiJob(
      { ...base, metadata: { extractedText: 'page one\fpage two', textTruncated: true, language: 'eng' } },
      'ocr',
      ['u1'],
      { language: 'eng' }
    );
    expect(job.result?.extractedText).toBe('page one\fpage two');
    expect(job.result?.textTruncated).toBe(true);
  });

  it('omits the fields when metadata has no text (or is absent)', () => {
    const withoutText = mapApiJob({ ...base, metadata: { language: 'eng' } }, 'ocr', ['u1'], {
      language: 'eng',
    });
    expect(withoutText.result?.extractedText).toBeUndefined();
    expect(withoutText.result?.textTruncated).toBeUndefined();

    const noMetadata = mapApiJob(base, 'compress', ['u1'], { quality: 'medium' });
    expect(noMetadata.result?.extractedText).toBeUndefined();

    // Empty string and wrong types must not leak through.
    const emptyText = mapApiJob(
      { ...base, metadata: { extractedText: '', textTruncated: 'yes' } },
      'ocr',
      ['u1'],
      { language: 'eng' }
    );
    expect(emptyText.result?.extractedText).toBeUndefined();
    expect(emptyText.result?.textTruncated).toBeUndefined();
  });

  it('keeps the fields off non-completed jobs', () => {
    const processing = mapApiJob(
      { ...base, status: 'processing', progress: 50, metadata: { extractedText: 'early' } },
      'ocr',
      ['u1'],
      { language: 'eng' }
    );
    expect(processing.result).toBeUndefined();
  });
});

describe('mapApiJob scan warnings (Phase 23 §4)', () => {
  it('keeps well-formed warnings and drops malformed ones', () => {
    const job = mapApiJob(
      { ...base, metadata: { warnings: [{ page: 2, code: 'glare' }, { page: 'x', code: 'glare' }, null] } },
      'scan-to-pdf',
      ['u1'],
      {},
    );
    expect(job.result?.warnings).toEqual([{ page: 2, code: 'glare' }]);
  });

  it('omits the field when there are none', () => {
    expect(mapApiJob(base, 'scan-to-pdf', ['u1'], {}).result?.warnings).toBeUndefined();
  });
});

describe('mapApiJob cancelled jobs', () => {
  it('maps the server cancelled status to a failed job with CANCELLED', () => {
    const job = mapApiJob({ id: 'j1', status: 'cancelled', failureReason: 'Cancelled by user' } as never, 'ocr', [], {} as never);
    expect(job.state).toBe('failed');
    expect(job.error?.code).toBe('CANCELLED');
  });
});
