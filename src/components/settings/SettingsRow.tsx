import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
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
  value,
  onPress,
  last = false,
}: {
  icon?: ReactNode;
  label: string;
  value?: string;
  onPress?: () => void;
  /** Suppresses the divider under the final row of a card. */
  last?: boolean;
}) => {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      className={`flex-row items-center py-3.5 active:opacity-60 ${last ? '' : 'border-b border-border'}`}>
      {icon}
      <Text variant="body-lg" className={`flex-1 ${icon ? 'ml-3' : ''}`}>
        {label}
      </Text>
      {value ? (
        <Text tone="muted" className="mr-1">
          {value}
        </Text>
      ) : null}
      {onPress ? <ChevronRight size={18} color={colors.mutedForeground} /> : null}
    </Pressable>
  );
};

/** Section wrapper: small muted title above a card of rows. */
export const SettingsSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <View className="mb-4">
    <Text variant="overline" tone="muted" className="mb-1.5 ml-1">
      {title}
    </Text>
    {children}
  </View>
);
