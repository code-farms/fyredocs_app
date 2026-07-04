import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Accelerometer } from 'expo-sensors';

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

/** Visual steadiness bar for the capture HUD. */
export const SteadyMeter = ({ steadiness, isSteady }: { steadiness: number; isSteady: boolean }) => (
  <View className="items-center">
    <View className="h-1.5 w-24 overflow-hidden rounded-full bg-white/25">
      <View
        className="h-full rounded-full"
        style={{
          width: `${Math.round(steadiness * 100)}%`,
          backgroundColor: isSteady ? '#22c55e' : '#facc15',
        }}
      />
    </View>
    <Text className="mt-1 text-[10px] font-medium text-white/80">
      {isSteady ? 'Steady' : 'Hold still'}
    </Text>
  </View>
);
