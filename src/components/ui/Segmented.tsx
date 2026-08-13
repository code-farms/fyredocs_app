import { Pressable, Text, View } from 'react-native';

interface SegmentedProps<T extends string | number> {
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({ options, value, onChange }: SegmentedProps<T>) {
  return (
    // Radio semantics: this is the app's single-choice picker, so screen
    // readers hear "radio button, checked, 1 of N" instead of anonymous text.
    <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={String(opt.value)}
            onPress={() => onChange(opt.value)}
            accessibilityRole="radio"
            accessibilityLabel={opt.label}
            accessibilityState={{ checked: active, selected: active }}
            className={`rounded-lg border px-3 py-2 active:opacity-70 ${
              active ? 'border-primary bg-primary' : 'border-border bg-card'
            }`}>
            <Text
              maxFontSizeMultiplier={1.8}
              className={`text-sm font-medium ${active ? 'text-primary-foreground' : 'text-foreground'}`}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
