import { useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Canvas, Path } from '@shopify/react-native-skia';

import { getSkiaModule, makeSurface, skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { pointsToSvgPath, type Pt } from '@/lib/annotate/model';
import { HUD } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';

/**
 * Draw-your-signature pad (Phase 7). Strokes live in React state and
 * gestures run on the JS thread (runOnJS) — a signature pad is a small
 * canvas, so per-event re-render is affordable and keeps the code free of
 * worklet/host-object juggling. Export crops to the ink bounds and returns
 * a TRANSPARENT PNG: white pad pixels are never exported, so signatures
 * composite cleanly onto any page.
 */

const PAD_HEIGHT = 220;
/** Export resolution multiplier over the on-screen pad. */
const EXPORT_SCALE = 3;
const STROKE_PX = 3;

export interface SignatureExport {
  pngBase64: string;
  width: number;
  height: number;
}

export const SignaturePad = ({
  onDone,
  onCancel,
}: {
  onDone: (sig: SignatureExport) => void;
  onCancel: () => void;
}) => {
  const [strokes, setStrokes] = useState<Pt[][]>([]);
  const [current, setCurrent] = useState<Pt[] | null>(null);

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin((e) => {
      setCurrent([{ x: e.x, y: e.y }]);
    })
    .onUpdate((e) => {
      setCurrent((prev) => (prev ? [...prev, { x: e.x, y: e.y }] : prev));
    })
    .onFinalize(() => {
      setCurrent((prev) => {
        if (prev && prev.length > 1) setStrokes((s) => [...s, prev]);
        return null;
      });
    });

  const exportPng = (): SignatureExport | null => {
    if (!skiaAvailable || strokes.length === 0) return null;
    const { Skia, PaintStyle, StrokeCap, StrokeJoin, ImageFormat } = getSkiaModule();

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of strokes) {
      for (const p of s) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const pad = STROKE_PX * 2;
    const w = Math.max(1, Math.ceil((maxX - minX + pad * 2) * EXPORT_SCALE));
    const h = Math.max(1, Math.ceil((maxY - minY + pad * 2) * EXPORT_SCALE));
    const surface = makeSurface(w, h);
    if (!surface) return null;

    try {
      const canvas = surface.getCanvas();
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeCap(StrokeCap.Round);
      paint.setStrokeJoin(StrokeJoin.Round);
      paint.setStrokeWidth(STROKE_PX * EXPORT_SCALE);
      paint.setColor(Skia.Color(HUD.qrDark));
      for (const s of strokes) {
        const path = Skia.Path.MakeFromSVGString(
          pointsToSvgPath(
            s.map((p) => ({ x: p.x - minX + pad, y: p.y - minY + pad })),
            EXPORT_SCALE,
            EXPORT_SCALE
          )
        );
        if (path) canvas.drawPath(path, paint);
      }
      const snapshot = surface.makeImageSnapshot();
      const detached = snapshot.makeNonTextureImage() ?? snapshot;
      const base64 = detached.encodeToBase64(ImageFormat.PNG, 100);
      if (detached !== snapshot) detached.dispose();
      snapshot.dispose();
      if (!base64) return null;
      return { pngBase64: base64, width: w, height: h };
    } finally {
      surface.dispose();
    }
  };

  return (
    <View>
      <GestureDetector gesture={pan}>
        <View
          className="overflow-hidden rounded-2xl border border-border"
          style={{ height: PAD_HEIGHT, backgroundColor: HUD.white }}
          accessibilityLabel="Signature drawing area">
          <Canvas style={{ flex: 1 }}>
            {[...strokes, ...(current ? [current] : [])].map((s, i) => (
              <Path
                key={i}
                path={pointsToSvgPath(s)}
                color={HUD.qrDark}
                style="stroke"
                strokeWidth={STROKE_PX}
                strokeCap="round"
                strokeJoin="round"
              />
            ))}
          </Canvas>
        </View>
      </GestureDetector>
      <Text variant="caption" tone="muted" className="mt-2 text-center">
        Sign with your finger
      </Text>
      <View className="mt-3 flex-row gap-2">
        <View className="flex-1">
          <Button title="Cancel" variant="ghost" onPress={onCancel} />
        </View>
        <View className="flex-1">
          <Button
            title="Clear"
            variant="outline"
            disabled={strokes.length === 0 && !current}
            onPress={() => {
              setCurrent(null);
              setStrokes([]);
            }}
          />
        </View>
        <View className="flex-1">
          <Button
            title="Use"
            variant="gradient"
            disabled={strokes.length === 0}
            onPress={() => {
              const sig = exportPng();
              if (sig) onDone(sig);
            }}
          />
        </View>
      </View>
    </View>
  );
};
