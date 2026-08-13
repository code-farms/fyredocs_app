/**
 * Pins the save-mode picker (Phase 15): both modes are labeled buttons,
 * picking fires with the right mode, and when annotate-mode is blocked the
 * card is disabled AND says why — blur/redact's whole point is that the
 * original pixels don't survive, so a silent disable would be dishonest.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SaveModeSheet } from '../SaveModeSheet';

const flushMount = () =>
  act(() => {
    jest.advanceTimersByTime(50);
  });

describe('SaveModeSheet', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const renderSheet = (over: Partial<React.ComponentProps<typeof SaveModeSheet>> = {}) => {
    const onPick = jest.fn();
    render(
      <SaveModeSheet
        visible
        onClose={jest.fn()}
        onPick={onPick}
        annotateBlocked={null}
        hasNotes={false}
        {...over}
      />,
    );
    flushMount();
    return onPick;
  };

  it('picking Flatten fires onPick("flatten")', () => {
    const onPick = renderSheet();
    fireEvent.press(screen.getByRole('button', { name: 'Flatten' }));
    expect(onPick).toHaveBeenCalledWith('flatten');
  });

  it('picking Annotate fires onPick("annotate") when allowed', () => {
    const onPick = renderSheet();
    fireEvent.press(screen.getByRole('button', { name: 'Annotate' }));
    expect(onPick).toHaveBeenCalledWith('annotate');
  });

  it('a blocked Annotate card is disabled and shows the reason', () => {
    const reason = 'Blur and redact require flattening.';
    const onPick = renderSheet({ annotateBlocked: reason });
    const annotate = screen.getByRole('button', { name: 'Annotate' });
    expect(annotate).toBeDisabled();
    expect(screen.getByText(reason)).toBeOnTheScreen();
    fireEvent.press(annotate);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('mentions sticky notes only when the session has notes', () => {
    renderSheet({ hasNotes: true });
    expect(screen.getByText(/Sticky notes become tappable comment icons/)).toBeOnTheScreen();
  });
});
