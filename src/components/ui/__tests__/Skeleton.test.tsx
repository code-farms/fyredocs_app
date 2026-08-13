/**
 * Pins the loading placeholders: "blank" and "loading" must be
 * distinguishable states, so ListSkeleton renders its rows and announces
 * itself as "Loading" to screen readers (one accessible node, not N
 * meaningless pulses).
 */
import { render, screen } from '@testing-library/react-native';
import { ListSkeleton, Skeleton, SkeletonRow } from '../Skeleton';

describe('Skeleton family', () => {
  it('Skeleton and SkeletonRow render without native crashes', () => {
    render(<Skeleton className="h-4 w-24" />);
    render(<SkeletonRow />);
  });

  it('ListSkeleton is a single accessible "Loading" node', () => {
    render(<ListSkeleton rows={3} />);
    expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
  });
});
