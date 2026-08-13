/**
 * Pins StatusBadge's render contract on top of the (already unit-tested)
 * STATUS_BADGE table: every known status renders its human label as visible
 * text — status is never conveyed by color alone — and unknown statuses
 * fall back to rendering the raw status string rather than vanishing.
 */
import { render, screen } from '@testing-library/react-native';
import { STATUS_BADGE, StatusBadge, type KnownStatus } from '../Badge';

describe('StatusBadge', () => {
  it.each(Object.keys(STATUS_BADGE) as KnownStatus[])(
    'renders the "%s" status as visible text',
    (status) => {
      render(<StatusBadge status={status} />);
      expect(screen.getByText(STATUS_BADGE[status].label)).toBeOnTheScreen();
    },
  );

  it('renders an unknown status as-is instead of dropping it', () => {
    render(<StatusBadge status="mystery-state" />);
    expect(screen.getByText('mystery-state')).toBeOnTheScreen();
  });
});
