import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { qrMatrix } from '@/lib/qr';
import { HUD } from '@/theme/colors';

/**
 * QR code rendered with react-native-svg (already a dependency — no native
 * change). Always black-on-white regardless of theme (HUD palette): scanners
 * need fixed contrast polarity, so the tile carries its own light background.
 */
export const QrCode = ({ value, size = 200 }: { value: string; size?: number }) => {
  const matrix = useMemo(() => qrMatrix(value), [value]);
  const modules = matrix.length;
  // 4-module quiet zone per the QR spec — scanners fail without it.
  const total = modules + 8;

  return (
    <View
      className="items-center justify-center rounded-2xl"
      style={{ width: size, height: size, backgroundColor: HUD.white }}
      accessibilityRole="image"
      accessibilityLabel="QR code for the share link">
      <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`}>
        {matrix.flatMap((row, r) =>
          row.map((dark, c) =>
            dark ? (
              <Rect key={`${r}-${c}`} x={c + 4} y={r + 4} width={1} height={1} fill={HUD.qrDark} />
            ) : null
          )
        )}
      </Svg>
    </View>
  );
};
