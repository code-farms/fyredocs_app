import type { ReactNode } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

/**
 * One row in a settings/navigation card: icon + label + optional trailing
 * value, chevron when pressable. Shared by Profile's navigation card and the
 * Settings hub — every future preference (Phase 8) is one more of these.
 */
export const SettingsRow = ({
  icon,
  label,
  caption,
  value,
  right,
  onPress,
  last = false,
  accessibilityRole,
  accessibilityState,
}: {
  icon?: ReactNode;
  label: string;
  /** Small muted line under the label — honest-limitation notes live here. */
  caption?: string;
  value?: string;
  /** Trailing control (Switch etc.) — replaces the value/chevron slot. */
  right?: ReactNode;
  onPress?: () => void;
  /** Suppresses the divider under the final row of a card. */
  last?: boolean;
  /** Override the row's role (SettingsSwitchRow passes 'switch'). */
  accessibilityRole?: 'button' | 'switch';
  accessibilityState?: { checked?: boolean; disabled?: boolean };
}) => {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={accessibilityRole ?? (onPress ? 'button' : undefined)}
      // One spoken element per row: label, caption, and the trailing value —
      // otherwise VoiceOver reads an unlabeled control next to loose text.
      accessibilityLabel={caption ? `${label}, ${caption}` : label}
      accessibilityValue={value ? { text: value } : undefined}
      accessibilityState={accessibilityState}
      className={`flex-row items-center py-3.5 active:opacity-60 ${last ? '' : 'border-b border-border'}`}>
      {icon}
      <View className={`flex-1 ${icon ? 'ml-3' : ''}`}>
        <Text variant="body-lg">{label}</Text>
        {caption ? (
          <Text variant="caption" tone="muted" className="mt-0.5">
            {caption}
          </Text>
        ) : null}
      </View>
      {right ?? (
        <>
          {value ? (
            <Text tone="muted" className="mr-1">
              {value}
            </Text>
          ) : null}
          {onPress ? <ChevronRight size={18} color={colors.mutedForeground} /> : null}
        </>
      )}
    </Pressable>
  );
};

/** Switch-controlled row — the trailing-toggle shape AppLockRow/ThemeRow used
 *  to hand-roll, with the divider behavior every other row gets. */
export const SettingsSwitchRow = ({
  icon,
  label,
  caption,
  value,
  onValueChange,
  disabled,
  last = false,
}: {
  icon?: ReactNode;
  label: string;
  caption?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) => (
  // The ROW is the switch: pressing anywhere toggles, and the nested Switch
  // is hidden from the accessibility tree so screen readers hear one labeled
  // switch instead of a dead button wrapping an anonymous control.
  <SettingsRow
    icon={icon}
    label={label}
    caption={caption}
    last={last}
    accessibilityRole="switch"
    accessibilityState={{ checked: value, disabled: disabled ?? false }}
    onPress={disabled ? undefined : () => onValueChange(!value)}
    right={
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    }
  />
);

/** Section wrapper: small muted title above a card of rows. */
export const SettingsSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <View className="mb-4">
    <Text variant="overline" tone="muted" className="mb-1.5 ml-1">
      {title}
    </Text>
    {children}
  </View>
);
