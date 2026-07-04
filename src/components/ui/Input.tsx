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
      {label ? <Text className="mb-1.5 text-sm font-medium text-foreground">{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.mutedForeground}
        className={`h-12 rounded-xl border bg-card px-4 text-base text-foreground ${
          error ? 'border-destructive' : 'border-input'
        }`}
        {...props}
      />
      {error ? <Text className="mt-1 text-sm text-destructive">{error}</Text> : null}
    </View>
  );
};
