import Slider from '@react-native-community/slider';
import { Text, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { useColors, withAlpha } from '@/theme/colors';

/**
 * The five adjustment sliders. Each drag writes straight into a Reanimated
 * shared value — the preview shader consumes it on the UI thread — and only
 * the release (`onSlidingComplete`) commits to React state, which is what
 * marks the page dirty for re-baking. Dragging is therefore free of React
 * renders AND free of accidental bakes-per-tick.
 */

export interface AdjustmentValues {
  brightness: SharedValue<number>;
  contrast: SharedValue<number>;
  sharpness: SharedValue<number>;
  saturation: SharedValue<number>;
  whiteBalance: SharedValue<number>;
}

interface RowSpec {
  key: keyof AdjustmentValues;
  label: string;
  min: number;
  max: number;
}

const ROWS: RowSpec[] = [
  { key: 'brightness', label: 'Brightness', min: -1, max: 1 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1 },
  { key: 'sharpness', label: 'Sharpness', min: 0, max: 1 },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1 },
  { key: 'whiteBalance', label: 'Warmth', min: -1, max: 1 },
];

interface Props {
  values: AdjustmentValues;
  /** Fired on slider release with the final value — commit + re-bake point. */
  onCommit: (key: keyof AdjustmentValues, value: number) => void;
}

export const AdjustSliders = ({ values, onCommit }: Props) => {
  const colors = useColors();
  return (
  <View className="gap-1 px-4">
    {ROWS.map((row) => (
      <View key={row.key} className="flex-row items-center">
        <Text className="w-24 text-xs text-muted-foreground">{row.label}</Text>
        <Slider
          style={{ flex: 1, height: 32 }}
          minimumValue={row.min}
          maximumValue={row.max}
          value={values[row.key].value}
          onValueChange={(v) => {
            values[row.key].value = v;
          }}
          onSlidingComplete={(v) => onCommit(row.key, v)}
          minimumTrackTintColor={colors.primary}
          maximumTrackTintColor={withAlpha(colors.mutedForeground, 0.35)}
          thumbTintColor={colors.primary}
        />
      </View>
    ))}
  </View>
  );
};
