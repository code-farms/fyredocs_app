import { Pressable, Text } from 'react-native';
import { Zap, ZapOff, Sun, Flashlight } from 'lucide-react-native';

import { HUD } from '@/theme/colors';

/** Flash cycle for the Pro capture screen: off → auto → on → torch. */
export type FlashSetting = 'off' | 'auto' | 'on' | 'torch';

const ORDER: FlashSetting[] = ['off', 'auto', 'on', 'torch'];

export const nextFlash = (current: FlashSetting): FlashSetting =>
  ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];

const ICONS: Record<FlashSetting, React.ComponentType<{ size?: number; color?: string }>> = {
  off: ZapOff,
  auto: Sun,
  on: Zap,
  torch: Flashlight,
};

export const FlashControl = ({
  value,
  onChange,
}: {
  value: FlashSetting;
  onChange: (next: FlashSetting) => void;
}) => {
  const Icon = ICONS[value];
  return (
    <Pressable
      onPress={() => onChange(nextFlash(value))}
      hitSlop={8}
      accessibilityRole="button"
      // State lives in the label (never color/icon alone): the tap cycles,
      // so say where the cycle currently is.
      accessibilityLabel={`Flash: ${value}`}
      className="items-center rounded-full bg-black/40 px-3 py-2 active:opacity-70">
      <Icon size={20} color={value === 'off' ? HUD.whiteMuted : HUD.white} />
      <Text className="mt-0.5 text-xs font-medium capitalize text-white/90">{value}</Text>
    </Pressable>
  );
};
