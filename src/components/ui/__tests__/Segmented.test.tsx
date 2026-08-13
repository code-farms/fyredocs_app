/**
 * Pins Segmented's radio semantics (Phase 21): the app's single-choice
 * picker — behind every settings PickerBlock, the theme row, the viewer
 * reading options, and the detail tabs — announces as a radiogroup whose
 * options carry checked state, so screen readers hear "radio, checked,
 * Dark" instead of anonymous text.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Segmented } from '../Segmented';

const OPTIONS = [
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
  { label: 'System', value: 'system' },
];

describe('Segmented', () => {
  it('renders a radiogroup of labeled radio options', () => {
    render(<Segmented options={OPTIONS} value="dark" onChange={jest.fn()} />);
    // The wrapper is a container, not an accessibility element (making it
    // `accessible` would flatten the radios on iOS) — assert the prop.
    expect(screen.root.props.accessibilityRole).toBe('radiogroup');
    for (const opt of OPTIONS) {
      expect(screen.getByRole('radio', { name: opt.label })).toBeOnTheScreen();
    }
  });

  it('exactly the active option announces checked', () => {
    render(<Segmented options={OPTIONS} value="dark" onChange={jest.fn()} />);
    for (const opt of OPTIONS) {
      expect(screen.getByRole('radio', { name: opt.label }).props.accessibilityState).toEqual({
        checked: opt.value === 'dark',
        selected: opt.value === 'dark',
      });
    }
  });

  it('selecting an option reports its value', () => {
    const onChange = jest.fn();
    render(<Segmented options={OPTIONS} value="light" onChange={onChange} />);
    fireEvent.press(screen.getByRole('radio', { name: 'System' }));
    expect(onChange).toHaveBeenCalledWith('system');
  });
});
