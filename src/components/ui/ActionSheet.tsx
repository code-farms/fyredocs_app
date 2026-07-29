import { useRef } from 'react';
import { Pressable, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Text } from '@/components/ui/Typography';

/**
 * Action-list sheet — the replacement for Alert.alert-as-menu. Actions fire
 * only AFTER the sheet has fully dismissed: flows chain into a second modal
 * (e.g. trash → confirm), and iOS won't present one while another is up.
 */

export interface SheetAction {
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

interface ActionSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
}

export const ActionSheet = ({ visible, onClose, title, subtitle, actions }: ActionSheetProps) => {
  const colors = useColors();
  // The tapped action is parked until the modal finishes closing.
  const pendingRef = useRef<(() => void) | null>(null);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      onDismissed={() => {
        const action = pendingRef.current;
        pendingRef.current = null;
        action?.();
      }}>
      {subtitle ? (
        <Text variant="body-sm" tone="muted" className="mb-2">
          {subtitle}
        </Text>
      ) : null}
      <View className="pb-1">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{ disabled: action.disabled ?? false }}
              disabled={action.disabled}
              onPress={() => {
                pendingRef.current = action.onPress;
                onClose();
              }}
              className={`flex-row items-center gap-3 rounded-xl px-2 py-3.5 active:bg-muted ${
                action.disabled ? 'opacity-40' : ''
              }`}>
              {Icon ? (
                <Icon size={20} color={action.destructive ? colors.destructive : colors.mutedForeground} />
              ) : null}
              <Text
                variant="body-lg"
                className={action.destructive ? 'text-destructive' : 'text-foreground'}>
                {action.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
};
