/**
 * Pins the in-document search bar (Phase 12): the debounced query produces
 * an honest match count from stored text, prev/next/close are labeled
 * icon controls, the toggle chips announce their selected state, and a
 * document with no stored text gets the Extract-text CTA instead of a dead
 * search box.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { ViewerSearchBar } from '../ViewerSearchBar';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// Two pages separated by \f — "fox" appears twice on page 1, once on page 2.
let mockContent: string | null = 'the fox and the other fox\fone more fox here';
jest.mock('@/hooks/useLibrary', () => ({
  useDocumentText: () => ({ data: mockContent === null ? null : { content: mockContent } }),
}));

const renderBar = (over: Partial<React.ComponentProps<typeof ViewerSearchBar>> = {}) =>
  render(
    <ViewerSearchBar docId="doc-1" pageCount={2} onJump={jest.fn()} onClose={jest.fn()} {...over} />,
  );

const drainDebounce = () =>
  act(() => {
    jest.advanceTimersByTime(300);
  });

describe('ViewerSearchBar', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockContent = 'the fox and the other fox\fone more fox here';
    mockPush.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('reports the debounced match count across pages', () => {
    renderBar();
    fireEvent.changeText(screen.getByLabelText('Search in document'), 'fox');
    drainDebounce();
    expect(screen.getByText('3 matches · 1 / 2 pages')).toBeOnTheScreen();
  });

  it('says "No matches" honestly', () => {
    renderBar();
    fireEvent.changeText(screen.getByLabelText('Search in document'), 'zebra');
    drainDebounce();
    expect(screen.getByText('No matches')).toBeOnTheScreen();
  });

  it('announces match navigation to screen readers (Phase 21)', () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    renderBar();
    fireEvent.changeText(screen.getByLabelText('Search in document'), 'fox');
    drainDebounce();
    fireEvent.press(screen.getByRole('button', { name: 'Next match' }));
    expect(announce).toHaveBeenCalledWith('Match page 1 of 2, page 1');
  });

  it('next/previous jump between match pages and are labeled', () => {
    const onJump = jest.fn();
    renderBar({ onJump });
    fireEvent.changeText(screen.getByLabelText('Search in document'), 'fox');
    drainDebounce();
    fireEvent.press(screen.getByRole('button', { name: 'Next match' }));
    expect(onJump).toHaveBeenCalledWith(0);
    fireEvent.press(screen.getByRole('button', { name: 'Next match' }));
    expect(onJump).toHaveBeenLastCalledWith(1);
    fireEvent.press(screen.getByRole('button', { name: 'Previous match' }));
    expect(onJump).toHaveBeenLastCalledWith(0);
  });

  it('the toggle chips announce their selected state', () => {
    renderBar();
    const chip = screen.getByRole('button', { name: 'Match case' });
    expect(chip.props.accessibilityState).toEqual({ selected: false });
    fireEvent.press(chip);
    expect(screen.getByRole('button', { name: 'Match case' }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.getByRole('button', { name: 'Whole word' })).toBeOnTheScreen();
  });

  it('close is a labeled control and fires', () => {
    const onClose = jest.fn();
    renderBar({ onClose });
    fireEvent.press(screen.getByRole('button', { name: 'Close search' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('without stored text, offers the Extract text CTA into the detail Text tab', () => {
    mockContent = null;
    renderBar();
    expect(screen.getByText(/No text yet/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Extract text' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/library/[id]',
      params: { id: 'doc-1', tab: 'text' },
    });
  });
});
