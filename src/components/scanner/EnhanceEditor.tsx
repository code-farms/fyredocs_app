import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Switch, Text, View } from 'react-native';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import type { SkImage } from '@shopify/react-native-skia';

import { ScanPage } from '@/context/ScanSessionContext';
import { lightColors } from '@/theme/colors';
import {
  PREVIEW_MAX_EDGE,
  THUMB_EDGE,
  downscaleImage,
  loadImage,
  makeBackgroundImage,
  sharpenStepFor,
} from '@/lib/scanner/enhanceEngine';
import { FilterId, PageEnhancement, defaultEnhancement, resolveGradeUniforms } from '@/lib/scanner/filters';
import { AdjustSliders, AdjustmentValues } from '@/components/scanner/AdjustSliders';
import { EnhancePreview } from '@/components/scanner/EnhancePreview';
import { FilterCarousel } from '@/components/scanner/FilterCarousel';
import { Button } from '@/components/ui/Button';

/**
 * The enhance editor: live filtered preview + filter carousel + adjustment
 * sliders + cleanup toggles. All processing is on-device Skia — fully
 * functional offline.
 *
 * State split, and why: the FILTER and TOGGLES live in React state (they
 * change rarely and re-render the carousel selection), while the five SLIDERS
 * live in Reanimated shared values consumed by the preview's derived uniforms
 * — a drag repaints the Skia canvas on the UI thread without a single React
 * render. Only Apply reads everything back into one PageEnhancement.
 *
 * NOTE: imports Skia statically — must stay behind the `skiaAvailable` guard
 * in src/app/scanner/enhance.tsx.
 */

interface Props {
  page: ScanPage;
  onApply: (enhancement: PageEnhancement) => void;
  onApplyAll: (enhancement: PageEnhancement) => void;
}

interface LoadedImages {
  preview: SkImage;
  previewBackground: SkImage;
  thumb: SkImage;
  thumbBackground: SkImage;
}

export const EnhanceEditor = ({ page, onApply, onApplyAll }: Props) => {
  const initial = page.enhancement ?? defaultEnhancement();

  const [images, setImages] = useState<LoadedImages | null>(null);
  const [filter, setFilter] = useState<FilterId>(initial.filter);
  const [noiseReduction, setNoiseReduction] = useState(initial.noiseReduction);
  const [shadowRemoval, setShadowRemoval] = useState(initial.shadowRemoval);
  const [backgroundClean, setBackgroundClean] = useState(initial.backgroundClean);
  const [borderCleanup, setBorderCleanup] = useState(initial.borderCleanup);
  const [flipH, setFlipH] = useState(initial.flipH);
  const [previewBox, setPreviewBox] = useState({ width: 0, height: 0 });

  const brightness = useSharedValue(initial.brightness);
  const contrast = useSharedValue(initial.contrast);
  const sharpness = useSharedValue(initial.sharpness);
  const saturation = useSharedValue(initial.saturation);
  const whiteBalance = useSharedValue(initial.whiteBalance);
  const sliders: AdjustmentValues = { brightness, contrast, sharpness, saturation, whiteBalance };

  // Decode once per page: preview-res working image, its illumination
  // estimate, and the small carousel snapshot. Everything is disposed on
  // unmount — Skia images hold native memory the GC can't see.
  useEffect(() => {
    let alive = true;
    const owned: SkImage[] = [];
    void (async () => {
      const full = await loadImage(page.uri);
      if (!full) return;
      const preview = downscaleImage(full, PREVIEW_MAX_EDGE) ?? full;
      if (preview !== full) {
        owned.push(preview);
        full.dispose();
      } else {
        owned.push(full);
      }
      const previewBackground = makeBackgroundImage(preview) ?? preview;
      if (previewBackground !== preview) owned.push(previewBackground);
      const thumb = downscaleImage(preview, THUMB_EDGE) ?? preview;
      if (thumb !== preview) owned.push(thumb);
      const thumbBackground = makeBackgroundImage(thumb) ?? thumb;
      if (thumbBackground !== thumb) owned.push(thumbBackground);

      if (!alive) {
        owned.forEach((img) => img.dispose());
        return;
      }
      setImages({ preview, previewBackground, thumb, thumbBackground });
    })();
    return () => {
      alive = false;
      owned.forEach((img) => img.dispose());
    };
  }, [page.uri]);

  // Canvas box: contain-fit the (possibly rotated) image into the measured
  // area so the shader never renders letterbox bands.
  const canvasSize = useMemo(() => {
    if (!images || previewBox.width <= 0 || previewBox.height <= 0) return { width: 0, height: 0 };
    const rotated = page.rotation === 90 || page.rotation === 270;
    const imgW = rotated ? images.preview.height() : images.preview.width();
    const imgH = rotated ? images.preview.width() : images.preview.height();
    const scale = Math.min(previewBox.width / imgW, previewBox.height / imgH);
    // The Canvas itself stays unrotated-shaped; the rotation transform is
    // visual. For 90/270 the box is sized for the rotated footprint.
    const w = (rotated ? imgH : imgW) * scale;
    const h = (rotated ? imgW : imgH) * scale;
    return { width: Math.floor(w), height: Math.floor(h) };
  }, [images, previewBox, page.rotation]);

  const autoParams = page.autoParams;
  const sharpenStep = sharpenStepFor(Math.max(canvasSize.width, canvasSize.height, 1));

  const uniforms = useDerivedValue(
    () =>
      resolveGradeUniforms(
        {
          filter,
          brightness: brightness.value,
          contrast: contrast.value,
          sharpness: sharpness.value,
          saturation: saturation.value,
          whiteBalance: whiteBalance.value,
          noiseReduction,
          shadowRemoval,
          backgroundClean,
          borderCleanup,
          flipH,
        },
        autoParams,
        sharpenStep
      ),
    [filter, noiseReduction, shadowRemoval, backgroundClean, borderCleanup, flipH, autoParams, sharpenStep]
  );

  const buildEnhancement = useCallback(
    (): PageEnhancement => ({
      filter,
      brightness: brightness.value,
      contrast: contrast.value,
      sharpness: sharpness.value,
      saturation: saturation.value,
      whiteBalance: whiteBalance.value,
      noiseReduction,
      shadowRemoval,
      backgroundClean,
      borderCleanup,
      flipH,
    }),
    [filter, noiseReduction, shadowRemoval, backgroundClean, borderCleanup, flipH, brightness, contrast, sharpness, saturation, whiteBalance]
  );

  const toggles: { label: string; value: boolean; set: (v: boolean) => void }[] = [
    { label: 'Noise reduction', value: noiseReduction, set: setNoiseReduction },
    { label: 'Shadow removal', value: shadowRemoval, set: setShadowRemoval },
    { label: 'Clean background', value: backgroundClean, set: setBackgroundClean },
    { label: 'Trim borders', value: borderCleanup, set: setBorderCleanup },
    { label: 'Flip horizontal', value: flipH, set: setFlipH },
  ];

  return (
    <View className="flex-1 bg-background">
      <View
        className="flex-1 items-center justify-center bg-black/90"
        onLayout={(e) => setPreviewBox(e.nativeEvent.layout)}>
        {images ? (
          <EnhancePreview
            image={images.preview}
            background={images.previewBackground}
            flipH={flipH}
            uniforms={uniforms}
            width={canvasSize.width}
            height={canvasSize.height}
            rotation={page.rotation}
          />
        ) : (
          <ActivityIndicator color={lightColors.brand400} />
        )}
      </View>

      <ScrollView className="max-h-[300px]" contentContainerClassName="py-3">
        {images ? (
          <FilterCarousel
            thumb={images.thumb}
            thumbBackground={images.thumbBackground}
            autoParams={autoParams}
            selected={filter}
            onSelect={setFilter}
          />
        ) : null}

        <View className="mt-3">
          <AdjustSliders
            values={sliders}
            onCommit={() => {
              // Values already live in the shared values the preview reads;
              // commit happens when the user taps Apply.
            }}
          />
        </View>

        <View className="mt-1 flex-row flex-wrap gap-x-6 gap-y-1 px-4">
          {toggles.map((t) => (
            <View key={t.label} className="flex-row items-center gap-2">
              <Switch value={t.value} onValueChange={t.set} />
              <Text className="text-xs text-foreground">{t.label}</Text>
            </View>
          ))}
        </View>

        <View className="mt-3 gap-2 px-4">
          <Button title="Apply" onPress={() => onApply(buildEnhancement())} />
          <Button
            title="Apply to all pages"
            variant="outline"
            onPress={() => onApplyAll(buildEnhancement())}
          />
        </View>
      </ScrollView>
    </View>
  );
};
