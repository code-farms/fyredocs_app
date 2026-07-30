import { useCallback, useRef, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import type { ScanPage } from '@/context/ScanSessionContext';
import { FILTER_LABELS, isNeutralEnhancement } from '@/lib/scanner/filters';
import { HUD } from '@/theme/colors';
import { Badge } from '@/components/ui/Badge';
import { Text } from '@/components/ui/Typography';

/**
 * Draggable 3-column page grid for the scanner's page editor. No external
 * DnD dependency: long-press arms a pan gesture per cell, a floating clone
 * follows the finger, drop math maps the clone's center onto the uniform
 * grid, and the reorder commits once on release (cells then settle via a
 * layout transition — nothing animates per-frame during the drag except the
 * clone itself).
 *
 * Known v1 limitation: no drag-autoscroll — with 3 columns a session of
 * ~12 pages fits one screen; revisit if sessions grow.
 */

const COLS = 3;
const GAP = 12;
const PAD = 16;
/** Thumbnail aspect ratio (portrait page) + label strip. */
const CELL_EXTRA_H = 24;
const LONG_PRESS_MS = 250;

interface PageGridProps {
  pages: ScanPage[];
  onReorder: (from: number, to: number) => void;
  onPressPage: (id: string) => void;
}

interface CellGeometry {
  cellW: number;
  cellH: number;
  rowH: number;
  count: number;
}

const slotX = (index: number, geo: CellGeometry): number => {
  'worklet';
  return PAD + (index % COLS) * (geo.cellW + GAP);
};

const slotY = (index: number, geo: CellGeometry): number => {
  'worklet';
  return PAD + Math.floor(index / COLS) * geo.rowH;
};

const indexAt = (cx: number, cy: number, geo: CellGeometry): number => {
  'worklet';
  const col = Math.min(COLS - 1, Math.max(0, Math.floor((cx - PAD) / (geo.cellW + GAP))));
  const rows = Math.ceil(geo.count / COLS);
  const row = Math.min(rows - 1, Math.max(0, Math.floor((cy - PAD) / geo.rowH)));
  return Math.min(geo.count - 1, row * COLS + col);
};

/** Named cell component — stable hook order under the React Compiler. */
const PageCell = ({
  page,
  index,
  geo,
  dragActive,
  dragIndex,
  hoverIndex,
  dragX,
  dragY,
  onPress,
  onDragStart,
  onDrop,
}: {
  page: ScanPage;
  index: number;
  geo: CellGeometry;
  dragActive: ReturnType<typeof useSharedValue<number>>;
  dragIndex: ReturnType<typeof useSharedValue<number>>;
  hoverIndex: ReturnType<typeof useSharedValue<number>>;
  dragX: ReturnType<typeof useSharedValue<number>>;
  dragY: ReturnType<typeof useSharedValue<number>>;
  onPress: () => void;
  onDragStart: (id: string) => void;
  onDrop: (from: number, to: number) => void;
}) => {
  const pan = Gesture.Pan()
    .activateAfterLongPress(LONG_PRESS_MS)
    .onStart(() => {
      // Shared-value writes here run as gesture worklets, not render-phase
      // mutations — the immutability rule can't see the boundary.
      // eslint-disable-next-line react-hooks/immutability
      dragIndex.value = index;
      // eslint-disable-next-line react-hooks/immutability
      hoverIndex.value = index;
      // eslint-disable-next-line react-hooks/immutability
      dragX.value = slotX(index, geo);
      // eslint-disable-next-line react-hooks/immutability
      dragY.value = slotY(index, geo);
      // eslint-disable-next-line react-hooks/immutability
      dragActive.value = 1;
      runOnJS(onDragStart)(page.id);
    })
    .onUpdate((e) => {
      const x = slotX(index, geo) + e.translationX;
      const y = slotY(index, geo) + e.translationY;
      // eslint-disable-next-line react-hooks/immutability
      dragX.value = x;
      // eslint-disable-next-line react-hooks/immutability
      dragY.value = y;
      // eslint-disable-next-line react-hooks/immutability
      hoverIndex.value = indexAt(x + geo.cellW / 2, y + geo.cellH / 2, geo);
    })
    .onEnd(() => {
      runOnJS(onDrop)(dragIndex.value, hoverIndex.value);
    })
    .onFinalize(() => {
      // Cancelled or completed — either way the drag visuals must clear.
      // eslint-disable-next-line react-hooks/immutability
      dragActive.value = 0;
      runOnJS(onDrop)(-1, -1); // no-op commit; clears the clone if onEnd never fired
    });

  const cellStyle = useAnimatedStyle(() => ({
    opacity: dragActive.value === 1 && dragIndex.value === index ? 0.35 : 1,
    borderColor:
      dragActive.value === 1 && hoverIndex.value === index && dragIndex.value !== index
        ? HUD.locked
        : 'transparent',
  }));

  return (
    <Animated.View
      layout={LinearTransition.duration(180)}
      style={[{ width: geo.cellW, marginBottom: GAP }]}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[cellStyle, { borderWidth: 2, borderRadius: 14 }]}>
          <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1} actions`}
            className="overflow-hidden rounded-xl border border-border bg-card">
            <Image
              source={{ uri: page.enhancedUri ?? page.uri }}
              style={{
                width: '100%',
                height: geo.cellH - CELL_EXTRA_H,
                transform: [
                  { rotate: `${page.rotation}deg` },
                  { scaleX: page.enhancement?.flipH ? -1 : 1 },
                ],
              }}
              resizeMode="cover"
            />
            <View className="flex-row items-center justify-between px-1.5 py-1">
              <Text variant="caption" tone="muted">
                {index + 1}
              </Text>
              {page.uploadStatus === 'failed' ? (
                <Badge variant="destructive" label="!" />
              ) : page.enhancement && !isNeutralEnhancement(page.enhancement) ? (
                <Text variant="caption" tone="muted" numberOfLines={1} className="max-w-16">
                  {FILTER_LABELS[page.enhancement.filter]}
                </Text>
              ) : null}
            </View>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
};

export const PageGrid = ({ pages, onReorder, onPressPage }: PageGridProps) => {
  const [gridW, setGridW] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);

  const dragActive = useSharedValue(0);
  const dragIndex = useSharedValue(-1);
  const hoverIndex = useSharedValue(-1);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  // onEnd + onFinalize both call onDrop — this ref makes the commit run once.
  const committedRef = useRef(true);

  const cellW = gridW > 0 ? (gridW - 2 * PAD - (COLS - 1) * GAP) / COLS : 0;
  const cellH = cellW * (4 / 3) + CELL_EXTRA_H;
  const geo: CellGeometry = { cellW, cellH, rowH: cellH + GAP, count: pages.length };

  const handleDragStart = useCallback((id: string) => {
    committedRef.current = false;
    setActiveId(id);
  }, []);

  const handleDrop = useCallback(
    (from: number, to: number) => {
      if (committedRef.current) return;
      committedRef.current = true;
      setActiveId(null);
      if (from >= 0 && to >= 0 && from !== to) onReorder(from, to);
    },
    [onReorder]
  );

  const cloneStyle = useAnimatedStyle(() => ({
    position: 'absolute' as const,
    left: 0,
    top: 0,
    transform: [{ translateX: dragX.value }, { translateY: dragY.value }],
    opacity: dragActive.value === 1 ? 1 : 0,
  }));

  const activePage = activeId ? pages.find((p) => p.id === activeId) : undefined;
  const rows = Math.ceil(pages.length / COLS);

  return (
    <View
      onLayout={(e) => setGridW(e.nativeEvent.layout.width)}
      style={{ minHeight: rows * geo.rowH + 2 * PAD }}>
      {gridW > 0 ? (
        <View
          className="flex-row flex-wrap"
          style={{ paddingHorizontal: PAD, paddingTop: PAD, columnGap: GAP }}>
          {pages.map((page, index) => (
            <PageCell
              key={page.id}
              page={page}
              index={index}
              geo={geo}
              dragActive={dragActive}
              dragIndex={dragIndex}
              hoverIndex={hoverIndex}
              dragX={dragX}
              dragY={dragY}
              onPress={() => onPressPage(page.id)}
              onDragStart={handleDragStart}
              onDrop={handleDrop}
            />
          ))}
        </View>
      ) : null}

      {/* Floating drag clone — driven entirely on the UI thread. */}
      {activePage ? (
        <Animated.View style={cloneStyle} pointerEvents="none">
          <View
            className="overflow-hidden rounded-xl border-2 border-primary bg-card"
            style={{ width: geo.cellW }}>
            <Image
              source={{ uri: activePage.enhancedUri ?? activePage.uri }}
              style={{ width: '100%', height: geo.cellH - CELL_EXTRA_H }}
              resizeMode="cover"
            />
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
};
