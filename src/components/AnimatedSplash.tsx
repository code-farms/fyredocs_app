import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useColors } from '@/theme/colors';

 
// asset: Metro resolves require() for images at bundle time.
const mark = require('../../assets/images/fyredocs-mark.png');

/**
 * Branded animated startup overlay: a magenta brand gradient with the FyreDocs
 * logo icon in a white tile and the wordmark, using RN's Animated API (no
 * reanimated/babel dependency). Plays an entrance + glow pulse, then — when
 * `finish` flips true — runs an exit animation and calls `onExited`.
 */
export const AnimatedSplash = ({ finish, onExited }: { finish: boolean; onExited: () => void }) => {
  const colors = useColors();

  // Lazy state, not refs: these are read during render (interpolate/styles),
  // which refs must not be. The initializer runs once, so each Animated.Value
  // is still created exactly one time per mount.
  const [tileScale] = useState(() => new Animated.Value(0.85));
  const [contentOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkShift] = useState(() => new Animated.Value(10));
  const [glow] = useState(() => new Animated.Value(0));
  const [overlayOpacity] = useState(() => new Animated.Value(1));
  const [overlayScale] = useState(() => new Animated.Value(1));

  const [reduceMotion, setReduceMotion] = useState(false);
  const enteredRef = useRef(false);

  // Entrance.
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((rm) => {
        if (cancelled) return;
        setReduceMotion(rm);
        if (rm) {
          Animated.timing(contentOpacity, { toValue: 1, duration: 250, useNativeDriver: true }).start();
          tileScale.setValue(1);
          wordmarkShift.setValue(0);
          enteredRef.current = true;
          return;
        }
        Animated.parallel([
          Animated.spring(tileScale, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }),
          Animated.timing(contentOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(wordmarkShift, {
            toValue: 0,
            duration: 500,
            delay: 120,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start(() => {
          enteredRef.current = true;
        });
        // Soft glow pulse behind the tile.
        Animated.loop(
          Animated.sequence([
            Animated.timing(glow, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(glow, { toValue: 0, duration: 0, useNativeDriver: true }),
          ])
        ).start();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [contentOpacity, tileScale, wordmarkShift, glow]);

  // Exit.
  useEffect(() => {
    if (!finish) return;
    Animated.parallel([
      Animated.timing(overlayOpacity, { toValue: 0, duration: 350, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(overlayScale, {
        toValue: reduceMotion ? 1 : 1.04,
        duration: 350,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) onExited();
    });
  }, [finish, reduceMotion, overlayOpacity, overlayScale, onExited]);

  const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { opacity: overlayOpacity, transform: [{ scale: overlayScale }] }]}>
      <LinearGradient
        colors={[colors.brand500, colors.brand700]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={StyleSheet.absoluteFill} className="items-center justify-center">
        <Animated.View style={{ opacity: contentOpacity, transform: [{ scale: tileScale }] }} className="items-center">
          {/* Glow ring */}
          {!reduceMotion ? (
            <Animated.View
              style={{
                position: 'absolute',
                width: 104,
                height: 104,
                borderRadius: 28,
                backgroundColor: '#ffffff',
                opacity: glowOpacity,
                transform: [{ scale: glowScale }],
              }}
            />
          ) : null}
          {/* White tile with the logo icon */}
          <View
            className="h-[104px] w-[104px] items-center justify-center rounded-3xl bg-white"
            style={{ shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
            <Image source={mark} style={{ width: 68, height: 68, resizeMode: 'contain' }} />
          </View>
        </Animated.View>

        <Animated.Text
          className="mt-5 text-2xl font-extrabold lowercase text-white"
          style={{ opacity: contentOpacity, transform: [{ translateY: wordmarkShift }], letterSpacing: 0.5 }}>
          fyredocs
        </Animated.Text>
      </View>
    </Animated.View>
  );
};
