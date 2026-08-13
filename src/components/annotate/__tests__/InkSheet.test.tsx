/**
 * Pins the custom ink picker (Phase 7): every slider carries a real
 * accessibility label (the stated reason HSL sliders beat a colour wheel),
 * preset swatches are labeled buttons announcing selection, and confirm
 * fires exactly once with the picked colour + opacity, then closes.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { hexToHsl, hslToHex } from '@/lib/annotate/hsl';
import { INK_COLORS } from '@/lib/annotate/inkColors';
import { InkSheet } from '../InkSheet';

const flush = () =>
  act(() => {
    jest.advanceTimersByTime(50);
  });

describe('InkSheet', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const renderSheet = () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <InkSheet visible onClose={onClose} color="#ff0000" opacity={1} onConfirm={onConfirm} />,
    );
    flush(); // BottomSheet mount + the deferred colour seed
    return { onConfirm, onClose };
  };

  it('every slider is labeled', () => {
    renderSheet();
    for (const label of ['Hue', 'Saturation', 'Lightness', 'Opacity']) {
      expect(screen.getByLabelText(label)).toBeOnTheScreen();
    }
  });

  it('preset swatches are labeled buttons', () => {
    renderSheet();
    for (const c of INK_COLORS) {
      expect(screen.getByRole('button', { name: `Presets ${c}` })).toBeOnTheScreen();
    }
  });

  it('picking a preset then confirming reports that colour once, and closes', () => {
    const { onConfirm, onClose } = renderSheet();
    const picked = INK_COLORS[1];
    fireEvent.press(screen.getByRole('button', { name: `Presets ${picked}` }));
    fireEvent.press(screen.getByRole('button', { name: 'Use this colour' }));

    // The preview round-trips through HSL; compute the same way the sheet does.
    const hsl = hexToHsl(picked)!;
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(hslToHex(hsl.h, hsl.s, hsl.l), 1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
