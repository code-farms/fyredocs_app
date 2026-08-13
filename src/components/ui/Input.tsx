import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { useColors } from '@/theme/colors';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export const Input = ({ label, error, ...props }: InputProps) => {
  const colors = useColors();
  return (
    <View className="w-full">
      {label ? (
        <Text maxFontSizeMultiplier={1.8} className="mb-1.5 text-sm font-medium text-foreground">
          {label}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={colors.mutedForeground}
        // The visual label is a sibling Text — wire it to the field so screen
        // readers name the input (callers can still override via props).
        accessibilityLabel={props.accessibilityLabel ?? label}
        className={`min-h-12 rounded-xl border bg-card px-4 py-3 text-base text-foreground ${
          error ? 'border-destructive' : 'border-input'
        }`}
        {...props}
      />
      {error ? (
        <Text
          maxFontSizeMultiplier={1.8}
          accessibilityLiveRegion="polite"
          className="mt-1 text-sm text-destructive">
          {error}
        </Text>
      ) : null}
    </View>
  );
};
