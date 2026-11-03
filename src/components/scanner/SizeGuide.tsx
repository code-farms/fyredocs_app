import { Text, View } from 'react-native';

import { DOC_SIZE_LABELS, DocSize } from '@/lib/scanner/quad';

/** Physical aspect ratios (height/width in portrait) per document size. */
const PORTRAIT_ASPECTS: Record<Exclude<DocSize, 'auto'>, number> = {
  a4: Math.SQRT2, // 297/210
  letter: 279.4 / 215.9,
  id: 54 / 85.6, // ID cards are landscape
  card: 50.8 / 88.9, // business cards too
};

/**
 * A framing guide for the Pro capture screen: a centered rectangle with the
 * chosen document's aspect ratio the user aligns the page inside.
 */
export const SizeGuide = ({
  size,
  viewWidth,
  viewHeight,
}: {
  size: DocSize;
  viewWidth: number;
  viewHeight: number;
}) => {
  if (size === 'auto' || viewWidth === 0 || viewHeight === 0) return null;

  const aspect = PORTRAIT_ASPECTS[size]; // h/w
  const margin = 0.86; // fill 86% of the limiting dimension

  let w = viewWidth * margin;
  let h = w * aspect;
  if (h > viewHeight * margin) {
    h = viewHeight * margin;
    w = h / aspect;
  }

  return (
    <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
      <View
        className="items-center rounded-lg border-2 border-white/80"
        style={{ width: w, height: h }}>
        <View className="mt-2 rounded-full bg-black/50 px-2 py-0.5">
          <Text className="text-xs font-medium text-white">{DOC_SIZE_LABELS[size]}</Text>
        </View>
      </View>
    </View>
  );
};
