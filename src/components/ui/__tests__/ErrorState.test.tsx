/**
 * Pins ErrorState's contract (Phase 19: a failed request must not look like
 * an empty list): title + message render as text, and the retry affordance
 * appears exactly when a handler is supplied — a labeled button that fires.
 * Also exercises Button (and its expo-linear-gradient path) under RNTL.
 */
import { render, screen, userEvent } from '@testing-library/react-native';
import { ErrorState } from '../ErrorState';

describe('ErrorState', () => {
  it('renders default title as a heading', () => {
    render(<ErrorState />);
    expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeOnTheScreen();
  });

  it('renders a custom title and message', () => {
    render(<ErrorState title="Could not open PDF" message="The file looks truncated." />);
    expect(screen.getByRole('header', { name: 'Could not open PDF' })).toBeOnTheScreen();
    expect(screen.getByText('The file looks truncated.')).toBeOnTheScreen();
  });

  it('shows Try again only with an onRetry, and it fires', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();
    render(<ErrorState onRetry={onRetry} />);
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders no button without an onRetry', () => {
    render(<ErrorState />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
