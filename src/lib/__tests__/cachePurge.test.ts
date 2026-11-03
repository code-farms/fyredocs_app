/**
 * Pins the secure-temp sweep decisions (Phase 16): which filename patterns
 * sweep in which context at which age. The executor is thin FS glue; the
 * decisions here are the whole safety argument — live scan/annotate
 * sessions must survive a background sweep, in-flight downloads must never
 * be raced, and unknown files are never touched.
 */

import { isRasterStray, shouldSweep, shouldSweepThumb } from '../cachePurge';
import { aiExportName } from '../ai/exportActions';
import { subsetCacheName } from '../library/pageSubset';

const HOUR = 60 * 60 * 1000;

describe('shouldSweep', () => {
  const KNOWN = [
    'annotate_doc1_p001.png',
    'annotated_doc1_0_1754890000000.jpg',
    'enhanced_page-3_1754890000000.jpg',
    'blank_1754890000000.jpg',
    'image-to-pdf-1754890000000.pdf',
    'extract-chunk-1754890000000.pdf',
    'pages-1754890000000-Report.pdf',
    'Report.annotations.xfdf',
    'Report.annotations.json',
    '1754890000000_result.pdf',
    'ai-export-1754890000000-Asha-Rao.vcf',
  ];

  it('boot sweeps known patterns at any age', () => {
    for (const name of KNOWN) {
      expect(shouldSweep(name, 0, 'boot')).toBe(true);
    }
  });

  it('background spares known patterns younger than 12h, sweeps older', () => {
    for (const name of KNOWN) {
      expect(shouldSweep(name, 11 * HOUR, 'background')).toBe(false);
      expect(shouldSweep(name, 13 * HOUR, 'background')).toBe(true);
    }
  });

  it('libdl_ staging files need 1h of age in BOTH contexts (in-flight downloads)', () => {
    expect(shouldSweep('libdl_1754890000000', 0, 'boot')).toBe(false);
    expect(shouldSweep('libdl_1754890000000', 30 * 60 * 1000, 'boot')).toBe(false);
    expect(shouldSweep('libdl_1754890000000', 2 * HOUR, 'boot')).toBe(true);
    expect(shouldSweep('libdl_1754890000000', 30 * 60 * 1000, 'background')).toBe(false);
    expect(shouldSweep('libdl_1754890000000', 2 * HOUR, 'background')).toBe(true);
  });

  it('never sweeps unknown names, at any age, in any context', () => {
    const UNKNOWN = [
      'somefile.pdf',
      'IMG_1234.jpg', // picker copy
      'ImageManipulator', // the subdir is handled separately, never as a name
      'document.pdf',
      '123_short-epoch.pdf', // 3 digits — not a downloadToCache prefix
      'annotations.json', // no ".annotations." infix
      'my-pages-notes.pdf', // "pages-" must be a PREFIX, not an infix
      'pages-123-short.pdf', // 3 digits — not a subset stamp
    ];
    for (const name of UNKNOWN) {
      expect(shouldSweep(name, 1000 * HOUR, 'boot')).toBe(false);
      expect(shouldSweep(name, 1000 * HOUR, 'background')).toBe(false);
    }
  });

  // AI exports carry contacts and spending: whatever aiExportName really
  // builds must be swept, for every stem and extension.
  it('sweeps whatever aiExportName really produces', () => {
    for (const stem of ['Asha Rao', 'Q4 / receipts', 'ünïcode ✱', '']) {
      for (const ext of ['vcf', 'csv'] as const) {
        expect(shouldSweep(aiExportName(stem, ext, 1754890000000), 0, 'boot')).toBe(true);
      }
    }
  });

  // Cross-module pin: page subsets are real document content (often the exact
  // pages someone considered sensitive), so the name the builder ACTUALLY
  // produces must match a sweep pattern — not a hand-typed lookalike.
  it('sweeps whatever subsetCacheName really produces', () => {
    for (const docName of ['Report', 'Q4 / Payroll.pdf', 'ünïcode ✱ name', '']) {
      const name = subsetCacheName(docName, 1754890000000);
      expect(shouldSweep(name, 0, 'boot')).toBe(true);
      expect(shouldSweep(name, 11 * HOUR, 'background')).toBe(false);
      expect(shouldSweep(name, 13 * HOUR, 'background')).toBe(true);
      // Never a path separator — the cache write would land in a missing dir.
      expect(name).not.toContain('/');
    }
  });

  it('treats unknown mtimes (Infinity age) as sweepable for known patterns', () => {
    expect(shouldSweep('annotated_x_0_1.jpg', Number.POSITIVE_INFINITY, 'background')).toBe(true);
    expect(shouldSweep('libdl_1', Number.POSITIVE_INFINITY, 'boot')).toBe(true);
  });
});

describe('shouldSweepThumb', () => {
  it('ages thumbnails out at 7 days, keeps them before', () => {
    const DAY = 24 * HOUR;
    expect(shouldSweepThumb(6 * DAY)).toBe(false);
    expect(shouldSweepThumb(8 * DAY)).toBe(true);
    expect(shouldSweepThumb(Number.POSITIVE_INFINITY)).toBe(true);
  });
});

describe('isRasterStray', () => {
  it('accepts bare uuid.png (the native renderer’s output)', () => {
    expect(isRasterStray('a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d.png')).toBe(true);
    expect(isRasterStray('A1B2C3D4-E5F6-4A7B-8C9D-0E1F2A3B4C5D.PNG'.toLowerCase())).toBe(true);
  });

  it('rejects everything else at the Documents root', () => {
    expect(isRasterStray('library')).toBe(false);
    expect(isRasterStray('foo.png')).toBe(false);
    expect(isRasterStray('a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d.jpg')).toBe(false);
    expect(isRasterStray('a1b2c3d4e5f64a7b8c9d0e1f2a3b4c5d.png')).toBe(false); // no dashes
  });
});
