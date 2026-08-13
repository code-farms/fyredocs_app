import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react-native';

import { dismiss, subscribe, type ToastItem, type ToastKind } from '@/lib/toastQueue';
import { useColors, type ThemeColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

/**
 * Renders the toast queue. Mounted ONCE in the root layout (inside
 * AppLockGate so toasts never float over the lock screen).
 *
 * Top-positioned on purpose: the bottom edge belongs to the 5-slot tab bar
 * with the raised scan FAB, and the keyboard claims it during input.
 * Tap dismisses. Announced to screen readers on arrival.
 */

const ICON: Record<ToastKind, { icon: typeof Info; color: (c: ThemeColors) => string }> = {
  success: { icon: CheckCircle2, color: (c) => c.success },
  error: { icon: AlertCircle, color: (c) => c.destructive },
  info: { icon: Info, color: (c) => c.info },
};

const ToastRow = ({ item }: { item: ToastItem }) => {
  const colors = useColors();
  const { icon: Icon, color } = ICON[item.kind];

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(item.message);
    const t = setTimeout(() => dismiss(item.id), item.duration);
    return () => clearTimeout(t);
  }, [item]);

  return (
    <Animated.View
      // Layout animations don't auto-respect the OS reduce-motion setting.
      entering={FadeInUp.duration(180).reduceMotion(ReduceMotion.System)}
      exiting={FadeOutUp.duration(150).reduceMotion(ReduceMotion.System)}>
      <Pressable
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onPress={() => dismiss(item.id)}
        className="mb-2 flex-row items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3"
        style={{ shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 }}>
        <Icon size={18} color={color(colors)} />
        <Text variant="body-sm" className="flex-1" numberOfLines={3}>
          {item.message}
        </Text>
      </Pressable>
    </Animated.View>
  );
};

export const ToastHost = () => {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ToastItem[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = subscribe((next) => {
      if (mountedRef.current) setItems(next);
    });
    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      className="absolute left-4 right-4"
      style={{ top: insets.top + 8 }}>
      {items.map((item) => (
        <ToastRow key={item.id} item={item} />
      ))}
    </View>
  );
};
