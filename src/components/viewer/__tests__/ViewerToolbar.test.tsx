/**
 * Pins the viewer header chrome (Phase 11, extracted in Phase 20): every
 * control is a labeled button wired to its handler, the bookmark control's
 * label tells the truth about its next action, gated controls (page pill,
 * search, read-aloud, share, details) only exist when their props allow,
 * and long-press on the bookmark opens the bookmarks sheet.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ViewerToolbar, type ViewerToolbarProps } from '../ViewerToolbar';

const baseProps: ViewerToolbarProps = {
  title: 'Lease agreement.pdf',
  currentPage: 2,
  pageCount: 10,
  onBack: jest.fn(),
  onJumpToPage: jest.fn(),
  hasDoc: true,
  onToggleSearch: jest.fn(),
  readAloudEnabled: true,
  ttsActive: false,
  onToggleReadAloud: jest.fn(),
  bookmarked: false,
  onToggleBookmark: jest.fn(),
  onOpenBookmarks: jest.fn(),
  canShare: true,
  onShare: jest.fn(),
  onOpenDetails: jest.fn(),
  onOpenSettings: jest.fn(),
};

describe('ViewerToolbar', () => {
  it('renders the title and every control labeled, wired to its handler', () => {
    const handlers = {
      onBack: jest.fn(),
      onToggleSearch: jest.fn(),
      onToggleReadAloud: jest.fn(),
      onShare: jest.fn(),
      onOpenDetails: jest.fn(),
      onOpenSettings: jest.fn(),
    };
    render(<ViewerToolbar {...baseProps} {...handlers} />);
    expect(screen.getByText('Lease agreement.pdf')).toBeOnTheScreen();
    const wiring: [string, jest.Mock][] = [
      ['Back', handlers.onBack],
      ['Search in document', handlers.onToggleSearch],
      ['Read aloud', handlers.onToggleReadAloud],
      ['Share or print pages', handlers.onShare],
      ['Document details', handlers.onOpenDetails],
      ['Viewer settings', handlers.onOpenSettings],
    ];
    for (const [label, handler] of wiring) {
      fireEvent.press(screen.getByRole('button', { name: label }));
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it('the page pill shows 1-based position and opens jump-to-page', () => {
    const onJumpToPage = jest.fn();
    render(<ViewerToolbar {...baseProps} onJumpToPage={onJumpToPage} />);
    const pill = screen.getByRole('button', { name: 'Jump to page' });
    expect(screen.getByText('3 / 10')).toBeOnTheScreen();
    fireEvent.press(pill);
    expect(onJumpToPage).toHaveBeenCalledTimes(1);
  });

  it('single-page documents get no page pill', () => {
    render(<ViewerToolbar {...baseProps} pageCount={1} />);
    expect(screen.queryByRole('button', { name: 'Jump to page' })).toBeNull();
  });

  it('bookmark label states the next action; long-press opens the sheet', () => {
    const onToggleBookmark = jest.fn();
    const onOpenBookmarks = jest.fn();
    render(
      <ViewerToolbar
        {...baseProps}
        onToggleBookmark={onToggleBookmark}
        onOpenBookmarks={onOpenBookmarks}
      />,
    );
    const mark = screen.getByRole('button', { name: 'Bookmark this page' });
    fireEvent.press(mark);
    expect(onToggleBookmark).toHaveBeenCalledTimes(1);
    fireEvent(mark, 'longPress');
    expect(onOpenBookmarks).toHaveBeenCalledTimes(1);

    render(<ViewerToolbar {...baseProps} bookmarked />);
    expect(screen.getByRole('button', { name: 'Remove bookmark' })).toBeOnTheScreen();
  });

  it('doc-gated and capability-gated controls disappear without their props', () => {
    render(
      <ViewerToolbar {...baseProps} hasDoc={false} readAloudEnabled={false} canShare={false} />,
    );
    for (const label of [
      'Search in document',
      'Read aloud',
      'Bookmark this page',
      'Share or print pages',
      'Document details',
    ]) {
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
    // Back and settings survive every gate.
    expect(screen.getByRole('button', { name: 'Back' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Viewer settings' })).toBeOnTheScreen();
  });

  it('shows Ask AI only when the screen passes a handler (AI gated upstream)', () => {
    const onOpenAi = jest.fn();
    const { rerender } = render(<ViewerToolbar {...baseProps} />);
    expect(screen.queryByRole('button', { name: 'Ask AI' })).toBeNull();
    rerender(<ViewerToolbar {...baseProps} onOpenAi={onOpenAi} />);
    fireEvent.press(screen.getByRole('button', { name: 'Ask AI' }));
    expect(onOpenAi).toHaveBeenCalledTimes(1);
    rerender(<ViewerToolbar {...baseProps} hasDoc={false} onOpenAi={onOpenAi} />);
    expect(screen.queryByRole('button', { name: 'Ask AI' })).toBeNull();
  });
});
