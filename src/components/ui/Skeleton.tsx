import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/**
 * Loading placeholders. Lists render these instead of a blank screen while a
 * query resolves — "blank" and "loading" must be distinguishable states.
 *
 * The pulse animates style-only on the Animated wrapper; the themed class
 * lives on the plain child View (NativeWind className on Animated components
 * is avoided on purpose). Reduced motion → static dim, no pulse.
 */

export const Skeleton = ({ className = '' }: { className?: string }) => {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 0.7;
      return;
    }
    opacity.value = withRepeat(withTiming(0.5, { duration: 900 }), -1, true);
  }, [reduceMotion, opacity]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View style={style}>
      <View className={`rounded-md bg-muted ${className}`} />
    </Animated.View>
  );
};

/** One list-row placeholder: icon square + two text lines (mirrors document rows). */
export const SkeletonRow = () => (
  <View className="flex-row items-center gap-3 py-3">
    <Skeleton className="h-10 w-10 rounded-xl" />
    <View className="flex-1 gap-2">
      <Skeleton className="h-3.5 w-3/5" />
      <Skeleton className="h-3 w-2/5" />
    </View>
  </View>
);

/** A column of row placeholders for list screens. */
export const ListSkeleton = ({ rows = 6 }: { rows?: number }) => (
  <View accessibilityLabel="Loading" accessible>
    {Array.from({ length: rows }, (_, i) => (
      <SkeletonRow key={i} />
    ))}
  </View>
);
