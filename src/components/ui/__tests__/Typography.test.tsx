/**
 * Pins Typography's render contract (the first render test in the repo — also
 * proves the RNTL + jest-expo pipeline): Heading announces as a header, both
 * components keep font scaling ON with the documented caps (1.4 headings /
 * 1.8 body, DESIGN.md accessibility baseline), and callers can't silently
 * lose the text content.
 */
import { render, screen } from '@testing-library/react-native';
import { Heading, Text } from '../Typography';

describe('Heading', () => {
  it('renders its text with the header accessibility role', () => {
    render(<Heading>Library</Heading>);
    expect(screen.getByRole('header', { name: 'Library' })).toBeOnTheScreen();
  });

  it('caps font scaling at 1.4 without disabling it', () => {
    render(<Heading>Scaled</Heading>);
    const el = screen.getByText('Scaled');
    expect(el.props.maxFontSizeMultiplier).toBe(1.4);
    expect(el.props.allowFontScaling).not.toBe(false);
  });
});

describe('Text', () => {
  it('renders body text', () => {
    render(<Text>Some body copy</Text>);
    expect(screen.getByText('Some body copy')).toBeOnTheScreen();
  });

  it('caps font scaling at 1.8 without disabling it', () => {
    render(<Text variant="caption">Tiny but legal</Text>);
    const el = screen.getByText('Tiny but legal');
    expect(el.props.maxFontSizeMultiplier).toBe(1.8);
    expect(el.props.allowFontScaling).not.toBe(false);
  });
});
