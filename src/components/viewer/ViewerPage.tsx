import { Canvas, ColorMatrix, Image as SkiaImage, Rect, useImage } from '@shopify/react-native-skia';

import { View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';

import { containBox, rectToContainer, type NormalizedRect } from '@/lib/pdf/oracle/oracleMath';
import { themeMatrix, type ResolvedViewerTheme } from '@/lib/viewerThemes';
import { useColors, withAlpha } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';

/**
 * One rendered page (Phase 11): the raster bitmap through an optional theme
 * color matrix (night/sepia). 'normal' skips the filter node entirely rather
 * than multiplying by identity every frame.
 *
 * Progressive render (Phase 17): while the full-res render is in flight, a
 * low-res thumbnail draws in its place through the SAME theme path — a real
 * page immediately instead of a skeleton, at the cost of a moment of blur.
 *
 * Search highlights (Phase 12): normalized rects from the pdf.js oracle,
 * drawn as siblings of the image INSIDE the same Canvas — they inherit
 * pinch-zoom (the Canvas sits inside ZoomablePage's transform) and are NOT
 * night/sepia-inverted (the ColorMatrix is a child of the image node, never
 * the canvas). Placement goes through the contain box computed from the
 * DECODED bitmap: the viewer sizes every cell from one document-wide aspect,
 * so on a mixed-size document `fit="contain"` insets the drawn image, and a
 * rect placed against the cell would sit off the glyphs.
 */
export const ViewerPage = ({
  uri,
  placeholderUri = null,
  width,
  height,
  theme,
  failed = false,
  onRetry,
  highlights = null,
}: {
  /** Rendered page bitmap; null while the render is in flight. */
  uri: string | null;
  /** Low-res stand-in (thumb cache) shown until `uri` arrives. */
  placeholderUri?: string | null;
  width: number;
  height: number;
  theme: ResolvedViewerTheme;
  /** Render failed for THIS page (Phase 19) — the rest of the doc is fine. */
  failed?: boolean;
  onRetry?: () => void;
  /** Search-match rects, normalized 0..1 against the rendered page. */
  highlights?: NormalizedRect[] | null;
}) => {
  const colors = useColors();
  const image = useImage(uri);
  const placeholder = useImage(uri ? null : placeholderUri);
  const shown = image ?? placeholder;
  if (!shown && failed) {
    return (
      <View style={{ width, height }} className="items-center justify-center p-6">
        <AlertTriangle size={28} color={colors.destructiveSubtleForeground} />
        <Text tone="muted" className="mt-2 text-center">
          This page failed to render.
        </Text>
        {onRetry ? (
          <View className="mt-3">
            <Button title="Retry" size="sm" variant="outline" onPress={onRetry} />
          </View>
        ) : null}
      </View>
    );
  }
  if (!shown) {
    return (
      <View style={{ width, height }} className="p-2">
        <Skeleton className="h-full w-full rounded-lg" />
      </View>
    );
  }
  const matrix = themeMatrix(theme);
  // Contain box from the DECODED image, not the document-wide aspect — exact
  // even when this page's size differs from page 0's.
  const box =
    highlights && highlights.length > 0
      ? containBox(shown.width(), shown.height(), width, height)
      : null;
  return (
    <Canvas style={{ width, height }}>
      <SkiaImage image={shown} x={0} y={0} width={width} height={height} fit="contain">
        {matrix ? <ColorMatrix matrix={matrix} /> : null}
      </SkiaImage>
      {box
        ? highlights!.map((r, i) => {
            const p = rectToContainer(r, box);
            return (
              <Rect
                key={i}
                x={p.x}
                y={p.y}
                width={p.w}
                height={p.h}
                color={withAlpha(colors.primary, 0.35)}
              />
            );
          })
        : null}
    </Canvas>
  );
};
