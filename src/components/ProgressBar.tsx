import { View } from 'react-native';

import { useColors } from '@/theme/colors';

export const ProgressBar = ({ value, color }: { value: number; color?: string }) => {
  const colors = useColors();
  const pct = Math.min(100, Math.max(0, value));
  return (
    <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <View style={{ width: `${pct}%`, backgroundColor: color ?? colors.primary }} className="h-full rounded-full" />
    </View>
  );
};
