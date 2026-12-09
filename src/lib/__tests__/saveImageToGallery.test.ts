/**
 * Pins the gallery save used by the exam resizer: write-only permission
 * for photos only, a user-facing error when access is denied, and the file
 * handed to MediaLibrary as is.
 */
import { GallerySaveError, saveImageToGallery } from '../download';

const mockRequest = jest.fn();
const mockCreate = jest.fn();
jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: (...a: unknown[]) => mockRequest(...a),
  Asset: { create: (...a: unknown[]) => mockCreate(...a) },
}));
jest.mock('@/lib/library/store', () => ({ recordActivity: jest.fn() }));

describe('saveImageToGallery', () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockCreate.mockReset();
  });

  it('asks for write-only photo access and saves the file', async () => {
    mockRequest.mockResolvedValue({ granted: true });
    mockCreate.mockResolvedValue({ id: 'a1' });
    await saveImageToGallery('file:///cache/fyredocs-ssc-photo.jpg');
    expect(mockRequest).toHaveBeenCalledWith(true, ['photo']);
    expect(mockCreate).toHaveBeenCalledWith('file:///cache/fyredocs-ssc-photo.jpg');
  });

  it('throws a readable error and saves nothing when access is denied', async () => {
    mockRequest.mockResolvedValue({ granted: false });
    const err = await saveImageToGallery('file:///x.jpg').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GallerySaveError);
    expect((err as Error).message).toMatch(/Allow photo access in Settings/);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
