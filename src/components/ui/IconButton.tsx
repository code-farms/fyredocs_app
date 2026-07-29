import { Pressable, type PressableProps } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

import { HUD, useColors } from '@/theme/colors';

/**
 * Icon-only button with accessibility enforced by construction: `label` is
 * required and becomes the accessibilityLabel, because an icon-only
 * Pressable without one is invisible to screen readers. Guarantees a ≥44pt
 * touch target via hitSlop regardless of visual size.
 *
 * Variants:
 * - ghost: bare icon (list rows, headers)
 * - outline: bordered circle (toolbars on themed surfaces)
 * - overlay: scrim circle with white icon — for camera/photo HUDs (static
 *   HUD palette; see the exception rule in src/theme/colors.ts)
 */

export type IconButtonVariant = 'ghost' | 'outline' | 'overlay';
export type IconButtonSize = 'sm' | 'md';

interface IconButtonProps extends Omit<PressableProps, 'children'> {
  icon: LucideIcon;
  /** Required — read to screen readers. Say the action, e.g. "Move page up". */
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  /** Overrides the variant's default icon color. */
  color?: string;
  className?: string;
}

const CONTAINER: Record<IconButtonVariant, string> = {
  ghost: '',
  outline: 'rounded-full border border-border bg-card',
  overlay: 'rounded-full bg-black/40',
};

const BOX: Record<IconButtonSize, { box: string; icon: number }> = {
  sm: { box: 'h-8 w-8', icon: 16 },
  md: { box: 'h-10 w-10', icon: 20 },
};

export const IconButton = ({
  icon: Icon,
  label,
  variant = 'ghost',
  size = 'md',
  color,
  className = '',
  disabled,
  ...rest
}: IconButtonProps) => {
  const colors = useColors();
  const iconColor =
    color ?? (variant === 'overlay' ? HUD.white : colors.mutedForeground);
  const { box, icon } = BOX[size];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled ?? false }}
      // Visual sizes are 32/40pt; hitSlop tops both up to ≥44pt.
      hitSlop={size === 'sm' ? 8 : 4}
      disabled={disabled}
      {...rest}
      className={`items-center justify-center active:opacity-60 ${box} ${CONTAINER[variant]} ${
        disabled ? 'opacity-40' : ''
      } ${className}`}>
      <Icon size={icon} color={iconColor} />
    </Pressable>
  );
};
