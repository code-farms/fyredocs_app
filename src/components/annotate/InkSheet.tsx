import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Slider from '@react-native-community/slider';

import { hexToHsl, hslToHex } from '@/lib/annotate/hsl';
import { INK_COLORS } from '@/lib/annotate/inkColors';
import { listInkRecents } from '@/lib/annotate/inkRecents';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';
import { useColors } from '@/theme/colors';

/**
 * Custom ink picker (Phase 7): HSL sliders + alpha, a live preview, and a
 * recently-used row.
 *
 * HSL rather than a colour wheel because each slider gets a real
 * accessibility label and the whole conversion layer stays pure and testable
 * (lib/annotate/hsl.ts) — a wheel's gesture math is neither.
 *
 * Hue is held in component state rather than read back from the hex, because
 * greys have no hue: dragging saturation to zero and back would otherwise
 * snap the hue slider to red. Same reasoning as the AdjustSliders precedent —
 * the slider owns the interaction, the model owns the committed value.
 */

interface InkSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Starting colour (`#rrggbb`) and alpha (0..1). */
  color: string;
  opacity: number;
  /** Fired once, on confirm — never per slider frame. */
  onConfirm: (color: string, opacity: number) => void;
}

const SwatchRow = ({
  colors,
  active,
  onPick,
  label,
}: {
  colors: readonly string[];
  active: string;
  onPick: (c: string) => void;
  label: string;
}) => {
  const theme = useColors();
  if (colors.length === 0) return null;
  return (
    <View className="gap-1.5">
      <Text variant="caption" tone="muted" className="font-medium">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {colors.map((c) => (
          <Pressable
            key={c}
            onPress={() => onPick(c)}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${c}`}
            accessibilityState={{ selected: c === active }}
            className="h-8 w-8 rounded-full"
            style={{
              backgroundColor: c,
              borderWidth: c === active ? 2.5 : 1,
              borderColor: c === active ? theme.primary : theme.border,
            }}
          />
        ))}
      </View>
    </View>
  );
};

export const InkSheet = ({ visible, onClose, color, opacity, onConfirm }: InkSheetProps) => {
  const theme = useColors();
  const [h, setH] = useState(0);
  const [s, setS] = useState(100);
  const [l, setL] = useState(50);
  const [a, setA] = useState(1);
  const [recents, setRecents] = useState<string[]>([]);

  // Seed from the incoming colour each time the sheet opens, and load the
  // recents one tick later (the deferred-effect rule used across the app).
  useEffect(() => {
    if (!visible) return;
    // Deferred a tick per the set-state-in-effect rule (scanner precedent).
    const t = setTimeout(() => {
      const hsl = hexToHsl(color);
      if (hsl) {
        // Keep the existing hue for greys — see the component docblock.
        if (hsl.s > 0) setH(hsl.h);
        setS(hsl.s);
        setL(hsl.l);
      }
      setA(opacity);
      void listInkRecents().then(setRecents);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-seed on open only
  }, [visible]);

  const preview = hslToHex(h, s, l);

  const pick = (c: string) => {
    const hsl = hexToHsl(c);
    if (!hsl) return;
    if (hsl.s > 0) setH(hsl.h);
    setS(hsl.s);
    setL(hsl.l);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Ink colour">
      <View className="gap-4 pb-2">
        <View className="flex-row items-center gap-3">
          <View
            className="h-12 w-12 rounded-xl"
            style={{ backgroundColor: preview, opacity: a, borderWidth: 1, borderColor: theme.border }}
          />
          <View className="flex-1">
            <Text variant="body-sm" className="font-semibold">
              {preview}
            </Text>
            <Text variant="caption" tone="muted">
              {Math.round(a * 100)}% opacity
            </Text>
          </View>
        </View>

        <View className="gap-1">
          {[
            { key: 'hue', label: 'Hue', min: 0, max: 360, value: h, set: setH },
            { key: 'sat', label: 'Saturation', min: 0, max: 100, value: s, set: setS },
            { key: 'light', label: 'Lightness', min: 0, max: 100, value: l, set: setL },
          ].map((row) => (
            <View key={row.key} className="flex-row items-center">
              <Text variant="caption" tone="muted" className="w-24">
                {row.label}
              </Text>
              <Slider
                style={{ flex: 1, height: 36 }}
                accessibilityLabel={row.label}
                minimumValue={row.min}
                maximumValue={row.max}
                value={row.value}
                onValueChange={row.set}
                minimumTrackTintColor={theme.primary}
                maximumTrackTintColor={theme.border}
                thumbTintColor={theme.primary}
              />
            </View>
          ))}
          <View className="flex-row items-center">
            <Text variant="caption" tone="muted" className="w-24">
              Opacity
            </Text>
            <Slider
              style={{ flex: 1, height: 36 }}
              accessibilityLabel="Opacity"
              minimumValue={0.1}
              maximumValue={1}
              value={a}
              onValueChange={setA}
              minimumTrackTintColor={theme.primary}
              maximumTrackTintColor={theme.border}
              thumbTintColor={theme.primary}
            />
          </View>
        </View>

        <SwatchRow colors={INK_COLORS} active={preview} onPick={pick} label="Presets" />
        <SwatchRow colors={recents} active={preview} onPick={pick} label="Recent" />

        <Button
          title="Use this colour"
          variant="gradient"
          onPress={() => {
            onConfirm(preview, a);
            onClose();
          }}
        />
      </View>
    </BottomSheet>
  );
};
