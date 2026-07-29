import { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';

import { LiveDetection } from '@/lib/scanner/detectLive';
import { Quad } from '@/lib/scanner/quad';

/**
 * Draws the live-detected document quad over the camera preview.
 *
 * Detections arrive in upright frame space (normalized 0..1) at ~6 Hz; this
 * component maps them through the preview's cover-crop into view pixels and
 * smooths corner motion so the polygon glides instead of jittering between
 * detector runs. Rendering via plain state at 6 Hz is deliberate — at that
 * rate a tiny SVG re-render is cheaper than maintaining a shared-value
 * pipeline across three runtimes.
 */

interface Props {
  detection: LiveDetection | null;
  /** Upright frame dimensions the detection quad is normalized against. */
  frameWidth: number;
  frameHeight: number;
  /** Camera view size (the overlay fills the same box). */
  viewWidth: number;
  viewHeight: number;
}

/** Confidence at/above which the overlay switches from "searching" amber to locked green. */
const LOCKED_CONFIDENCE = 0.4;
/** Exponential smoothing factor per detection — higher follows faster. */
const SMOOTHING = 0.45;

const smoothQuad = (prev: Quad | null, next: Quad): Quad => {
  if (!prev) return next;
  const mix = (a: number, b: number) => a + (b - a) * SMOOTHING;
  const pt = (p: keyof Quad) => ({
    x: mix(prev[p].x, next[p].x),
    y: mix(prev[p].y, next[p].y),
  });
  return { tl: pt('tl'), tr: pt('tr'), br: pt('br'), bl: pt('bl') };
};

export const LiveQuadOverlay = ({
  detection,
  frameWidth,
  frameHeight,
  viewWidth,
  viewHeight,
}: Props) => {
  const smoothedRef = useRef<Quad | null>(null);

  const shape = useMemo(() => {
    if (!detection || detection.confidence <= 0 || frameWidth <= 0 || frameHeight <= 0) {
      smoothedRef.current = null;
      return null;
    }
    const quad = smoothQuad(smoothedRef.current, detection.quad);
    smoothedRef.current = quad;

    // Cover-crop mapping: the preview scales the frame up until it fills the
    // view and center-crops the overflow; corners must follow the same math
    // or the polygon lands beside the document.
    const scale = Math.max(viewWidth / frameWidth, viewHeight / frameHeight);
    const offsetX = (viewWidth - frameWidth * scale) / 2;
    const offsetY = (viewHeight - frameHeight * scale) / 2;
    const px = (p: { x: number; y: number }) => ({
      x: p.x * frameWidth * scale + offsetX,
      y: p.y * frameHeight * scale + offsetY,
    });
    const corners = [px(quad.tl), px(quad.tr), px(quad.br), px(quad.bl)];
    return {
      points: corners.map((c) => `${c.x},${c.y}`).join(' '),
      corners,
      locked: detection.confidence >= LOCKED_CONFIDENCE,
    };
  }, [detection, frameWidth, frameHeight, viewWidth, viewHeight]);

  if (!shape) return null;

  const color = shape.locked ? '#22c55e' : '#facc15';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={viewWidth} height={viewHeight}>
        <Polygon
          points={shape.points}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeOpacity={0.9}
          strokeWidth={2}
        />
        {shape.corners.map((c, i) => (
          <Circle key={i} cx={c.x} cy={c.y} r={5} fill={color} fillOpacity={0.9} />
        ))}
      </Svg>
    </View>
  );
};
