/**
 * Pins the duplicate notice (Phase 23 §3): exact matches say "Same file",
 * text-only matches say "re-scan", Open navigates, dismiss hides, and no
 * match renders nothing.
 */
import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithQueryClient } from '@/test/render';
import { DuplicateNotice } from '../DuplicateNotice';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
let mockData: { exact: { id: string; name: string }[]; near: { id: string; name: string }[] } | undefined;
jest.mock('@/hooks/useDuplicates', () => ({ useDuplicates: () => ({ data: mockData }) }));

describe('DuplicateNotice', () => {
  beforeEach(() => mockPush.mockClear());

  it('names an exact duplicate and opens it', () => {
    mockData = { exact: [{ id: 'a', name: 'Lease.pdf' }], near: [{ id: 'b', name: 'Lease scan' }] };
    renderWithQueryClient(<DuplicateNotice docId="d1" />);
    expect(screen.getByText(/Same file as/)).toBeOnTheScreen();
    expect(screen.getByText(/and 1 more/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Open'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/library/[id]', params: { id: 'a' } });
  });

  it('calls a text-only match a re-scan', () => {
    mockData = { exact: [], near: [{ id: 'b', name: 'Lease scan' }] };
    renderWithQueryClient(<DuplicateNotice docId="d1" />);
    expect(screen.getByText(/Looks like a re-scan of/)).toBeOnTheScreen();
  });

  it('dismisses, and renders nothing without matches', () => {
    mockData = { exact: [{ id: 'a', name: 'X' }], near: [] };
    const { unmount } = renderWithQueryClient(<DuplicateNotice docId="d1" />);
    fireEvent.press(screen.getByLabelText('Dismiss duplicate notice'));
    expect(screen.queryByText(/Same file as/)).toBeNull();
    unmount();
    mockData = { exact: [], near: [] };
    renderWithQueryClient(<DuplicateNotice docId="d1" />);
    expect(screen.queryByText('Open')).toBeNull();
  });
});
