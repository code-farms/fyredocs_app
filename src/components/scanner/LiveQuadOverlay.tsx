import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';

import { LiveDetection } from '@/lib/scanner/detectLive';
import { HUD } from '@/theme/colors';

/**
 * Draws the live-detected document quad over the camera preview.
 *
 * Pure: detections arrive already smoothed (VisionProCamera applies
 * exponential smoothing in its detection callback, where mutable state is
 * legal), in upright frame space (normalized 0..1) at ~6 Hz. This component
 * only maps them through the preview's cover-crop into view pixels.
 * Rendering via plain props at 6 Hz is deliberate — at that rate a tiny SVG
 * re-render is cheaper than maintaining a shared-value pipeline across three
 * runtimes.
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

export const LiveQuadOverlay = ({
  detection,
  frameWidth,
  frameHeight,
  viewWidth,
  viewHeight,
}: Props) => {
  if (!detection || detection.confidence <= 0 || frameWidth <= 0 || frameHeight <= 0) return null;

  // Cover-crop mapping: the preview scales the frame up until it fills the
  // view and center-crops the overflow; corners must follow the same math or
  // the polygon lands beside the document.
  const scale = Math.max(viewWidth / frameWidth, viewHeight / frameHeight);
  const offsetX = (viewWidth - frameWidth * scale) / 2;
  const offsetY = (viewHeight - frameHeight * scale) / 2;
  const px = (p: { x: number; y: number }) => ({
    x: p.x * frameWidth * scale + offsetX,
    y: p.y * frameHeight * scale + offsetY,
  });
  const quad = detection.quad;
  const corners = [px(quad.tl), px(quad.tr), px(quad.br), px(quad.bl)];
  const points = corners.map((c) => `${c.x},${c.y}`).join(' ');
  const color = detection.confidence >= LOCKED_CONFIDENCE ? HUD.locked : HUD.searching;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={viewWidth} height={viewHeight}>
        <Polygon
          points={points}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeOpacity={0.9}
          strokeWidth={2}
        />
        {corners.map((c, i) => (
          <Circle key={i} cx={c.x} cy={c.y} r={5} fill={color} fillOpacity={0.9} />
        ))}
      </Svg>
    </View>
  );
};
