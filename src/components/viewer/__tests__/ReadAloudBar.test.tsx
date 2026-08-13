/**
 * Pins the read-aloud transport (Phase 13): the primary control's label
 * follows status (read / pause / resume — a screen reader must hear the
 * actual action), Stop is disabled while idle, every icon-only control is
 * labeled, and a document with no stored text gets the Extract-text CTA.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ReadAloudBar } from '../ReadAloudBar';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/lib/speech', () => ({
  speechPauseSupported: true,
}));
jest.mock('@/components/settings/VoicePickerSheet', () => ({
  VoicePickerSheet: () => null,
}));

const baseProps = {
  docId: 'doc-1',
  hasText: true,
  status: 'idle' as const,
  position: { page: 0, chunk: 0, sentence: 0 },
  sentenceCount: 5,
  rate: '1.0' as const,
  onRateChange: jest.fn(),
  voice: '',
  onVoiceChange: jest.fn(),
  onPlay: jest.fn(),
  onPause: jest.fn(),
  onResume: jest.fn(),
  onStop: jest.fn(),
  onClose: jest.fn(),
};

describe('ReadAloudBar', () => {
  it('idle: play is "Read this page aloud" and Stop is disabled', () => {
    const onPlay = jest.fn();
    render(<ReadAloudBar {...baseProps} onPlay={onPlay} />);
    fireEvent.press(screen.getByRole('button', { name: 'Read this page aloud' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Stop reading' })).toBeDisabled();
  });

  it('speaking: control flips to "Pause reading" and reports the position', () => {
    const onPause = jest.fn();
    render(
      <ReadAloudBar
        {...baseProps}
        status="speaking"
        position={{ page: 2, chunk: 0, sentence: 1 }}
        onPause={onPause}
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Pause reading' }));
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Page 3 · sentence 2 / 5')).toBeOnTheScreen();
  });

  it('paused: control becomes "Resume reading"', () => {
    const onResume = jest.fn();
    render(<ReadAloudBar {...baseProps} status="paused" onResume={onResume} />);
    fireEvent.press(screen.getByRole('button', { name: 'Resume reading' }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it('voice and close controls are labeled and close fires', () => {
    const onClose = jest.fn();
    render(<ReadAloudBar {...baseProps} onClose={onClose} />);
    expect(screen.getByRole('button', { name: 'Reading voice' })).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Close read aloud' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('without stored text, offers the Extract text CTA', () => {
    render(<ReadAloudBar {...baseProps} hasText={false} />);
    expect(screen.getByText(/No text yet/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Extract text' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/library/[id]',
      params: { id: 'doc-1', tab: 'text' },
    });
  });
});
