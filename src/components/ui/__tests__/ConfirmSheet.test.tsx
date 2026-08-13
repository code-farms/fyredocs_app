/**
 * Pins the promise-based confirm() contract: a queued request renders one
 * sheet with labeled Confirm/Cancel buttons, the promise resolves true on
 * confirm and false on cancel/backdrop, and queued requests are strictly
 * sequential — the second sheet appears only after the first resolves.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ConfirmHost, confirm } from '../ConfirmSheet';

/**
 * Drain the pump/mount/exit timers, then flush resolved promises. Two rounds:
 * timers scheduled by effects of the first round's renders (the next queued
 * sheet's deferred mount) land in the second.
 */
const settle = async () => {
  for (let i = 0; i < 2; i++) {
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    await act(async () => {});
  }
};

describe('confirm()', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resolves true when the user confirms', async () => {
    render(<ConfirmHost />);
    let result: boolean | undefined;
    act(() => {
      void confirm({ title: 'Delete permanently?', destructive: true }).then((r) => {
        result = r;
      });
    });
    await settle();
    fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    await settle();
    expect(result).toBe(true);
    expect(screen.queryByText('Delete permanently?')).toBeNull();
  });

  it('resolves false on cancel, with custom labels', async () => {
    render(<ConfirmHost />);
    let result: boolean | undefined;
    act(() => {
      void confirm({ title: 'Discard scan?', confirmLabel: 'Discard', cancelLabel: 'Keep' }).then(
        (r) => {
          result = r;
        },
      );
    });
    await settle();
    fireEvent.press(screen.getByRole('button', { name: 'Keep' }));
    await settle();
    expect(result).toBe(false);
  });

  it('resolves false when the backdrop dismisses the sheet', async () => {
    render(<ConfirmHost />);
    let result: boolean | undefined;
    act(() => {
      void confirm({ title: 'Sure?' }).then((r) => {
        result = r;
      });
    });
    await settle();
    fireEvent.press(screen.getByLabelText('Close'));
    await settle();
    expect(result).toBe(false);
  });

  it('serves queued requests one at a time, in order', async () => {
    render(<ConfirmHost />);
    const results: string[] = [];
    act(() => {
      void confirm({ title: 'First question' }).then((r) => results.push(`first:${r}`));
      void confirm({ title: 'Second question' }).then((r) => results.push(`second:${r}`));
    });
    await settle();
    expect(screen.getByText('First question')).toBeOnTheScreen();
    expect(screen.queryByText('Second question')).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    await settle();
    expect(results).toEqual(['first:true']);
    expect(screen.getByText('Second question')).toBeOnTheScreen();

    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(results).toEqual(['first:true', 'second:false']);
  });
});
