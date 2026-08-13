/**
 * Pins the annotate tool strip (Phase 7, extracted in Phase 20): all 16
 * tools render as labeled buttons, exactly the active tool announces
 * selected (screen readers must hear which tool is armed), and selecting
 * reports the tool id upward.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { TOOLS, ToolStrip } from '../ToolStrip';

describe('ToolStrip', () => {
  it.each(TOOLS.map((t) => [t.label, t.id] as const))(
    'renders "%s" as a labeled button and selecting it reports %s',
    (label, id) => {
      const onSelect = jest.fn();
      render(<ToolStrip tool="select" onSelect={onSelect} />);
      fireEvent.press(screen.getByRole('button', { name: label }));
      expect(onSelect).toHaveBeenCalledWith(id);
    },
  );

  it('exactly the active tool announces selected', () => {
    render(<ToolStrip tool="pen" onSelect={jest.fn()} />);
    for (const t of TOOLS) {
      expect(screen.getByRole('button', { name: t.label }).props.accessibilityState).toEqual({
        selected: t.id === 'pen',
      });
    }
  });

  it('the table stays complete — one entry per tool, unique labels', () => {
    expect(TOOLS).toHaveLength(16);
    expect(new Set(TOOLS.map((t) => t.label)).size).toBe(16);
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(16);
  });
});
