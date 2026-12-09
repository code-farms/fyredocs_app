/**
 * Pins the exam resizer's SSC options and its result actions: SSC offers
 * both Photo and Signature, and a finished resize shows separate
 * "Save to gallery" and "Share" buttons (no combined "Share or save").
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ExamResizeScreen from '../exam-resize';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ exam: 'ssc' }),
}));
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
jest.mock('@/lib/activity/track', () => ({ trackActivity: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock('@/lib/filePicker', () => ({
  pickImages: jest.fn(async () => [{ uri: 'file:///me.jpg', name: 'me.jpg', size: 1000, mimeType: 'image/jpeg' }]),
  captureImage: jest.fn(async () => []),
}));

const mockResize = jest.fn();
jest.mock('@/lib/examImage', () => ({
  ...jest.requireActual('@/lib/examImage'),
  resizeForExam: (...a: unknown[]) => mockResize(...a),
}));

const mockSave = jest.fn();
const mockShare = jest.fn();
jest.mock('@/lib/download', () => {
  class GallerySaveError extends Error {}
  return {
    GallerySaveError,
    saveImageToGallery: (...a: unknown[]) => mockSave(...a),
    shareLocalFile: (...a: unknown[]) => mockShare(...a),
  };
});

const { toast } = jest.requireMock('@/lib/toast') as { toast: { success: jest.Mock; error: jest.Mock } };
const { GallerySaveError } = jest.requireMock('@/lib/download') as { GallerySaveError: new (m: string) => Error };

const resizePhoto = async () => {
  render(<ExamResizeScreen />);
  fireEvent.press(screen.getByText('Photo'));
  fireEvent.press(screen.getByText('Gallery'));
  const resize = await screen.findByText('Resize to 350 × 450 px');
  fireEvent.press(resize);
  await screen.findByText('Save to gallery');
};

describe('ExamResizeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResize.mockResolvedValue({ uri: 'file:///cache/fyredocs-ssc-photo.jpg', width: 350, height: 450, bytes: 30 * 1024, status: 'ok' });
  });

  it('SSC offers both Photo and Signature', () => {
    render(<ExamResizeScreen />);
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Signature')).toBeTruthy();
  });

  it('shows separate Save and Share after a resize', async () => {
    await resizePhoto();
    expect(screen.getByText('Share')).toBeTruthy();
    expect(screen.queryByText('Share or save')).toBeNull();

    fireEvent.press(screen.getByText('Save to gallery'));
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith('file:///cache/fyredocs-ssc-photo.jpg'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved to gallery'));
    expect(mockShare).not.toHaveBeenCalled();

    fireEvent.press(screen.getByText('Share'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledWith('file:///cache/fyredocs-ssc-photo.jpg'));
  });

  it('shows the permission message when saving is refused', async () => {
    mockSave.mockRejectedValue(new GallerySaveError('Allow photo access in Settings to save to your gallery.'));
    await resizePhoto();
    fireEvent.press(screen.getByText('Save to gallery'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Allow photo access in Settings to save to your gallery.')
    );
  });
});
