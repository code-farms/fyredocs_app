import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import { useColors } from '@/theme/colors';

/**
 * Generic draggable 3-column grid (Phase 14 — extracted verbatim from the
 * scanner's PageGrid so the PDF page editor can share the mechanics). No
 * external DnD dependency: long-press arms a pan gesture per cell, a
 * floating clone follows the finger, drop math maps the clone's center onto
 * the uniform grid, and the reorder commits once on release (cells then
 * settle via a layout transition — nothing animates per-frame during the
 * drag except the clone itself). Cell CONTENT is the caller's via
 * renderCell/renderClone; the structural shell (drop-target border, card,
 * press) lives here.
 *
 * Known v1 limitation: no drag-autoscroll — with 3 columns a document of
 * ~12 pages fits one screen; revisit if grids grow.
 */

const GAP = 12;
const PAD = 16;
/** Label strip below the thumbnail area. */
const CELL_EXTRA_H = 24;
const LONG_PRESS_MS = 250;

export interface CellGeometry {
  cellW: number;
  cellH: number;
  rowH: number;
  count: number;
  /** Column count — breakpoint-driven since Phase 18 (gridColumns). */
  cols: number;
  /** Height of the media area (cellH minus the label strip). */
  mediaH: number;
}

interface DraggableGridProps<T extends { id: string }> {
  items: T[];
  onReorder: (from: number, to: number) => void;
  onPressItem: (id: string) => void;
  /** Media-area aspect (height / width). Default 4/3 (portrait page). */
  cellAspect?: number;
  /** Columns; pass gridColumns(breakpoint, 'pages') — default 3. */
  cols?: number;
  renderCell: (item: T, index: number, geo: CellGeometry) => ReactNode;
  renderClone: (item: T, geo: CellGeometry) => ReactNode;
}

const slotX = (index: number, geo: CellGeometry): number => {
  'worklet';
  return PAD + (index % geo.cols) * (geo.cellW + GAP);
};

const slotY = (index: number, geo: CellGeometry): number => {
  'worklet';
  return PAD + Math.floor(index / geo.cols) * geo.rowH;
};

const indexAt = (cx: number, cy: number, geo: CellGeometry): number => {
  'worklet';
  const col = Math.min(geo.cols - 1, Math.max(0, Math.floor((cx - PAD) / (geo.cellW + GAP))));
  const rows = Math.ceil(geo.count / geo.cols);
  const row = Math.min(rows - 1, Math.max(0, Math.floor((cy - PAD) / geo.rowH)));
  return Math.min(geo.count - 1, row * geo.cols + col);
};

/** Named cell component — stable hook order under the React Compiler. */
const GridCell = ({
  id,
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
  children,
}: {
  id: string;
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
  children: ReactNode;
}) => {
  // Captured as a plain JS value for the style worklet below.
  const dropTargetColor = useColors().success;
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
      runOnJS(onDragStart)(id);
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

  const cellStyle = useAnimatedStyle(() => {
    const hovered =
      dragActive.value === 1 && hoverIndex.value === index && dragIndex.value !== index;
    return {
      opacity: dragActive.value === 1 && dragIndex.value === index ? 0.35 : 1,
      // Drop target = theme token + a scale cue, never color alone.
      borderColor: hovered ? dropTargetColor : 'transparent',
      transform: [{ scale: hovered ? 1.03 : 1 }],
    };
  });

  return (
    <Animated.View
      // Layout animations don't auto-respect the OS reduce-motion setting.
      layout={LinearTransition.duration(180).reduceMotion(ReduceMotion.System)}
      style={[{ width: geo.cellW, marginBottom: GAP }]}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[cellStyle, { borderWidth: 2, borderRadius: 14 }]}>
          <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1} actions`}
            className="overflow-hidden rounded-xl border border-border bg-card">
            {children}
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
};

export const DraggableGrid = <T extends { id: string }>({
  items,
  onReorder,
  onPressItem,
  cellAspect = 4 / 3,
  cols = 3,
  renderCell,
  renderClone,
}: DraggableGridProps<T>) => {
  const [gridW, setGridW] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);

  const dragActive = useSharedValue(0);
  const dragIndex = useSharedValue(-1);
  const hoverIndex = useSharedValue(-1);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  // onEnd + onFinalize both call onDrop — this ref makes the commit run once.
  const committedRef = useRef(true);

  const cellW = gridW > 0 ? (gridW - 2 * PAD - (cols - 1) * GAP) / cols : 0;
  const mediaH = cellW * cellAspect;
  const cellH = mediaH + CELL_EXTRA_H;
  const geo: CellGeometry = { cellW, cellH, rowH: cellH + GAP, count: items.length, mediaH, cols };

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

  const activeItem = activeId ? items.find((item) => item.id === activeId) : undefined;
  const rows = Math.ceil(items.length / cols);

  return (
    <View
      onLayout={(e) => setGridW(e.nativeEvent.layout.width)}
      style={{ minHeight: rows * geo.rowH + 2 * PAD }}>
      {gridW > 0 ? (
        <View
          className="flex-row flex-wrap"
          style={{ paddingHorizontal: PAD, paddingTop: PAD, columnGap: GAP }}>
          {items.map((item, index) => (
            <GridCell
              key={item.id}
              id={item.id}
              index={index}
              geo={geo}
              dragActive={dragActive}
              dragIndex={dragIndex}
              hoverIndex={hoverIndex}
              dragX={dragX}
              dragY={dragY}
              onPress={() => onPressItem(item.id)}
              onDragStart={handleDragStart}
              onDrop={handleDrop}>
              {renderCell(item, index, geo)}
            </GridCell>
          ))}
        </View>
      ) : null}

      {/* Floating drag clone — driven entirely on the UI thread. */}
      {activeItem ? (
        <Animated.View style={cloneStyle} pointerEvents="none">
          <View
            className="overflow-hidden rounded-xl border-2 border-primary bg-card"
            style={{ width: geo.cellW }}>
            {renderClone(activeItem, geo)}
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
};
