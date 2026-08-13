/**
 * Pins the settings-row semantics (Phase 21): a row is ONE spoken element
 * (label + caption as the accessibility label, trailing value as the
 * accessibility value), and a switch row IS a switch — the row press
 * toggles, the checked state is announced, and the nested RN Switch is
 * hidden from the accessibility tree so nothing reads twice.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SettingsRow, SettingsSwitchRow } from '../SettingsRow';

describe('SettingsRow', () => {
  it('pressable row is a button labeled with label and caption, valued', () => {
    const onPress = jest.fn();
    render(
      <SettingsRow label="OCR language" caption="Used for text extraction" value="English" onPress={onPress} />,
    );
    const row = screen.getByRole('button', { name: 'OCR language, Used for text extraction' });
    expect(row.props.accessibilityValue).toEqual({ text: 'English' });
    fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('static row carries no button role', () => {
    render(<SettingsRow label="Version" value="1.0.0" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Version')).toBeOnTheScreen();
  });
});

describe('SettingsSwitchRow', () => {
  it('the row is the switch: role, checked state, row press toggles', () => {
    const onValueChange = jest.fn();
    render(<SettingsSwitchRow label="Auto-enhance" value={false} onValueChange={onValueChange} />);
    const row = screen.getByRole('switch', { name: 'Auto-enhance' });
    expect(row.props.accessibilityState).toEqual({ checked: false, disabled: false });
    fireEvent.press(row);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('checked reflects the value and disabled blocks the row press', () => {
    const onValueChange = jest.fn();
    render(<SettingsSwitchRow label="Secure delete" value disabled onValueChange={onValueChange} />);
    const row = screen.getByRole('switch', { name: 'Secure delete' });
    expect(row.props.accessibilityState).toEqual({ checked: true, disabled: true });
    fireEvent.press(row);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('the nested RN Switch is hidden from the accessibility tree', () => {
    render(<SettingsSwitchRow label="Notifications" value onValueChange={jest.fn()} />);
    // Exactly one switch-role element: the row, not the row plus the control.
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });
});
