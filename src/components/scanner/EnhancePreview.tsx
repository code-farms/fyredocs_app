import { Canvas, Fill, ImageShader, Shader } from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';

import { getGradeEffect } from '@/lib/scanner/enhanceEngine';
import type { GradeUniforms } from '@/lib/scanner/filters';

/**
 * Live filtered preview: one Canvas whose fragment shader is the same grade
 * shader the export bake uses, so what the user sees IS what uploads.
 *
 * `uniforms` is a Reanimated derived value — slider drags mutate shared
 * values, the derived record recomputes, and Skia redraws on the UI thread
 * with zero React re-renders. That's the whole 60fps story.
 *
 * NOTE: this file imports Skia statically and must only be reached through
 * screens that checked `skiaAvailable` first (see src/app/scanner/enhance.tsx).
 */

interface Props {
  image: SkImage;
  /** Blurred illumination estimate; pass the image itself when unused. */
  background: SkImage;
  uniforms: SharedValue<GradeUniforms>;
  /** Canvas box, pre-computed by the screen to the contained image size. */
  width: number;
  height: number;
  /** Visual-only rotation badge parity with review; 90/270 swap the box upstream. */
  rotation: 0 | 90 | 180 | 270;
  /** Preview of the flipH bake. RN applies transforms right-to-left, so the
   *  mirror happens first, then rotation — matching the bake+backend order. */
  flipH?: boolean;
}

export const EnhancePreview = ({ image, background, uniforms, width, height, rotation, flipH = false }: Props) => {
  if (width <= 0 || height <= 0) return null;
  return (
    <Canvas style={{ width, height, transform: [{ rotate: `${rotation}deg` }, { scaleX: flipH ? -1 : 1 }] }}>
      <Fill>
        <Shader source={getGradeEffect()} uniforms={uniforms}>
          <ImageShader image={image} fit="contain" rect={{ x: 0, y: 0, width, height }} />
          <ImageShader image={background} fit="contain" rect={{ x: 0, y: 0, width, height }} />
        </Shader>
      </Fill>
    </Canvas>
  );
};
