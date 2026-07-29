import { Text, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { useColors } from '@/theme/colors';

export type StepState = 'done' | 'current' | 'future';

/** Horizontal stepper matching the web ToolWorkbench (Upload→Configure→Process→Download). */
export const ToolStepper = ({ steps, activeIndex }: { steps: string[]; activeIndex: number }) => {
  const colors = useColors();
  return (
    <View className="mb-5 flex-row items-center">
      {steps.map((label, i) => {
        const state: StepState = i < activeIndex ? 'done' : i === activeIndex ? 'current' : 'future';
        const circleColor =
          state === 'done' ? colors.success : state === 'current' ? colors.primary : colors.muted;
        const textColor = state === 'future' ? colors.mutedForeground : colors.foreground;
        return (
          <View key={label} className="flex-1 flex-row items-center">
            <View className="items-center">
              <View
                className="h-7 w-7 items-center justify-center rounded-full"
                style={{ backgroundColor: circleColor }}>
                {state === 'done' ? (
                  <Check size={15} color={colors.primaryForeground} />
                ) : (
                  <Text
                    className="text-xs font-bold"
                    style={{ color: state === 'current' ? colors.primaryForeground : colors.mutedForeground }}>
                    {i + 1}
                  </Text>
                )}
              </View>
              <Text numberOfLines={1} className="mt-1 text-xs font-medium" style={{ color: textColor }}>
                {label}
              </Text>
            </View>
            {i < steps.length - 1 ? (
              <View
                className="mx-1 h-0.5 flex-1"
                style={{ backgroundColor: i < activeIndex ? colors.success : colors.border, marginBottom: 14 }}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
};
