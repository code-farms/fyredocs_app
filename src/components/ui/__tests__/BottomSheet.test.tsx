/**
 * Pins BottomSheet's modal lifecycle: nothing renders while hidden, content
 * (title as heading + children) mounts after the deferred tick when visible
 * flips, the labeled backdrop dismisses via onClose, and dismissable={false}
 * makes backdrop/back inert (programmatic close only).
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { BottomSheet } from '../BottomSheet';

const flushMount = () =>
  act(() => {
    jest.advanceTimersByTime(50);
  });

describe('BottomSheet', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('renders nothing while hidden', () => {
    render(
      <BottomSheet visible={false} onClose={() => {}} title="Hidden sheet">
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    flushMount();
    expect(screen.queryByText('Sheet body')).toBeNull();
  });

  it('mounts title (as heading) and children once visible', () => {
    render(
      <BottomSheet visible onClose={() => {}} title="Choose an action">
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    flushMount();
    expect(screen.getByRole('header', { name: 'Choose an action' })).toBeOnTheScreen();
    expect(screen.getByText('Sheet body')).toBeOnTheScreen();
  });

  it('backdrop tap calls onClose', () => {
    const onClose = jest.fn();
    render(
      <BottomSheet visible onClose={onClose}>
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    flushMount();
    fireEvent.press(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dismissable={false} makes the backdrop inert', () => {
    const onClose = jest.fn();
    render(
      <BottomSheet visible onClose={onClose} dismissable={false}>
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    flushMount();
    fireEvent.press(screen.getByLabelText('Close'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('unmounts and fires onDismissed after visible flips off', () => {
    const onDismissed = jest.fn();
    const { rerender } = render(
      <BottomSheet visible onClose={() => {}} onDismissed={onDismissed}>
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    flushMount();
    expect(screen.getByText('Sheet body')).toBeOnTheScreen();

    rerender(
      <BottomSheet visible={false} onClose={() => {}} onDismissed={onDismissed}>
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('Sheet body')).toBeNull();
    expect(onDismissed).toHaveBeenCalledTimes(1);
  });
});
