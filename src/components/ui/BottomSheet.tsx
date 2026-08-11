import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { breakpointFor } from '@/hooks/useBreakpoint';
import { Heading } from '@/components/ui/Typography';

/**
 * In-house modal bottom sheet — the app's action-sheet/menu surface,
 * replacing Alert.alert menus. Built on RN Modal (floats above the router's
 * stacks for free) + reanimated (slide/fade) + RNGH (drag-to-dismiss).
 * Deliberately NOT @gorhom/bottom-sheet: our sheets are single-snap modals,
 * and the Modal approach avoids a portal host and a new dependency.
 *
 * Implementation notes that are load-bearing:
 * - RNGH gestures inside an RN Modal need their own GestureHandlerRootView
 *   on Android — the root one doesn't reach into the Modal's native window.
 * - The Modal stays mounted while the exit animation runs (`rendered`
 *   trails `visible`); `onDismissed` fires only after it fully unmounts, so
 *   callers can chain a second modal (iOS refuses to present one while
 *   another is up).
 * - Animated wrappers carry style only; themed classNames live on plain
 *   child Views (NativeWind ↔ Animated friction).
 * - Reduced motion → fade only, no slide/drag spring.
 */

const EXIT_MS = 180;
const DISMISS_DRAG_PX = 120;
const DISMISS_VELOCITY = 800;

export interface BottomSheetProps {
  visible: boolean;
  /** Backdrop tap, swipe-down, Android back. Parent must flip `visible`. */
  onClose: () => void;
  /** Fires after the modal has fully closed — safe to present another modal. */
  onDismissed?: () => void;
  title?: string;
  children: ReactNode;
  /** Sheet height cap as a fraction of the window; content auto-sizes below it. */
  maxHeightFraction?: number;
  /** false = must be closed programmatically (no backdrop/drag dismiss). */
  dismissable?: boolean;
}

export const BottomSheet = ({
  visible,
  onClose,
  onDismissed,
  title,
  children,
  maxHeightFraction = 0.85,
  dismissable = true,
}: BottomSheetProps) => {
  const insets = useSafeAreaInsets();
  const { height: winH, width: winW } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  // Expanded windows (Phase 18) get a centred dialog card instead of a
  // full-width bottom dock — a stretched 1024dp sheet is the worst tablet
  // tell. Every ActionSheet/ConfirmSheet/picker inherits through here.
  const dialog = breakpointFor(winW) === 'expanded';

  const [rendered, setRendered] = useState(visible);
  const translateY = useSharedValue(winH);
  const backdrop = useSharedValue(0);
  // Latest-callback mirror, written post-commit (refs must not be written in
  // render); it is only read from animation-completion callbacks.
  const onDismissedRef = useRef(onDismissed);
  useEffect(() => {
    onDismissedRef.current = onDismissed;
  }, [onDismissed]);

  const finishClose = useCallback(() => {
    setRendered(false);
    onDismissedRef.current?.();
  }, []);

  useEffect(() => {
    if (visible) {
      // Deferred a tick: mounting the Modal via sync setState in the effect
      // body would cascade a render. The entrance animates after mount.
      const t = setTimeout(() => {
        setRendered(true);
        backdrop.value = withTiming(1, { duration: 200 });
        // Dialog mode fades in place (the slide belongs to the bottom dock);
        // reduced motion takes the same path.
        translateY.value = reduceMotion || dialog ? 0 : winH;
        if (!reduceMotion && !dialog) {
          translateY.value = withTiming(0, { duration: 220 });
        }
      }, 0);
      return () => clearTimeout(t);
    }
    if (!rendered) return;
    // Exit: animate out, then unmount the Modal and notify.
    backdrop.value = withTiming(0, { duration: EXIT_MS });
    if (reduceMotion || dialog) {
      const t = setTimeout(finishClose, EXIT_MS);
      return () => clearTimeout(t);
    }
    translateY.value = withTiming(winH, { duration: EXIT_MS }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rendered is output state, not an input
  }, [visible, reduceMotion, dialog, winH, backdrop, translateY, finishClose]);

  // The gesture callbacks below mutate the Reanimated shared value — that is
  // the library's designed API, not a render-phase mutation: the callbacks
  // run as UI-thread worklets on touch events. The immutability rule can't
  // see that boundary, hence the scoped disables.
  const pan = Gesture.Pan()
    .enabled(dismissable && !reduceMotion && !dialog)
    .onUpdate((e) => {
      // Downward only — the sheet never drags above its resting point.
      // eslint-disable-next-line react-hooks/immutability
      translateY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > DISMISS_DRAG_PX || e.velocityY > DISMISS_VELOCITY) {
        runOnJS(onClose)();
      } else {
        // eslint-disable-next-line react-hooks/immutability
        translateY.value = withSpring(0, { damping: 20, stiffness: 250 });
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  if (!rendered) return null;

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="none"
      onRequestClose={() => {
        if (dismissable) onClose();
      }}>
      <GestureHandlerRootView className={dialog ? 'flex-1 items-center justify-center' : 'flex-1 justify-end'}>
        <Animated.View style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }, backdropStyle]}>
          <Pressable
            accessibilityLabel="Close"
            className="flex-1 bg-black/40"
            onPress={() => {
              if (dismissable) onClose();
            }}
          />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View style={dialog ? backdropStyle : sheetStyle}>
            <View
              className={dialog ? 'rounded-2xl bg-card px-4 pt-4' : 'rounded-t-2xl bg-card px-4 pt-2'}
              style={{
                paddingBottom: dialog ? 16 : insets.bottom + 12,
                maxHeight: winH * maxHeightFraction,
                ...(dialog ? { width: Math.min(560, winW - 48) } : null),
              }}>
              {dialog ? null : (
                <View className="mb-2 items-center">
                  <View className="h-1 w-10 rounded-full bg-muted-foreground/30" />
                </View>
              )}
              {title ? (
                <Heading level="h3" className="mb-3">
                  {title}
                </Heading>
              ) : null}
              {children}
            </View>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
};
