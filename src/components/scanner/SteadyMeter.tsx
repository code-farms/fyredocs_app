import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Accelerometer } from 'expo-sensors';

import { HUD } from '@/theme/colors';

/**
 * Steadiness signal from the accelerometer: a rolling variance of the total
 * acceleration magnitude. Low variance = the phone is being held still.
 */
export const useSteadiness = (enabled: boolean): { steadiness: number; isSteady: boolean } => {
  const [steadiness, setSteadiness] = useState(0);
  const samplesRef = useRef<number[]>([]);

  useEffect(() => {
    if (!enabled) return;
    Accelerometer.setUpdateInterval(66); // ~15 Hz — enough for hand shake
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const magnitude = Math.sqrt(x * x + y * y + z * z);
      const samples = samplesRef.current;
      samples.push(magnitude);
      if (samples.length > 12) samples.shift();
      if (samples.length < 6) return;

      const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
      const variance = samples.reduce((s, v) => s + (v - mean) ** 2, 0) / samples.length;
      // Map variance to 0..1 steadiness: <0.0004 = rock steady, >0.02 = shaky.
      const score = Math.max(0, Math.min(1, 1 - (variance - 0.0004) / 0.02));
      setSteadiness(score);
    });
    return () => {
      sub.remove();
      samplesRef.current = [];
    };
  }, [enabled]);

  return { steadiness, isSteady: steadiness > 0.85 };
};

/**
 * Visual steadiness bar for the capture HUD.
 *
 * With live edge detection (VisionCamera builds), the label reflects both
 * signals auto-capture needs: a stably-detected document AND a still phone.
 * `edgeState` stays undefined on the expo-camera fallback, where only the
 * accelerometer signal exists — the label then keeps its original two states.
 */
export const SteadyMeter = ({
  steadiness,
  isSteady,
  edgeState,
}: {
  steadiness: number;
  isSteady: boolean;
  /** 'searching' = no stable document yet; 'locked' = edges are stable. */
  edgeState?: 'searching' | 'locked';
}) => {
  const label =
    edgeState === 'searching'
      ? 'Looking for document'
      : isSteady
        ? 'Steady'
        : 'Hold still';
  const filled = edgeState === 'searching' ? false : isSteady;
  return (
    <View className="items-center">
      <View className="h-1.5 w-24 overflow-hidden rounded-full bg-white/25">
        <View
          className="h-full rounded-full"
          style={{
            width: `${Math.round(steadiness * 100)}%`,
            backgroundColor: filled ? HUD.locked : HUD.searching,
          }}
        />
      </View>
      <Text className="mt-1 text-xs font-medium text-white/80">{label}</Text>
    </View>
  );
};
