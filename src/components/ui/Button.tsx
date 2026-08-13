import { ActivityIndicator, Pressable, Text, View, type PressableProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useColors } from '@/theme/colors';

type Variant = 'primary' | 'gradient' | 'secondary' | 'outline' | 'destructive' | 'ghost';
type Size = 'sm' | 'md' | 'lg' | 'xl';

interface ButtonProps extends Omit<PressableProps, 'children'> {
  title: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: React.ReactNode;
}

// min-h keeps the touch-target floor but lets the button GROW when the OS
// font scale inflates the label (fixed h-* clips at large text sizes).
const SIZE: Record<Size, string> = {
  sm: 'min-h-9 px-3 py-1',
  md: 'min-h-11 px-5 py-1.5',
  lg: 'min-h-12 px-6 py-2',
  xl: 'min-h-14 px-8 py-2.5',
};

const CONTAINER: Record<Variant, string> = {
  primary: 'bg-primary',
  gradient: '',
  secondary: 'bg-secondary',
  outline: 'border border-border bg-card',
  destructive: 'bg-destructive',
  ghost: 'bg-transparent',
};

const LABEL: Record<Variant, string> = {
  primary: 'text-primary-foreground',
  gradient: 'text-white',
  secondary: 'text-secondary-foreground',
  outline: 'text-foreground',
  destructive: 'text-destructive-foreground',
  ghost: 'text-primary',
};

const LABEL_SIZE: Record<Size, string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-base',
  xl: 'text-lg',
};

export const Button = ({
  title,
  variant = 'primary',
  size = 'lg',
  loading = false,
  fullWidth = true,
  disabled,
  icon,
  style,
  ...props
}: ButtonProps) => {
  const colors = useColors();
  const isDisabled = disabled || loading;
  // Spinner matches the label color of each variant: content on the brand
  // gradient is scheme-static (onBrand); filled variants use their
  // *-foreground token so dark mode stays legible.
  const spinnerColor =
    variant === 'outline' || variant === 'ghost' || variant === 'secondary'
      ? colors.primary
      : variant === 'gradient'
        ? colors.onBrand
        : variant === 'destructive'
          ? colors.destructiveForeground
          : colors.primaryForeground;

  const content = (
    <>
      {loading ? (
        <ActivityIndicator color={spinnerColor} />
      ) : (
        <View className="flex-row items-center justify-center gap-2">
          {icon}
          <Text
            maxFontSizeMultiplier={1.8}
            className={`font-semibold ${LABEL[variant]} ${LABEL_SIZE[size]}`}>
            {title}
          </Text>
        </View>
      )}
    </>
  );

  const shadow =
    variant === 'primary' || variant === 'gradient'
      ? {
          shadowColor: colors.brand600,
          shadowOpacity: 0.3,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 4 },
          elevation: 4,
        }
      : undefined;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={[shadow, style as object]}
      className={`overflow-hidden rounded-xl active:scale-[0.98] ${SIZE[size]} ${CONTAINER[variant]} ${
        fullWidth ? 'w-full' : 'self-start'
      } ${isDisabled ? 'opacity-50' : ''} items-center justify-center`}
      {...props}>
      {variant === 'gradient' ? (
        <LinearGradient
          colors={[colors.brand500, colors.brand700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
      ) : null}
      {content}
    </Pressable>
  );
};
