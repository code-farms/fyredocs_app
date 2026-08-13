import { memo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Canvas, Fill, ImageShader, Shader } from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import { Check } from 'lucide-react-native';

import { useColors } from '@/theme/colors';

import { getGradeEffect, sharpenStepFor } from '@/lib/scanner/enhanceEngine';
import {
  AutoEnhanceParams,
  FILTER_LABELS,
  FILTER_ORDER,
  FilterId,
  defaultEnhancement,
  resolveGradeUniforms,
} from '@/lib/scanner/filters';

/**
 * Horizontal strip of live filter thumbnails — every tile runs the real grade
 * shader on a ~160px snapshot of the page, so the previews are truthful, not
 * canned example art. Tiles render once (static uniforms) and are memoized;
 * only the selection ring re-renders on tap.
 *
 * NOTE: imports Skia statically — reach it only behind a `skiaAvailable` check.
 */

const TILE_W = 72;
const TILE_H = 96;

interface Props {
  /** Small (≈160px long edge) snapshot of the page. */
  thumb: SkImage;
  /** Blurred illumination estimate of the same snapshot. */
  thumbBackground: SkImage;
  autoParams?: AutoEnhanceParams;
  selected: FilterId;
  onSelect: (filter: FilterId) => void;
}

const FilterTile = memo(
  ({
    filter,
    thumb,
    thumbBackground,
    autoParams,
  }: {
    filter: FilterId;
    thumb: SkImage;
    thumbBackground: SkImage;
    autoParams?: AutoEnhanceParams;
  }) => {
    const uniforms = resolveGradeUniforms(
      { ...defaultEnhancement(), filter },
      autoParams,
      sharpenStepFor(Math.max(TILE_W, TILE_H))
    );
    return (
      <Canvas style={{ width: TILE_W, height: TILE_H }}>
        <Fill>
          <Shader source={getGradeEffect()} uniforms={uniforms}>
            <ImageShader image={thumb} fit="cover" rect={{ x: 0, y: 0, width: TILE_W, height: TILE_H }} />
            <ImageShader
              image={thumbBackground}
              fit="cover"
              rect={{ x: 0, y: 0, width: TILE_W, height: TILE_H }}
            />
          </Shader>
        </Fill>
      </Canvas>
    );
  }
);
FilterTile.displayName = 'FilterTile';

export const FilterCarousel = ({ thumb, thumbBackground, autoParams, selected, onSelect }: Props) => {
  const colors = useColors();
  return (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-4">
    {FILTER_ORDER.map((filter) => (
      <Pressable
        key={filter}
        onPress={() => onSelect(filter)}
        accessibilityRole="radio"
        accessibilityLabel={FILTER_LABELS[filter]}
        accessibilityState={{ checked: selected === filter, selected: selected === filter }}
        className="items-center">
        <View
          className={`overflow-hidden rounded-xl border-2 ${
            selected === filter ? 'border-primary' : 'border-transparent'
          }`}>
          <FilterTile
            filter={filter}
            thumb={thumb}
            thumbBackground={thumbBackground}
            autoParams={autoParams}
          />
          {/* Selection is never color-alone: the ring gets a check badge. */}
          {selected === filter ? (
            <View
              className="absolute right-1 top-1 h-4 w-4 items-center justify-center rounded-full bg-primary"
              pointerEvents="none">
              <Check size={11} color={colors.primaryForeground} strokeWidth={3} />
            </View>
          ) : null}
        </View>
        <Text
          className={`mt-1 text-xs ${
            selected === filter ? 'font-semibold text-primary' : 'text-muted-foreground'
          }`}
          numberOfLines={1}>
          {FILTER_LABELS[filter]}
        </Text>
      </Pressable>
    ))}
  </ScrollView>
  );
};
