import { useMemo } from 'react';
import {
  Blur,
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Image as SkiaImage,
  Line,
  Oval,
  Path,
  Rect,
  RoundedRect,
  Text as SkiaText,
  useImage,
} from '@shopify/react-native-skia';
import type { SkFont } from '@shopify/react-native-skia';

import { getSkiaModule, skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { NOTE_FILL, REDACT_FILL } from '@/lib/annotate/inkColors';
import {
  annotationBounds,
  arrowHead,
  handlesFor,
  pointsToSvgPath,
  textBounds,
  type Annotation,
  type Pt,
} from '@/lib/annotate/model';
import {
  HANDLE_DRAW_PX,
  HANDLE_GAP_PX,
  HANDLE_MIN_SEP_PX,
} from '@/lib/annotate/handleMetrics';
import { toAbsoluteUri } from '@/lib/library/files';
import { useColors, withAlpha } from '@/theme/colors';

/**
 * Live annotation view (Phase 7): the page image plus every annotation,
 * rendered declaratively at DISPLAY resolution. The bake path in
 * lib/annotate/engine.ts re-renders the same model at full page resolution —
 * this component is preview-only and must stay visually equivalent to it.
 */

/** In-progress gesture visuals, mirrored from the editor's draft refs. */
export interface Draft {
  kind: Annotation['kind'] | null;
  points?: Pt[];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  color: string;
  strokeWidth: number;
}

const systemFont = (size: number): SkFont | null => {
  try {
    const { Skia, FontStyle } = getSkiaModule();
    const tf = Skia.FontMgr.System().matchFamilyStyle('sans-serif', FontStyle.Normal);
    return tf ? Skia.Font(tf, size) : null;
  } catch {
    return null;
  }
};

/** Named component so hook order stays stable per signature annotation. */
const SignatureImage = ({
  relPath,
  x,
  y,
  w,
  h,
}: {
  relPath: string;
  x: number;
  y: number;
  w: number;
  h: number;
}) => {
  const img = useImage(toAbsoluteUri(relPath));
  if (!img) return null;
  return <SkiaImage image={img} x={x} y={y} width={w} height={h} fit="fill" />;
};

/**
 * Selection chrome: dashed outline + resize handles (+ a rotate knob on
 * signatures). A SIBLING of the annotation list on purpose — folding it into
 * `AnnotationItem` would put a selection-dependent hook next to that
 * component's `useImage`, which is where hook order actually breaks. Mounting
 * and unmounting this whole component is free of that hazard.
 *
 * Handle geometry mirrors `handlesFor`/`handleAt` exactly: same padX, same
 * minSepX, both divided by the zoom scale so a handle is the same physical
 * size (and the same hit target) at every zoom level.
 */
const SelectionOverlay = ({
  a,
  W,
  H,
  zoom,
  color,
}: {
  a: Annotation;
  W: number;
  H: number;
  zoom: number;
  color: string;
}) => {
  const pageAspect = H / W;
  const padX = HANDLE_GAP_PX / (W * zoom);
  const minSepX = HANDLE_MIN_SEP_PX / (W * zoom);
  const b = annotationBounds(a, pageAspect);
  const r = HANDLE_DRAW_PX / zoom;
  const inset = HANDLE_GAP_PX / zoom;
  return (
    <Group>
      <Rect
        x={b.x * W - inset}
        y={b.y * H - inset}
        width={b.w * W + inset * 2}
        height={b.h * H + inset * 2}
        style="stroke"
        strokeWidth={1.5 / zoom}
        color={withAlpha(color, 0.9)}>
        <DashPathEffect intervals={[6 / zoom, 4 / zoom]} />
      </Rect>
      {handlesFor(a, pageAspect, padX, minSepX).map((h) =>
        h.id === 'rotate' ? (
          <Circle key={h.id} cx={h.x * W} cy={h.y * H} r={r} color={color} />
        ) : (
          <Rect
            key={h.id}
            x={h.x * W - r}
            y={h.y * H - r}
            width={r * 2}
            height={r * 2}
            color={color}
          />
        )
      )}
    </Group>
  );
};

const TextItem = ({
  a,
  W,
  H,
}: {
  a: Extract<Annotation, { kind: 'text' | 'note' | 'stamp' | 'date' }>;
  W: number;
  H: number;
}) => {
  const fontSize = a.fontScale * W;
  const font = useMemo(() => systemFont(fontSize), [fontSize]);
  if (!font) return null;
  const b = textBounds(a, H / W);
  const label = a.kind === 'stamp' || a.kind === 'date' ? a.text.toUpperCase() : a.text;
  const pad = fontSize * 0.35;
  return (
    <Group>
      {a.kind === 'note' ? (
        <RoundedRect
          x={a.x * W - pad}
          y={a.y * H - pad}
          width={b.w * W + pad * 2}
          height={b.h * H + pad * 2}
          r={pad}
          color={NOTE_FILL}
        />
      ) : null}
      {a.kind === 'stamp' || a.kind === 'date' ? (
        <Rect
          x={a.x * W - pad}
          y={a.y * H - pad}
          width={b.w * W + pad * 2}
          height={b.h * H + pad * 2}
          style="stroke"
          strokeWidth={Math.max(1.5, fontSize * 0.1)}
          color={a.color}
        />
      ) : null}
      <SkiaText x={a.x * W} y={a.y * H + fontSize} text={label} font={font} color={a.color} />
    </Group>
  );
};

const AnnotationItem = ({
  a,
  W,
  H,
  baseUri,
}: {
  a: Annotation;
  W: number;
  H: number;
  baseUri: string;
}) => {
  const base = useImage(a.kind === 'blur' ? baseUri : null);
  // Highlight's translucency is part of what a highlighter IS — it carries
  // its own baked 0.4 below and ignores the custom alpha.
  const alpha = a.kind === 'highlight' ? 1 : ('opacity' in a ? (a.opacity ?? 1) : 1);
  const body = renderBody();
  if (body === null) return null;
  return alpha >= 1 ? body : <Group opacity={alpha}>{body}</Group>;

  function renderBody() {
    switch (a.kind) {
    case 'pen':
    case 'highlight':
      return (
        <Path
          path={pointsToSvgPath(a.points, W, H, a.dx, a.dy)}
          color={a.color}
          style="stroke"
          strokeWidth={a.strokeWidth * W}
          strokeCap="round"
          strokeJoin="round"
          opacity={a.kind === 'highlight' ? 0.4 : 1}
          blendMode={a.kind === 'highlight' ? 'multiply' : 'srcOver'}
        />
      );
    case 'underline':
    case 'strike':
    case 'arrow': {
      const head = a.kind === 'arrow' ? arrowHead(a.x1, a.y1, a.x2, a.y2) : null;
      return (
        <Group>
          <Line
            p1={{ x: a.x1 * W, y: a.y1 * H }}
            p2={{ x: a.x2 * W, y: a.y2 * H }}
            color={a.color}
            style="stroke"
            strokeWidth={a.strokeWidth * W}
            strokeCap="round"
          />
          {head ? (
            <>
              <Line
                p1={{ x: a.x2 * W, y: a.y2 * H }}
                p2={{ x: head.hx1 * W, y: head.hy1 * H }}
                color={a.color}
                style="stroke"
                strokeWidth={a.strokeWidth * W}
                strokeCap="round"
              />
              <Line
                p1={{ x: a.x2 * W, y: a.y2 * H }}
                p2={{ x: head.hx2 * W, y: head.hy2 * H }}
                color={a.color}
                style="stroke"
                strokeWidth={a.strokeWidth * W}
                strokeCap="round"
              />
            </>
          ) : null}
        </Group>
      );
    }
    case 'rect':
      return (
        <Rect
          x={a.x * W}
          y={a.y * H}
          width={a.w * W}
          height={a.h * H}
          style="stroke"
          strokeWidth={a.strokeWidth * W}
          color={a.color}
        />
      );
    case 'ellipse':
      return (
        <Oval
          x={a.x * W}
          y={a.y * H}
          width={a.w * W}
          height={a.h * H}
          style="stroke"
          strokeWidth={a.strokeWidth * W}
          color={a.color}
        />
      );
    case 'text':
    case 'note':
    case 'stamp':
    case 'date':
      return <TextItem a={a} W={W} H={H} />;
    case 'signature': {
      const sw = a.w * W;
      const sh = a.w * a.aspect * W;
      const img = (
        <SignatureImage relPath={a.sigRelPath} x={a.x * W} y={a.y * H} w={sw} h={sh} />
      );
      // Rotation is a screen transform about the artwork's centre; the bake
      // in engine.ts does the identical canvas.rotate so the two agree.
      return a.rotation ? (
        <Group
          origin={{ x: a.x * W + sw / 2, y: a.y * H + sh / 2 }}
          transform={[{ rotate: (a.rotation * Math.PI) / 180 }]}>
          {img}
        </Group>
      ) : (
        img
      );
    }
    case 'blur':
      if (!base) return null;
      return (
        <Group clip={{ x: a.x * W, y: a.y * H, width: a.w * W, height: a.h * H }}>
          <SkiaImage image={base} x={0} y={0} width={W} height={H} fit="fill">
            <Blur blur={0.012 * W} />
          </SkiaImage>
        </Group>
      );
    case 'redact':
      return <Rect x={a.x * W} y={a.y * H} width={a.w * W} height={a.h * H} color={REDACT_FILL} />;
    }
  }
};

export const AnnotationCanvas = ({
  baseUri,
  W,
  H,
  list,
  draft,
  selectedId,
  zoom,
  zooming,
}: {
  baseUri: string;
  /** Display width/height of the letterboxed page. */
  W: number;
  H: number;
  list: Annotation[];
  draft: Draft | null;
  selectedId: string | null;
  /** Live zoom scale — handles must stay a constant SCREEN size. */
  zoom?: number;
  /** True while a two-finger gesture is running: the overlay hides rather
   *  than re-rendering the whole canvas on every pinch frame. */
  zooming?: boolean;
}) => {
  const colors = useColors();
  const base = useImage(baseUri);
  if (!skiaAvailable || !base || W <= 0 || H <= 0) return null;

  const selected = selectedId ? list.find((a) => a.id === selectedId) : null;

  return (
    <Canvas style={{ width: W, height: H }}>
      <SkiaImage image={base} x={0} y={0} width={W} height={H} fit="fill" />
      {list.map((a) => (
        <AnnotationItem key={a.id} a={a} W={W} H={H} baseUri={baseUri} />
      ))}
      {draft?.kind === 'pen' || draft?.kind === 'highlight' ? (
        <Path
          path={pointsToSvgPath(draft.points ?? [], W, H)}
          color={draft.color}
          style="stroke"
          strokeWidth={draft.strokeWidth * W}
          strokeCap="round"
          strokeJoin="round"
          opacity={draft.kind === 'highlight' ? 0.4 : 1}
        />
      ) : null}
      {draft &&
      (draft.kind === 'underline' || draft.kind === 'strike' || draft.kind === 'arrow') &&
      draft.x1 !== undefined ? (
        <Line
          p1={{ x: draft.x1! * W, y: draft.y1! * H }}
          p2={{ x: draft.x2! * W, y: draft.y2! * H }}
          color={draft.color}
          style="stroke"
          strokeWidth={draft.strokeWidth * W}
          strokeCap="round"
        />
      ) : null}
      {draft &&
      (draft.kind === 'rect' ||
        draft.kind === 'ellipse' ||
        draft.kind === 'blur' ||
        draft.kind === 'redact') &&
      draft.x1 !== undefined ? (
        <Rect
          x={Math.min(draft.x1!, draft.x2!) * W}
          y={Math.min(draft.y1!, draft.y2!) * H}
          width={Math.abs(draft.x2! - draft.x1!) * W}
          height={Math.abs(draft.y2! - draft.y1!) * H}
          style="stroke"
          strokeWidth={2}
          color={draft.kind === 'redact' ? REDACT_FILL : draft.color}
        />
      ) : null}
      {selected && !zooming ? (
        <SelectionOverlay a={selected} W={W} H={H} zoom={zoom ?? 1} color={colors.primary} />
      ) : null}
    </Canvas>
  );
};
