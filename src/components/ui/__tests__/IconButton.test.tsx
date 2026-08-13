/**
 * Pins IconButton's accessibility-by-construction contract (DESIGN.md
 * baseline: every icon-only control is labeled): the required `label` prop
 * becomes the accessibilityLabel on a button role, disabled state is
 * announced AND blocks presses, and hitSlop tops the 32/40pt visuals up to
 * the ≥44pt touch target.
 */
import { render, screen, userEvent } from '@testing-library/react-native';
import { Trash2 } from 'lucide-react-native';
import { IconButton } from '../IconButton';

describe('IconButton', () => {
  it('exposes the label on a button role', () => {
    render(<IconButton icon={Trash2} label="Delete page" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Delete page' })).toBeOnTheScreen();
  });

  it('fires onPress when tapped', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<IconButton icon={Trash2} label="Delete page" onPress={onPress} />);
    await user.press(screen.getByRole('button', { name: 'Delete page' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('disabled announces the state and blocks presses', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<IconButton icon={Trash2} label="Delete page" disabled onPress={onPress} />);
    const btn = screen.getByRole('button', { name: 'Delete page' });
    expect(btn).toBeDisabled();
    expect(btn.props.accessibilityState).toEqual({ disabled: true });
    await user.press(btn);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('tops up the touch target with hitSlop (8 for sm, 4 for md)', () => {
    render(<IconButton icon={Trash2} label="Small" size="sm" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Small' }).props.hitSlop).toBe(8);
    render(<IconButton icon={Trash2} label="Medium" size="md" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Medium' }).props.hitSlop).toBe(4);
  });
});
