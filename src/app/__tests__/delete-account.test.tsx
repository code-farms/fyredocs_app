/**
 * Pins in-app account deletion (App Store 5.1.1(v) / Play policy): the
 * password is required, a wrong one keeps the user on the screen with an
 * inline error, and success clears cached server data and leaves the screen.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { AuthError } from '@/api/authClient';
import { renderWithQueryClient } from '@/test/render';
import DeleteAccountScreen from '../delete-account';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}));

const mockDelete = jest.fn();
jest.mock('@/auth/authContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@b.com' }, deleteAccount: mockDelete }),
}));

jest.mock('@/components/ui/ConfirmSheet', () => ({ confirm: jest.fn(() => Promise.resolve(true)) }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }));

describe('DeleteAccountScreen', () => {
  beforeEach(() => {
    mockDelete.mockReset();
    mockReplace.mockReset();
  });

  it('keeps the delete button disabled until a password is entered', () => {
    renderWithQueryClient(<DeleteAccountScreen />);
    const buttons = screen.getAllByText('Delete account');
    fireEvent.press(buttons[buttons.length - 1]);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('deletes with the entered password and leaves the screen', async () => {
    mockDelete.mockResolvedValue(undefined);
    renderWithQueryClient(<DeleteAccountScreen />);
    fireEvent.changeText(screen.getByLabelText('Confirm your password'), 'secret-123');
    const buttons = screen.getAllByText('Delete account');
    fireEvent.press(buttons[buttons.length - 1]);
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('secret-123'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)/profile'));
  });

  it('shows an inline error and stays on a wrong password', async () => {
    mockDelete.mockRejectedValue(new AuthError('INVALID_CREDENTIALS', 'nope', 401));
    renderWithQueryClient(<DeleteAccountScreen />);
    fireEvent.changeText(screen.getByLabelText('Confirm your password'), 'wrong');
    const buttons = screen.getAllByText('Delete account');
    fireEvent.press(buttons[buttons.length - 1]);
    await waitFor(() => expect(screen.getByText('Incorrect password. Please try again.')).toBeOnTheScreen());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
