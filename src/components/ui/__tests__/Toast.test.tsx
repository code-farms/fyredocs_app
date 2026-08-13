/**
 * Pins ToastHost's render contract on top of the (already unit-tested)
 * toastQueue: an enqueued message becomes visible text with the alert role
 * and a polite live region, arrival is announced to screen readers, tap
 * dismisses, and expiry auto-dismisses after the item's duration.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { clearAll, enqueue } from '@/lib/toastQueue';
import { ToastHost } from '../Toast';

describe('ToastHost', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearAll();
  });
  afterEach(() => {
    act(() => clearAll());
    jest.useRealTimers();
  });

  it('renders an enqueued toast with alert role and announces it', () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    render(<ToastHost />);
    act(() => {
      enqueue('success', 'Document saved');
    });
    const toast = screen.getByRole('alert');
    expect(screen.getByText('Document saved')).toBeOnTheScreen();
    expect(toast.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith('Document saved');
  });

  it('renders nothing while the queue is empty', () => {
    render(<ToastHost />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tap dismisses the toast', () => {
    render(<ToastHost />);
    act(() => {
      enqueue('info', 'Tap me away');
    });
    fireEvent.press(screen.getByRole('alert'));
    expect(screen.queryByText('Tap me away')).toBeNull();
  });

  it('auto-dismisses after the item duration', () => {
    render(<ToastHost />);
    act(() => {
      enqueue('error', 'Fleeting failure', 1000);
    });
    expect(screen.getByText('Fleeting failure')).toBeOnTheScreen();
    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(screen.queryByText('Fleeting failure')).toBeNull();
  });
});
