import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';

import { clampMids, curvedPath, type EdgeKey, type EdgeMids } from '@/lib/scanner/curve';
import { Quad, QuadPoint, clampQuad } from '@/lib/scanner/quad';
import { HUD, lightColors, withAlpha } from '@/theme/colors';

// Colors drawn OVER THE PHOTO are theme-independent by design (see the HUD
// rule in src/theme/colors.ts). The brand ramp is identical in both schemes,
// so reading it from lightColors is not a theme leak.
const EDGE_COLOR = lightColors.brand500;
const EDGE_FILL = withAlpha(lightColors.brand500, 0.14);

type CornerKey = 'tl' | 'tr' | 'br' | 'bl';
const CORNERS: CornerKey[] = ['tl', 'tr', 'br', 'bl'];

const HANDLE_R = 14;
// Magnifier geometry. 96pt at 2.5x is the smallest loupe that still shows enough
// surrounding context to place a corner on a document edge — the corner being
// dragged sits under the user's fingertip, so without magnification it is hidden by
// the finger itself.
const LOUPE_SIZE = 96;
const LOUPE_ZOOM = 2.5;

/**
 * Builds the four per-corner PanResponders. Module-scope on purpose: the
 * gesture callbacks read mutable refs, which is legal in event handlers but
 * not in render — keeping the factory outside the component makes that
 * boundary explicit (and keeps render free of ref access). Called once per
 * mount from a lazy state initializer.
 */
const createCornerResponders = (
  quadRef: React.RefObject<Quad>,
  displayRef: React.RefObject<{ x: number; y: number; w: number; h: number }>,
  onChangeRef: React.RefObject<(quad: Quad) => void>,
  dragState: React.RefObject<{ corner: CornerKey; startQuad: Quad } | null>,
  setActive: (corner: CornerKey | null) => void
) => {
  const make = (corner: CornerKey) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragState.current = { corner, startQuad: quadRef.current };
        setActive(corner);
      },
      onPanResponderMove: (_evt, gesture) => {
        const state = dragState.current;
        const disp = displayRef.current;
        if (!state || !disp.w || !disp.h) return;
        const start = state.startQuad[state.corner];
        const next: QuadPoint = {
          x: start.x + gesture.dx / disp.w,
          y: start.y + gesture.dy / disp.h,
        };
        onChangeRef.current(clampQuad({ ...quadRef.current, [state.corner]: next }));
      },
      onPanResponderRelease: () => {
        dragState.current = null;
        setActive(null);
      },
      onPanResponderTerminate: () => {
        dragState.current = null;
        setActive(null);
      },
    });
  return {
    tl: make('tl'),
    tr: make('tr'),
    br: make('br'),
    bl: make('bl'),
  } as Record<CornerKey, ReturnType<typeof PanResponder.create>>;
};

/** Midpoint-handle PanResponders for the curved crop — same ref pattern as
 *  createCornerResponders (created once, reading current values via refs). */
const createMidResponders = (
  midsRef: React.RefObject<EdgeMids | undefined>,
  displayRef: React.RefObject<{ x: number; y: number; w: number; h: number }>,
  onMidsChangeRef: React.RefObject<((m: EdgeMids) => void) | undefined>,
  dragState: React.RefObject<{ edge: EdgeKey; start: EdgeMids } | null>,
  setActive: (key: EdgeKey | null) => void
) => {
  const make = (edge: EdgeKey) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        if (!midsRef.current) return;
        dragState.current = { edge, start: midsRef.current };
        setActive(edge);
      },
      onPanResponderMove: (_evt, gesture) => {
        const state = dragState.current;
        const disp = displayRef.current;
        const mids = midsRef.current;
        if (!state || !mids || !disp.w || !disp.h) return;
        const start = state.start[state.edge];
        onMidsChangeRef.current?.(
          clampMids({ ...mids, [state.edge]: { x: start.x + gesture.dx / disp.w, y: start.y + gesture.dy / disp.h } })
        );
      },
      onPanResponderRelease: () => {
        dragState.current = null;
        setActive(null);
      },
      onPanResponderTerminate: () => {
        dragState.current = null;
        setActive(null);
      },
    });
  return { top: make('top'), right: make('right'), bottom: make('bottom'), left: make('left') } as Record<
    EdgeKey,
    ReturnType<typeof PanResponder.create>
  >;
};

const EDGE_KEYS: EdgeKey[] = ['top', 'right', 'bottom', 'left'];

interface CornerEditorProps {
  imageUri: string;
  /** Decoded image pixel dimensions. */
  imageWidth: number;
  imageHeight: number;
  quad: Quad;
  onChange: (quad: Quad) => void;
  /** Curved crop (Phase 23 §4): when set, edges draw as curves through these
   *  midpoints and each midpoint gets its own drag handle. */
  mids?: EdgeMids;
  onMidsChange?: (mids: EdgeMids) => void;
}

/**
 * Manual crop adjustment: the photo with a draggable 4-corner quad overlay
 * and a magnifier loupe while dragging. Corners stay normalized 0..1 so they
 * map directly onto the full-res upload for the backend warp.
 */
export const CornerEditor = ({ imageUri, imageWidth, imageHeight, quad, onChange, mids, onMidsChange }: CornerEditorProps) => {
  const [container, setContainer] = useState({ w: 0, h: 0 });
  const [active, setActive] = useState<CornerKey | EdgeKey | null>(null);
  // Mirror of the quad prop. The PanResponders below are created ONCE (see the
  // note there) and would otherwise close over the quad from their creation
  // render — so a second drag would move the corner from its original position
  // rather than where it was left. Reading through this ref keeps them seeing
  // current values without being recreated. Written post-commit (refs must not
  // be written during render); gesture events always arrive after the commit
  // that delivered the new quad, so the callbacks never read a stale value.
  const quadRef = useRef(quad);
  useEffect(() => {
    quadRef.current = quad;
  }, [quad]);

  // The displayed image rect inside the container. resizeMode="contain" letterboxes
  // the image, so the visible rect is smaller than the container and offset within
  // it. Corner coordinates are normalized 0..1 against the IMAGE, meaning every
  // touch must be converted through this rect — using container coordinates directly
  // puts corners off by the letterbox margin, and the error grows with aspect-ratio
  // mismatch.
  const display = useMemo(() => {
    if (!container.w || !container.h || !imageWidth || !imageHeight) {
      return { x: 0, y: 0, w: 0, h: 0 };
    }
    const scale = Math.min(container.w / imageWidth, container.h / imageHeight);
    const w = imageWidth * scale;
    const h = imageHeight * scale;
    return { x: (container.w - w) / 2, y: (container.h - h) / 2, w, h };
  }, [container, imageWidth, imageHeight]);

  const toScreen = useCallback(
    (p: QuadPoint) => ({ x: display.x + p.x * display.w, y: display.y + p.y * display.h }),
    [display]
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setContainer({ w: width, h: height });
  };

  // One PanResponder per corner, created against refs so they survive
  // re-renders without re-attaching. display and onChange are mirrored into
  // refs (updated post-commit) so the responders can be created exactly once
  // — a lazy state initializer, not useMemo, because their gesture callbacks
  // read refs and must not be re-created during render.
  const dragState = useRef<{ corner: CornerKey; startQuad: Quad } | null>(null);
  const displayRef = useRef(display);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    displayRef.current = display;
  }, [display]);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // The factory never reads .current during render: it only closes the refs
  // into gesture callbacks (see createCornerResponders above), which is the
  // sanctioned use of refs — the rule just can't see through the call.
  // eslint-disable-next-line react-hooks/refs
  const [responders] = useState(() =>
    createCornerResponders(quadRef, displayRef, onChangeRef, dragState, setActive)
  );

  const midsRef = useRef(mids);
  const onMidsChangeRef = useRef(onMidsChange);
  const midDrag = useRef<{ edge: EdgeKey; start: EdgeMids } | null>(null);
  useEffect(() => {
    midsRef.current = mids;
  }, [mids]);
  useEffect(() => {
    onMidsChangeRef.current = onMidsChange;
  }, [onMidsChange]);
  // Same sanctioned ref-in-callback pattern as the corner responders.
  // eslint-disable-next-line react-hooks/refs
  const [midResponders] = useState(() =>
    createMidResponders(midsRef, displayRef, onMidsChangeRef, midDrag, setActive)
  );
  const screenQuad = useMemo(
    () => ({ tl: toScreen(quad.tl), tr: toScreen(quad.tr), br: toScreen(quad.br), bl: toScreen(quad.bl) }),
    [quad, toScreen]
  );
  const screenMids = useMemo(
    () =>
      mids
        ? { top: toScreen(mids.top), right: toScreen(mids.right), bottom: toScreen(mids.bottom), left: toScreen(mids.left) }
        : null,
    [mids, toScreen]
  );

  const screenPts = CORNERS.map((c) => ({ key: c, ...toScreen(quad[c]) }));
  const polygonPoints = screenPts.map((p) => `${p.x},${p.y}`).join(' ');

  // Magnifier loupe: a zoomed view of the image centered on the active
  // corner, positioned in the opposite half of the screen.
  const loupe = useMemo(() => {
    if (!active || !display.w) return null;
    const p = active in quad ? quad[active as CornerKey] : mids?.[active as EdgeKey];
    if (!p) return null;
    const screen = toScreen(p);
    const top = screen.y < container.h / 2 ? container.h - LOUPE_SIZE - 24 : 24;
    return {
      top,
      left: container.w / 2 - LOUPE_SIZE / 2,
      // Offset of the scaled image so the corner point sits at loupe center.
      imgLeft: LOUPE_SIZE / 2 - p.x * display.w * LOUPE_ZOOM,
      imgTop: LOUPE_SIZE / 2 - p.y * display.h * LOUPE_ZOOM,
      imgW: display.w * LOUPE_ZOOM,
      imgH: display.h * LOUPE_ZOOM,
    };
  }, [active, quad, mids, display, container, toScreen]);

  return (
    <View className="flex-1" onLayout={onLayout}>
      <Image source={{ uri: imageUri }} className="absolute inset-0" resizeMode="contain" />

      {display.w > 0 ? (
        <Svg className="absolute inset-0" width={container.w} height={container.h}>
          {screenMids ? (
            <Path d={curvedPath(screenQuad, screenMids)} fill={EDGE_FILL} stroke={EDGE_COLOR} strokeWidth={2} />
          ) : (
            <Polygon points={polygonPoints} fill={EDGE_FILL} stroke={EDGE_COLOR} strokeWidth={2} />
          )}
          {screenMids
            ? EDGE_KEYS.map((k) => (
                <Circle
                  key={`mid-${k}`}
                  cx={screenMids[k].x}
                  cy={screenMids[k].y}
                  r={active === k ? HANDLE_R - 5 : HANDLE_R - 8}
                  fill={EDGE_COLOR}
                  stroke={HUD.white}
                  strokeWidth={2}
                />
              ))
            : null}
          {/* Edge midpoint ticks for orientation (flat crop only) */}
          {screenMids ? null : screenPts.map((p, i) => {
            const q = screenPts[(i + 1) % 4];
            return (
              <Line
                key={`m${i}`}
                x1={(p.x + q.x) / 2 - 6}
                y1={(p.y + q.y) / 2}
                x2={(p.x + q.x) / 2 + 6}
                y2={(p.y + q.y) / 2}
                stroke={EDGE_COLOR}
                strokeWidth={3}
                strokeLinecap="round"
              />
            );
          })}
          {screenPts.map((p) => (
            <Circle
              key={p.key}
              cx={p.x}
              cy={p.y}
              r={active === p.key ? HANDLE_R - 3 : HANDLE_R - 5}
              fill={HUD.white}
              stroke={EDGE_COLOR}
              strokeWidth={3}
            />
          ))}
        </Svg>
      ) : null}

      {/* Invisible drag targets (bigger than the visual handles) */}
      {display.w > 0
        ? screenPts.map((p) => (
            <View
              key={`h-${p.key}`}
              {...responders[p.key].panHandlers}
              className="absolute"
              style={{
                left: p.x - HANDLE_R * 1.8,
                top: p.y - HANDLE_R * 1.8,
                width: HANDLE_R * 3.6,
                height: HANDLE_R * 3.6,
              }}
            />
          ))
        : null}

      {screenMids
        ? EDGE_KEYS.map((k) => (
            <View
              key={`mh-${k}`}
              {...midResponders[k].panHandlers}
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={`${k} edge curve handle`}
              className="absolute"
              style={{
                left: screenMids[k].x - HANDLE_R * 1.4,
                top: screenMids[k].y - HANDLE_R * 1.4,
                width: HANDLE_R * 2.8,
                height: HANDLE_R * 2.8,
              }}
            />
          ))
        : null}

      {/* Loupe */}
      {loupe ? (
        <View
          pointerEvents="none"
          className="absolute overflow-hidden rounded-full border-2 border-primary bg-black"
          style={{ top: loupe.top, left: loupe.left, width: LOUPE_SIZE, height: LOUPE_SIZE }}>
          <Image
            source={{ uri: imageUri }}
            style={{ position: 'absolute', left: loupe.imgLeft, top: loupe.imgTop, width: loupe.imgW, height: loupe.imgH }}
          />
          <View className="absolute inset-0 items-center justify-center">
            <View className="h-2 w-2 rounded-full border border-white bg-primary" />
          </View>
        </View>
      ) : null}
    </View>
  );
};
