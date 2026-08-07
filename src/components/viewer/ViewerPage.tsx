import { Canvas, ColorMatrix, Image as SkiaImage, useImage } from '@shopify/react-native-skia';

import { View } from 'react-native';

import { themeMatrix, type ViewerTheme } from '@/lib/viewerThemes';
import { Skeleton } from '@/components/ui/Skeleton';

/**
 * One rendered page (Phase 11): the raster bitmap through an optional theme
 * color matrix (night/sepia). 'normal' skips the filter node entirely rather
 * than multiplying by identity every frame.
 */
export const ViewerPage = ({
  uri,
  width,
  height,
  theme,
}: {
  /** Rendered page bitmap; null while the render is in flight. */
  uri: string | null;
  width: number;
  height: number;
  theme: ViewerTheme;
}) => {
  const image = useImage(uri);
  if (!uri || !image) {
    return (
      <View style={{ width, height }} className="p-2">
        <Skeleton className="h-full w-full rounded-lg" />
      </View>
    );
  }
  const matrix = themeMatrix(theme);
  return (
    <Canvas style={{ width, height }}>
      <SkiaImage image={image} x={0} y={0} width={width} height={height} fit="contain">
        {matrix ? <ColorMatrix matrix={matrix} /> : null}
      </SkiaImage>
    </Canvas>
  );
};
