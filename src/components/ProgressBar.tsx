import { View } from 'react-native';

export const ProgressBar = ({ value, color = '#6366f1' }: { value: number; color?: string }) => {
  const pct = Math.min(100, Math.max(0, value));
  return (
    <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <View style={{ width: `${pct}%`, backgroundColor: color }} className="h-full rounded-full" />
    </View>
  );
};
