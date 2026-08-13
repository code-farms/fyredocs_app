import { useEffect, useState, type ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  anchoredTranslation,
  clampPan,
  clampScale,
  DOUBLE_TAP_ZOOM,
  MIN_ZOOM,
} from '@/lib/viewerMath';

/**
 * Per-page zoom (Phase 11): pinch (1–4×), pan while zoomed (clamped to the
 * page), double-tap toggle (fit ⇄ 2.5×, anchored at the tap), single tap
 * reported up (chrome toggle). Per-PAGE on purpose — zooming a virtualized
 * list wholesale fights the scroller; the parent disables list scrolling
 * while zoomed (onZoomedChange) so pan owns the gesture, and resets via
 * `resetSignal` when the page scrolls away.
 *
 * The pan gesture is `.enabled()` only while zoomed — an always-armed pan
 * would ACTIVATE on ordinary swipes (even though its onUpdate no-ops at
 * scale 1) and steal the FlatList's scroll gesture.
 */
export const ZoomablePage = ({
  width,
  height,
  children,
  resetSignal = 0,
  onSingleTap,
  onZoomedChange,
  onZoomSettle,
}: {
  width: number;
  height: number;
  children: ReactNode;
  /** Increment to spring the page back to 1× (viewability loss). */
  resetSignal?: number;
  onSingleTap?: () => void;
  onZoomedChange?: (zoomed: boolean) => void;
  onZoomSettle?: (scale: number) => void;
}) => {
  // Reduced motion: zoom stays (it IS an accessibility feature) but state
  // changes snap instead of animating (DESIGN.md motion rule).
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  // JS-side zoomed mirror: gates the pan gesture's enablement (config-time)
  // and feeds the parent's scrollEnabled toggle.
  const [zoomedState, setZoomedState] = useState(false);

  const notifyZoomed = (zoomed: boolean) => {
    setZoomedState(zoomed);
    onZoomedChange?.(zoomed);
  };
  const notifySettle = (value: number) => onZoomSettle?.(value);

  // Reset from the parent (page scrolled away): JS-effect-driven, never a
  // side effect inside useAnimatedStyle — style worklets can re-run per
  // frame, and writes there are the documented reanimated anti-pattern.
  useEffect(() => {
    if (resetSignal === 0 || !zoomedState) return;
    // Deferred a tick per the set-state-in-effect rule (established pattern).
    const t = setTimeout(() => {
      scale.value = reduceMotion ? 1 : withSpring(1);
      tx.value = reduceMotion ? 0 : withSpring(0);
      ty.value = reduceMotion ? 0 : withSpring(0);
      setZoomedState(false);
      onZoomedChange?.(false);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire on reset signal only
  }, [resetSignal]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
       
      savedScale.value = scale.value;
       
      savedTx.value = tx.value;
       
      savedTy.value = ty.value;
    })
    .onUpdate((e) => {
      // eslint-disable-next-line react-hooks/immutability
      scale.value = clampScale(savedScale.value * e.scale);
      // eslint-disable-next-line react-hooks/immutability
      tx.value = clampPan(savedTx.value * (scale.value / savedScale.value), width, scale.value);
      // eslint-disable-next-line react-hooks/immutability
      ty.value = clampPan(savedTy.value * (scale.value / savedScale.value), height, scale.value);
    })
    .onEnd(() => {
      if (scale.value <= MIN_ZOOM + 0.05) {
        // eslint-disable-next-line react-hooks/immutability
        scale.value = reduceMotion ? 1 : withTiming(1);
        // eslint-disable-next-line react-hooks/immutability
        tx.value = reduceMotion ? 0 : withTiming(0);
        // eslint-disable-next-line react-hooks/immutability
        ty.value = reduceMotion ? 0 : withTiming(0);
        runOnJS(notifyZoomed)(false);
      } else {
        runOnJS(notifyZoomed)(true);
        runOnJS(notifySettle)(scale.value);
      }
    });

  const pan = Gesture.Pan()
    .enabled(zoomedState)
    .minPointers(1)
    .maxPointers(2)
    .onStart(() => {
       
      savedTx.value = tx.value;
       
      savedTy.value = ty.value;
    })
    .onUpdate((e) => {
      if (scale.value <= 1) return;
      // eslint-disable-next-line react-hooks/immutability
      tx.value = clampPan(savedTx.value + e.translationX, width, scale.value);
      // eslint-disable-next-line react-hooks/immutability
      ty.value = clampPan(savedTy.value + e.translationY, height, scale.value);
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      if (scale.value > 1.05) {
        // eslint-disable-next-line react-hooks/immutability
        scale.value = reduceMotion ? 1 : withTiming(1);
        // eslint-disable-next-line react-hooks/immutability
        tx.value = reduceMotion ? 0 : withTiming(0);
        // eslint-disable-next-line react-hooks/immutability
        ty.value = reduceMotion ? 0 : withTiming(0);
        runOnJS(notifyZoomed)(false);
      } else {
        const targetTx = clampPan(
          anchoredTranslation(e.x, width, DOUBLE_TAP_ZOOM),
          width,
          DOUBLE_TAP_ZOOM
        );
        const targetTy = clampPan(
          anchoredTranslation(e.y, height, DOUBLE_TAP_ZOOM),
          height,
          DOUBLE_TAP_ZOOM
        );

        scale.value = reduceMotion ? DOUBLE_TAP_ZOOM : withTiming(DOUBLE_TAP_ZOOM);

        tx.value = reduceMotion ? targetTx : withTiming(targetTx);

        ty.value = reduceMotion ? targetTy : withTiming(targetTy);
        runOnJS(notifyZoomed)(true);
        runOnJS(notifySettle)(DOUBLE_TAP_ZOOM);
      }
    });

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .onEnd(() => {
      if (onSingleTap) runOnJS(onSingleTap)();
    });

  const gesture = Gesture.Exclusive(
    Gesture.Simultaneous(pinch, pan),
    doubleTap,
    singleTap
  );

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      {/* Outer view clips; the INNER view transforms — scaling the clipping
          view itself would scale its own clip bounds. */}
      <Animated.View style={{ width, height, overflow: 'hidden' }}>
        <Animated.View style={[{ width, height }, style]}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
};
