/**
 * Pins the filter bake so a page can never sit on "Enhancing…" forever:
 * an applyEnhancement on an idle queue (pagesRef not yet committed) must
 * still bake, a hung bake times out to the original, and rapid re-applies
 * keep only the latest result.
 */
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { defaultEnhancement } from '@/lib/scanner/filters';
import { ENHANCE_BAKE_TIMEOUT_MS, ScanSessionProvider, useScanSession } from '../ScanSessionContext';

const mockExport = jest.fn();
let mockUploadCounter = 0;

jest.mock('@/lib/scanner/enhanceEngine', () => ({
  skiaAvailable: true,
  computeAutoParams: jest.fn(async () => null),
  exportFilteredJpeg: (...a: unknown[]) => mockExport(...a),
  makeBlankPageJpeg: jest.fn(async () => null),
}));
jest.mock('@/api/uploadClient', () => ({
  initUpload: jest.fn(async () => ({ uploadId: `up-${++mockUploadCounter}`, partSize: 0, totalParts: 1, parts: [{ partNumber: 1, url: 'u' }] })),
  readFileBlob: jest.fn(async () => ({ size: 10, slice: () => ({}) })),
  putPart: jest.fn(async () => 'etag'),
  completeUpload: jest.fn(async () => undefined),
  refreshPartUrls: jest.fn(),
}));
jest.mock('@/lib/scanner/detect', () => ({ detectEdges: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: {
    manipulate: () => {
      throw new Error('no native');
    },
  },
  SaveFormat: { JPEG: 'jpeg' },
}));
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async () => ({ exists: true, size: 10 })),
  deleteAsync: jest.fn(async () => undefined),
}));
jest.mock('@/lib/preferences', () => ({
  getPreferences: () => ({ autoEnhance: false, defaultFilter: 'auto', cameraQuality: 'high' }),
  captureJpegQuality: () => 0.9,
}));

const wrapper = ({ children }: { children: ReactNode }) => <ScanSessionProvider>{children}</ScanSessionProvider>;

const baked = (name: string) => ({ uri: `file:///${name}.jpg`, width: 10, height: 10, size: 10 });

const setup = async () => {
  const hook = renderHook(() => useScanSession(), { wrapper });
  await act(async () => {
    await hook.result.current.addCapture('file:///a.jpg', { preCropped: true, width: 10, height: 10 });
  });
  await waitFor(() => expect(hook.result.current.pages[0]?.uploadStatus).toBe('uploaded'));
  return hook;
};

describe('ScanSession: enhance bake', () => {
  beforeEach(() => {
    mockExport.mockReset();
    mockUploadCounter = 0;
  });

  it('bakes when applied on an idle queue (no stale-ref supersede)', async () => {
    mockExport.mockResolvedValue(baked('one'));
    const { result } = await setup();

    act(() => result.current.applyEnhancement(result.current.pages[0].id, { ...defaultEnhancement(), filter: 'bw' }));

    await waitFor(() => expect(result.current.pages[0].enhancedUploadStatus).toBe('uploaded'));
    expect(mockExport).toHaveBeenCalledTimes(1);
    expect(result.current.pages[0].enhancedUploadId).toBeTruthy();
  });

  it('keeps only the latest of two rapid applies', async () => {
    mockExport.mockImplementation(async (_id: string, _uri: string, e: { filter: string }) => baked(e.filter));
    const { result } = await setup();
    const id = result.current.pages[0].id;

    act(() => {
      result.current.applyEnhancement(id, { ...defaultEnhancement(), filter: 'bw' });
      result.current.applyEnhancement(id, { ...defaultEnhancement(), filter: 'grayscale' });
    });

    await waitFor(() => expect(result.current.pages[0].enhancedUploadStatus).toBe('uploaded'));
    expect(result.current.pages[0].enhancement?.filter).toBe('grayscale');
    expect(result.current.pages[0].enhancedUri).toBe('file:///grayscale.jpg');
  });

  it('falls back to the original when a bake hangs', async () => {
    const { result } = await setup();
    jest.useFakeTimers();
    try {
      mockExport.mockReturnValue(new Promise(() => {})); // never settles
      act(() => result.current.applyEnhancement(result.current.pages[0].id, { ...defaultEnhancement(), filter: 'bw' }));
      expect(result.current.pages[0].enhancedUploadStatus).toBe('pending');

      await act(async () => {
        await jest.advanceTimersByTimeAsync(ENHANCE_BAKE_TIMEOUT_MS + 1);
      });
      expect(result.current.pages[0].enhancedUploadStatus).toBe('failed');
    } finally {
      jest.useRealTimers();
    }
  });
});
