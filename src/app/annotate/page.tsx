import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Slider from '@react-native-community/slider';
import { Stack, useLocalSearchParams } from 'expo-router';
import {
  ArrowUpRight,
  CalendarDays,
  Circle as CircleIcon,
  Droplets,
  Eraser,
  EyeOff,
  Highlighter,
  MousePointer2,
  Pen,
  PenTool,
  Plus,
  Redo2,
  Square,
  Stamp as StampIcon,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';

import { useAnnotateSession } from '@/context/AnnotateSessionContext';
import { DEFAULT_INK, HIGHLIGHT_INK, INK_COLORS } from '@/lib/annotate/inkColors';
import { pushInkRecent } from '@/lib/annotate/inkRecents';
import {
  HANDLE_GAP_PX,
  HANDLE_HIT_PX,
  HANDLE_MIN_SEP_PX,
} from '@/lib/annotate/handleMetrics';
import {
  annotationAt,
  annotationId,
  shouldFlushDraft,
  dragRect,
  handleAt,
  moveAnnotation,
  pointsBounds,
  resizeAnnotation,
  restyleAnnotation,
  rotateSignature,
  DEFAULT_FONT_SCALE,
  DEFAULT_SIGNATURE_W,
  DEFAULT_STROKE,
  HIGHLIGHT_STROKE,
  STAMP_PRESETS,
  type Annotation,
  type AnnotationKind,
  type HandleId,
  type Pt,
} from '@/lib/annotate/model';
import {
  clampPan,
  clampScale,
  MIN_ZOOM,
  pageAxisFromCanvas,
} from '@/lib/viewerMath';
import {
  BROWSE_MAX_EDGE,
  closePdf,
  openPdf,
  pdfRasterAvailable,
  releasePage,
  renderPdfPage,
} from '@/lib/pdf/raster';
import { toAbsoluteUri } from '@/lib/library/files';
import type { SavedSignature } from '@/lib/annotate/signatures';
import { formatDate } from '@/lib/format';
import { useColors, withAlpha } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { IconButton } from '@/components/ui/IconButton';
import { PromptModal } from '@/components/ui/PromptModal';
import { Text } from '@/components/ui/Typography';
import { AnnotationCanvas, type Draft } from '@/components/annotate/AnnotationCanvas';
import { InkSheet } from '@/components/annotate/InkSheet';
import { SignatureSheet } from '@/components/annotate/SignatureSheet';

/**
 * Per-page annotation editor (Phase 7). One-finger gestures drive the active
 * tool (draw / drag-rect / tap-place); select mode moves and deletes.
 * Strokes accumulate on the JS thread (SignaturePad rationale: per-event
 * re-render of a single page canvas is affordable and avoids worklet ↔ Skia
 * host-object juggling). Edits commit to the session on every change —
 * leaving the screen keeps them; Save on the overview bakes them.
 *
 * Known v1 limitation: no pinch-zoom — precision on small regions comes from
 * the page rendering at device width (150 dpi upstream).
 */

type Tool = 'select' | 'eraser' | AnnotationKind;

const TOOLS: { id: Tool; icon: LucideIcon; label: string }[] = [
  { id: 'select', icon: MousePointer2, label: 'Select' },
  { id: 'eraser', icon: Eraser, label: 'Eraser' },
  { id: 'pen', icon: Pen, label: 'Pen' },
  { id: 'highlight', icon: Highlighter, label: 'Highlight' },
  { id: 'underline', icon: Underline, label: 'Underline' },
  { id: 'strike', icon: Strikethrough, label: 'Strike-through' },
  { id: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
  { id: 'rect', icon: Square, label: 'Rectangle' },
  { id: 'ellipse', icon: CircleIcon, label: 'Ellipse' },
  { id: 'text', icon: Type, label: 'Text' },
  { id: 'note', icon: StickyNote, label: 'Sticky note' },
  { id: 'stamp', icon: StampIcon, label: 'Stamp' },
  { id: 'date', icon: CalendarDays, label: 'Date stamp' },
  { id: 'signature', icon: PenTool, label: 'Signature' },
  { id: 'blur', icon: Droplets, label: 'Blur' },
  { id: 'redact', icon: EyeOff, label: 'Redact' },
];

const DRAG_RECT_TOOLS = new Set<Tool>(['rect', 'ellipse', 'blur', 'redact']);
const LINE_TOOLS = new Set<Tool>(['underline', 'strike', 'arrow']);
const TAP_PLACE_TOOLS = new Set<Tool>(['text', 'note', 'stamp', 'date', 'signature']);
/** Tools whose output carries no ink — the colour/width row is meaningless
 *  for them and hides rather than sitting there doing nothing. */
const INKLESS_TOOLS = new Set<Tool>(['select', 'eraser', 'blur', 'redact', 'signature']);

const MIN_STROKE = DEFAULT_STROKE / 3;
const MAX_STROKE = DEFAULT_STROKE * 4;
/** Above this settled zoom the page bitmap is re-rendered sharper. */
const RERENDER_ZOOM = 1.3;
/** Android's bitmap ceiling — the same cap the viewer uses for zoom renders. */
const ZOOM_MAX_EDGE = 4096;

export default function AnnotatePageScreen() {
  const colors = useColors();
  const { page } = useLocalSearchParams<{ page: string }>();
  const pageIndex = Number(page ?? 0);
  const session = useAnnotateSession();
  const baseUri = session.pageUris[pageIndex];

  const [list, setList] = useState<Annotation[]>(session.annotations[pageIndex] ?? []);
  const pastRef = useRef<Annotation[][]>([]);
  const futureRef = useRef<Annotation[][]>([]);
  const [histDepth, setHistDepth] = useState({ past: 0, future: 0 });

  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<string>(DEFAULT_INK);
  const [stroke, setStroke] = useState<number>(DEFAULT_STROKE);
  const [opacity, setOpacity] = useState(1);
  const [inkOpen, setInkOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Two-finger gesture in flight: the selection overlay hides so the canvas
   *  doesn't re-render on every pinch frame. */
  const [zooming, setZooming] = useState(false);
  /** Settled zoom, mirrored into React only when a pinch ENDS — handles are
   *  drawn at a constant screen size, which needs the scale in render. */
  const [settledZoom, setSettledZoom] = useState(1);

  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  /** Last draft-flush timestamp — the Phase 17 per-frame re-render cap. */
  const lastFlushRef = useRef(0);

  const [textPrompt, setTextPrompt] = useState<'text' | 'note' | null>(null);
  const [stampOpen, setStampOpen] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const pendingPointRef = useRef<Pt>({ x: 0.5, y: 0.5 });

  // Display rect: the canvas is sized to the letterboxed page inside the
  // available area (CornerEditor convention), so normalized = px / disp.
  const [container, setContainer] = useState({ w: 0, h: 0 });
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  useMemo(() => {
    if (baseUri) Image.getSize(baseUri, (w, h) => setImgSize({ w, h }), () => {});
  }, [baseUri]);
  const disp = useMemo(() => {
    if (!container.w || !container.h || !imgSize.w || !imgSize.h) return { w: 0, h: 0 };
    const scale = Math.min(container.w / imgSize.w, container.h / imgSize.h);
    return { w: imgSize.w * scale, h: imgSize.h * scale };
  }, [container, imgSize]);

  /** Rendered page height / width — the conversion every width-fraction size
   *  needs before it can be treated as a normalized height. */
  const pageAspect = disp.w > 0 ? disp.h / disp.w : 1;

  const inkColor = tool === 'highlight' ? HIGHLIGHT_INK : color;
  const inkStroke = tool === 'highlight' ? HIGHLIGHT_STROKE : stroke;
  // Highlight's translucency is intrinsic to it — the custom alpha would
  // fight the multiply blend, so it keeps its own.
  const inkOpacity = tool === 'highlight' ? undefined : opacity;

  // ── Zoom (Phase 7) ──────────────────────────────────────────────────────
  // The GestureDetector stays OUTSIDE this transform, on a fixed-size
  // container: RNGH feeds the pinch handler already-inverse-transformed
  // events, so a detector inside the transform would divide the reported span
  // by the current scale and feed the scale back into itself.
  const zScale = useSharedValue(1);
  const zTx = useSharedValue(0);
  const zTy = useSharedValue(0);
  const savedScale = useSharedValue(1);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  /**
   * JS-thread mirror of the transform. Gesture callbacks run with
   * `runOnJS(true)`, and reading a SharedValue from the React runtime after a
   * UI-thread write is a synchronous blocking hop — three per pan event would
   * fight the pinch for the UI thread. The reaction pushes instead, and only
   * while the values actually move.
   */
  const viewRef = useRef({ scale: 1, tx: 0, ty: 0 });
  /** Snapshot taken at stroke start. Freezing matters: if a spring lands
   *  mid-stroke, mapping later points through a changed transform would bend
   *  the stroke. Drawing is one-finger and zooming is two, so the two can
   *  never overlap — the snapshot is at most one frame old. */
  const frozenRef = useRef({ scale: 1, tx: 0, ty: 0 });

  const syncView = (scale: number, tx: number, ty: number) => {
    viewRef.current = { scale, tx, ty };
  };
  useAnimatedReaction(
    () => ({ s: zScale.value, x: zTx.value, y: zTy.value }),
    (v) => runOnJS(syncView)(v.s, v.x, v.y)
  );

  // clampPan's bounds derive from the display size, so a relayout (rotation,
  // split view) would otherwise leave the page stranded off-centre. Deferred
  // a tick per the set-state-in-effect rule (ZoomablePage precedent).
  useEffect(() => {
    const t = setTimeout(() => {
      zScale.value = 1;
      zTx.value = 0;
      zTy.value = 0;
      savedScale.value = 1;
      savedTx.value = 0;
      savedTy.value = 0;
      setSettledZoom(1);
    }, 0);
    return () => clearTimeout(t);
  }, [disp.w, disp.h, zScale, zTx, zTy, savedScale, savedTx, savedTy]);

  /** Live stroke width during a slider drag — see the options row. */
  const strokePreview = useSharedValue(DEFAULT_STROKE);
  const strokeBarStyle = useAnimatedStyle(() => ({
    height: Math.max(2, Math.min(14, strokePreview.value * 900)),
  }));

  const zoomStyle = useAnimatedStyle(() => ({
    // Order matters — pageAxisFromCanvas inverts exactly this composition.
    transform: [{ translateX: zTx.value }, { translateY: zTy.value }, { scale: zScale.value }],
  }));

  /** Commits a new list: pushes history, publishes to the session. */
  const commit = (next: Annotation[]) => {
    pastRef.current.push(list);
    if (pastRef.current.length > 25) pastRef.current.shift();
    futureRef.current = [];
    setHistDepth({ past: pastRef.current.length, future: 0 });
    setList(next);
    session.setPageAnnotations(pageIndex, next);
  };

  const undo = () => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(list);
    setHistDepth({ past: pastRef.current.length, future: futureRef.current.length });
    setList(prev);
    session.setPageAnnotations(pageIndex, prev);
    setSelectedId(null);
  };

  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(list);
    setHistDepth({ past: pastRef.current.length, future: futureRef.current.length });
    setList(next);
    session.setPageAnnotations(pageIndex, next);
    setSelectedId(null);
  };

  /**
   * Container pixels → normalized page coords, through the frozen zoom
   * transform. At scale 1 with no pan `pageAxisFromCanvas` reduces exactly to
   * the old `v / disp` mapping, so this is backward-compatible by
   * construction (pinned in viewer.test.ts).
   */
  const norm = (x: number, y: number): Pt => {
    const v = frozenRef.current;
    return {
      x: Math.min(1, Math.max(0, pageAxisFromCanvas(x, disp.w, v.scale, v.tx))),
      y: Math.min(1, Math.max(0, pageAxisFromCanvas(y, disp.h, v.scale, v.ty))),
    };
  };

  /**
   * Drag bookkeeping. `origin` is the annotation as it was when the gesture
   * started: every frame recomputes from it plus the pointer's ABSOLUTE
   * position, so clamping at an edge or a minimum size can never eat deltas
   * and desync the annotation from the finger.
   */
  const moveRef = useRef<{
    id: string;
    origin: Annotation;
    start: Pt;
    handle: HandleId | null;
    started: boolean;
  } | null>(null);
  /** The list as the drag last computed it — published to the session once,
   *  on finalize, instead of on every pan event from inside a setState
   *  updater (which React may double-invoke). */
  const dragListRef = useRef<Annotation[] | null>(null);
  /**
   * Poisoned by any gesture that begins with — or grows to — more than one
   * pointer. Three separate garbage sources need this: a two-finger pan
   * reports its CENTROID (which jumps half the finger separation), the
   * finalize tap-place fallback would drop a text box at that centroid, and
   * RNGH's tap handler has no maximum pointer count, so a quick pinch can
   * otherwise fire a tap. Cleared only by the next clean one-finger begin, so
   * the order of tap/pan finalize callbacks does not matter.
   */
  const poisonRef = useRef(false);
  /** True once an erase gesture has pushed its single history entry. */
  const eraseRef = useRef(false);

  // Handle metrics: authored in px, converted here. Dividing by the zoom is
  // what keeps a handle the same physical size — and the same touch target —
  // at every zoom level, and it is why pinching in makes a tiny annotation's
  // handles reachable.
  const pxToX = (px: number) => (disp.w > 0 ? px / (disp.w * settledZoom) : 0);
  const hitRadiusX = pxToX(HANDLE_HIT_PX);
  const handlePadX = pxToX(HANDLE_GAP_PX);
  const handleSepX = pxToX(HANDLE_MIN_SEP_PX);

  /**
   * Deletes whatever is under the finger. Deliberately NOT a white pen: it
   * removes model objects, which is why erasing a redaction genuinely undoes
   * it rather than painting over it. A swipe erases a trail but counts as one
   * undo step.
   */
  const eraseAt = (p: Pt, isStart: boolean) => {
    if (isStart) eraseRef.current = false;
    const hit = annotationAt(list, p.x, p.y, pageAspect);
    if (!hit) return;
    const next = list.filter((a) => a.id !== hit.id);
    if (!eraseRef.current) {
      eraseRef.current = true;
      pastRef.current.push(list);
      if (pastRef.current.length > 25) pastRef.current.shift();
      futureRef.current = [];
      setHistDepth({ past: pastRef.current.length, future: 0 });
    }
    setList(next);
    session.setPageAnnotations(pageIndex, next);
    if (selectedId === hit.id) setSelectedId(null);
  };

  /**
   * Re-renders THIS page sharper once a pinch settles, so magnified text and
   * scans stay crisp instead of being an upscaled 2048px bitmap.
   *
   * Two things differ from the viewer's equivalent: the annotate flow CLOSES
   * the document after its initial render, so this has to reopen and close
   * again; and the source may be an image or a backend-rendered page, in
   * which case there is nothing to re-render and the zoom is display-only.
   */
  const rerenderRef = useRef(false);
  const rerenderedAtRef = useRef(1);
  const onZoomSettle = (scale: number) => {
    const src = session.doc;
    if (!src || src.fileType !== 'pdf' || !pdfRasterAvailable) return;
    if (scale <= RERENDER_ZOOM || scale <= rerenderedAtRef.current) return;
    if (rerenderRef.current) return;
    rerenderRef.current = true;
    void (async () => {
      const abs = toAbsoluteUri(src.filePath);
      try {
        const maxEdge = Math.min(ZOOM_MAX_EDGE, Math.round(BROWSE_MAX_EDGE * scale));
        await openPdf(abs);
        const rendered = await renderPdfPage(abs, pageIndex, maxEdge);
        const previous = session.pageUris[pageIndex];
        session.setPageUri(pageIndex, rendered.uri);
        rerenderedAtRef.current = scale;
        if (previous && previous !== rendered.uri) void releasePage(previous);
      } catch {
        // Sharper is a nicety: the existing bitmap keeps working, and a
        // failure here must never interrupt annotating.
      } finally {
        await closePdf(abs).catch(() => {});
        rerenderRef.current = false;
      }
    })();
  };

  /** Applies an ink change to the selection, or to the next-object defaults
   *  when nothing is selected. */
  const applyInk = (patch: { color?: string; opacity?: number; strokeWidth?: number }) => {
    if (patch.color !== undefined) setColor(patch.color);
    if (patch.opacity !== undefined) setOpacity(patch.opacity);
    if (patch.strokeWidth !== undefined) {
      setStroke(patch.strokeWidth);
      strokePreview.value = patch.strokeWidth;
    }
    if (!selectedId) return;
    commit(list.map((a) => (a.id === selectedId ? restyleAnnotation(a, patch) : a)));
  };

  const placeAt = (kind: Tool, p: Pt) => {
    pendingPointRef.current = p;
    if (kind === 'text' || kind === 'note') setTextPrompt(kind);
    else if (kind === 'stamp') setStampOpen(true);
    else if (kind === 'signature') setSigOpen(true);
    else if (kind === 'date') {
      commit([
        ...list,
        {
          id: annotationId(),
          kind: 'date',
          x: p.x,
          y: p.y,
          text: formatDate(new Date()),
          color,
          fontScale: DEFAULT_FONT_SCALE,
        },
      ]);
    }
  };

  // Gesture callbacks run as event handlers, not during render — the
  // react-hooks/refs rule can't see across the closure boundary (CornerEditor
  // precedent). Refs carry cross-event gesture state (draft stroke, move).
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    // One pointer only — this is what keeps drawing and pinching apart.
    // Composing with Race/Exclusive instead would NOT work: minDistance(0)
    // activates this pan on the first move event, and RNGH cancels any
    // non-simultaneous handler that tries to activate afterwards, so the
    // pinch would be permanently unreachable.
    .maxPointers(1)
    // eslint-disable-next-line react-hooks/refs
    .onBegin((e) => {
      if (disp.w <= 0) return;
      if (e.numberOfPointers !== 1) {
        poisonRef.current = true;
        return;
      }
      poisonRef.current = false;
      // Freeze the transform for the whole gesture (see frozenRef).
      frozenRef.current = { ...viewRef.current };
      const p = norm(e.x, e.y);
      if (tool === 'eraser') {
        eraseAt(p, true);
        return;
      }
      if (tool === 'select') {
        // Handles first, and only for the ALREADY-selected annotation: a
        // corner handle sits inside its own slop-expanded bounds (and often a
        // neighbour's), so body-first hit-testing would make it unreachable.
        const sel = selectedId ? list.find((a) => a.id === selectedId) : null;
        if (sel) {
          const h = handleAt(sel, p.x, p.y, pageAspect, hitRadiusX, handlePadX, handleSepX);
          if (h) {
            moveRef.current = { id: sel.id, origin: sel, start: p, handle: h, started: false };
            return;
          }
        }
        const hit = annotationAt(list, p.x, p.y, pageAspect);
        setSelectedId(hit?.id ?? null);
        moveRef.current = hit
          ? { id: hit.id, origin: hit, start: p, handle: null, started: false }
          : null;
        return;
      }
      if (tool === 'pen' || tool === 'highlight') {
        draftRef.current = { kind: tool, points: [p], color: inkColor, strokeWidth: inkStroke };
        setDraft(draftRef.current);
        return;
      }
      if (LINE_TOOLS.has(tool) || DRAG_RECT_TOOLS.has(tool)) {
        draftRef.current = {
          kind: tool as Annotation['kind'],
          x1: p.x,
          y1: p.y,
          x2: p.x,
          y2: p.y,
          color: inkColor,
          strokeWidth: inkStroke,
        };
        setDraft(draftRef.current);
      }
    })
    // eslint-disable-next-line react-hooks/refs
    .onUpdate((e) => {
      if (disp.w <= 0) return;
      // A centroid update can race ahead of the multi-touch cancel.
      if (poisonRef.current || e.numberOfPointers !== 1) return;
      const p = norm(e.x, e.y);
      if (tool === 'eraser') {
        eraseAt(p, false);
        return;
      }
      if (tool === 'select') {
        const mv = moveRef.current;
        if (!mv) return;
        if (!mv.started) {
          mv.started = true;
          pastRef.current.push(list);
          if (pastRef.current.length > 25) pastRef.current.shift();
          futureRef.current = [];
          setHistDepth({ past: pastRef.current.length, future: 0 });
        }
        // Always recomputed from the ORIGIN — never accumulated.
        let updated: Annotation;
        if (mv.handle === 'rotate' && mv.origin.kind === 'signature') {
          updated = rotateSignature(mv.origin, p.x, p.y, pageAspect);
        } else if (mv.handle) {
          updated = resizeAnnotation(mv.origin, mv.handle, p.x, p.y, pageAspect);
        } else {
          updated = moveAnnotation(mv.origin, p.x - mv.start.x, p.y - mv.start.y, pageAspect);
        }
        const next = list.map((a) => (a.id === mv.id ? updated : a));
        dragListRef.current = next;
        setList(next);
        return;
      }
      const d = draftRef.current;
      if (!d) return;
      if (d.kind === 'pen' || d.kind === 'highlight') {
        d.points!.push(p);
      } else {
        d.x2 = p.x;
        d.y2 = p.y;
      }
      // Frame-batched flush (Phase 17): points accumulate per pan event, but
      // the React+Skia re-render caps at ~60/s. NOTE: Phase 7 accepted
      // per-event re-renders for one page at device width; the worklet
      // rewrite stays deferred until pinch-zoom exists to expire that
      // assumption — this batching is the free win in the meantime.
      // eslint-disable-next-line react-hooks/purity -- gesture event handler, not render (file-wide precedent)
      const now = Date.now();
      if (shouldFlushDraft(now, lastFlushRef.current)) {
        lastFlushRef.current = now;
        setDraft({ ...d });
      }
    })
    // Deliberately onFinalize, NOT onEnd: exceeding maxPointers ENDS the
    // recognizer on iOS but CANCELS it on Android, so onEnd would fire on
    // only one platform. A partial stroke is real user intent — commit it.
    // eslint-disable-next-line react-hooks/refs
    .onFinalize((e) => {
      if (tool === 'eraser') {
        eraseRef.current = false;
        return;
      }
      if (tool === 'select') {
        // One session publish per gesture, outside any setState updater.
        if (moveRef.current?.started && dragListRef.current) {
          session.setPageAnnotations(pageIndex, dragListRef.current);
        }
        moveRef.current = null;
        dragListRef.current = null;
        return;
      }
      const d = draftRef.current;
      draftRef.current = null;
      setDraft(null);
      if (!d || disp.w <= 0) return;

      if (d.kind === 'pen' || d.kind === 'highlight') {
        const points = d.points ?? [];
        if (points.length < 2) {
          // The finalize event may carry a two-finger CENTROID, which would
          // drop a text box nowhere near the finger.
          if (TAP_PLACE_TOOLS.has(tool) && !poisonRef.current) placeAt(tool, norm(e.x, e.y));
          return;
        }
        commit([
          ...list,
          {
            id: annotationId(),
            kind: d.kind,
            points,
            dx: 0,
            dy: 0,
            color: d.color,
            strokeWidth: d.strokeWidth,
            opacity: inkOpacity,
            bounds: pointsBounds(points, d.strokeWidth),
          },
        ]);
        return;
      }
      const moved = Math.abs(d.x2! - d.x1!) > 0.005 || Math.abs(d.y2! - d.y1!) > 0.005;
      if (!moved) return;
      if (d.kind === 'underline' || d.kind === 'strike' || d.kind === 'arrow') {
        commit([
          ...list,
          {
            id: annotationId(),
            kind: d.kind,
            x1: d.x1!,
            y1: d.y1!,
            x2: d.x2!,
            y2: d.y2!,
            color: d.color,
            strokeWidth: d.strokeWidth,
            opacity: inkOpacity,
          },
        ]);
        return;
      }
      const r = dragRect(d.x1!, d.y1!, d.x2!, d.y2!);
      if (d.kind === 'rect' || d.kind === 'ellipse') {
        commit([
          ...list,
          {
            id: annotationId(),
            kind: d.kind,
            ...r,
            color: d.color,
            strokeWidth: d.strokeWidth,
            opacity: inkOpacity,
          },
        ]);
      } else if (d.kind === 'blur' || d.kind === 'redact') {
        commit([...list, { id: annotationId(), kind: d.kind, ...r }]);
      }
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    // eslint-disable-next-line react-hooks/refs
    .onEnd((e) => {
      if (disp.w <= 0) return;
      // RNGH's tap handler has NO maximum pointer count and its distance
      // checks are off by default, so without this a quick two-finger pinch
      // fires a tap — popping a text prompt on pinch release.
      if (poisonRef.current) return;
      const p = norm(e.x, e.y);
      if (TAP_PLACE_TOOLS.has(tool)) {
        placeAt(tool, p);
      } else if (tool === 'eraser') {
        eraseAt(p, true);
      } else if (tool === 'select') {
        setSelectedId(annotationAt(list, p.x, p.y, pageAspect)?.id ?? null);
      }
    });

  /** Two-finger pan. Separate from the drawing pan by POINTER COUNT, which is
   *  what makes them mutually exclusive; the composition below is
   *  Simultaneous precisely so neither cancels the other. */
  const zoomPan = Gesture.Pan()
    .minPointers(2)
    .maxPointers(2)
    .averageTouches(true)
    .onStart(() => {
      // eslint-disable-next-line react-hooks/immutability
      savedTx.value = zTx.value;
      // eslint-disable-next-line react-hooks/immutability
      savedTy.value = zTy.value;
      runOnJS(setZooming)(true);
    })
    .onUpdate((e) => {
      // eslint-disable-next-line react-hooks/immutability
      zTx.value = clampPan(savedTx.value + e.translationX, disp.w, zScale.value);
      // eslint-disable-next-line react-hooks/immutability
      zTy.value = clampPan(savedTy.value + e.translationY, disp.h, zScale.value);
    })
    .onFinalize(() => {
      runOnJS(setZooming)(false);
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      // eslint-disable-next-line react-hooks/immutability
      savedScale.value = zScale.value;
      // eslint-disable-next-line react-hooks/immutability
      savedTx.value = zTx.value;
      // eslint-disable-next-line react-hooks/immutability
      savedTy.value = zTy.value;
      runOnJS(setZooming)(true);
    })
    .onUpdate((e) => {
      const next = clampScale(savedScale.value * e.scale);
      const ratio = next / (savedScale.value || 1);
      // eslint-disable-next-line react-hooks/immutability
      zScale.value = next;
      // eslint-disable-next-line react-hooks/immutability
      zTx.value = clampPan(savedTx.value * ratio, disp.w, next);
      // eslint-disable-next-line react-hooks/immutability
      zTy.value = clampPan(savedTy.value * ratio, disp.h, next);
    })
    // eslint-disable-next-line react-hooks/refs -- gesture callback, not render
    .onEnd(() => {
      if (zScale.value <= MIN_ZOOM + 0.02) {
        // Snap back rather than leaving a 1.01× "zoomed" state that blocks
        // nothing but keeps the overlay re-rendering.
        // eslint-disable-next-line react-hooks/immutability
        zScale.value = withTiming(MIN_ZOOM);
        // eslint-disable-next-line react-hooks/immutability
        zTx.value = withTiming(0);
        // eslint-disable-next-line react-hooks/immutability
        zTy.value = withTiming(0);
        runOnJS(setSettledZoom)(1);
        runOnJS(onZoomSettle)(1);
      } else {
        runOnJS(setSettledZoom)(zScale.value);
        runOnJS(onZoomSettle)(zScale.value);
      }
    })
    .onFinalize(() => {
      runOnJS(setZooming)(false);
    });

  // Simultaneous, NOT Race/Exclusive: the drawing pan activates immediately
  // (minDistance 0) and RNGH cancels non-simultaneous handlers that try to
  // activate afterwards, which would make the pinch unreachable forever.
  // Exclusivity between drawing and zooming comes from the pointer counts.
  const gesture = Gesture.Simultaneous(Gesture.Exclusive(pan, tap), pinch, zoomPan);

  const deleteSelected = () => {
    if (!selectedId) return;
    commit(list.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  const addText = (kind: 'text' | 'note', value: string) => {
    const text = value.trim();
    if (!text) return;
    const p = pendingPointRef.current;
    commit([
      ...list,
      { id: annotationId(), kind, x: p.x, y: p.y, text, color, fontScale: DEFAULT_FONT_SCALE },
    ]);
  };

  const addSignature = (sig: SavedSignature) => {
    const p = pendingPointRef.current;
    commit([
      ...list,
      {
        id: annotationId(),
        kind: 'signature',
        x: Math.min(p.x, 1 - DEFAULT_SIGNATURE_W),
        y: p.y,
        w: DEFAULT_SIGNATURE_W,
        aspect: sig.aspect,
        sigRelPath: sig.relPath,
      },
    ]);
    setSigOpen(false);
  };

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: `Page ${pageIndex + 1}`,
          headerRight: () => (
            <View className="flex-row gap-1">
              <IconButton icon={Undo2} label="Undo" size="sm" disabled={histDepth.past === 0} onPress={undo} />
              <IconButton icon={Redo2} label="Redo" size="sm" disabled={histDepth.future === 0} onPress={redo} />
            </View>
          ),
        }}
      />

      {/* Canvas area */}
      <View
        className="flex-1 items-center justify-center"
        onLayout={(e) => setContainer({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {baseUri && disp.w > 0 ? (
          // The detector stays on this FIXED-size view; only the inner view
          // is transformed (see the zoom block above for why).
          <GestureDetector gesture={gesture}>
            <View style={{ width: disp.w, height: disp.h, overflow: 'hidden' }}>
              <Animated.View style={[{ width: disp.w, height: disp.h }, zoomStyle]}>
                <AnnotationCanvas
                  baseUri={baseUri}
                  W={disp.w}
                  H={disp.h}
                  list={list}
                  draft={draft}
                  selectedId={selectedId}
                  zoom={settledZoom}
                  zooming={zooming}
                />
              </Animated.View>
            </View>
          </GestureDetector>
        ) : (
          <Text tone="muted">Loading page…</Text>
        )}
      </View>

      {/* Options row — hidden for tools that carry no ink, and editing the
          SELECTION when there is one rather than only the next-object
          defaults. */}
      {!INKLESS_TOOLS.has(tool) || selectedId ? (
        <View className="gap-1.5 border-t border-border px-3 py-2">
          <View className="flex-row items-center gap-2">
            {INK_COLORS.map((c) => (
              <Pressable
                key={c}
                onPress={() => applyInk({ color: c })}
                accessibilityRole="button"
                accessibilityLabel={`Ink color ${c}`}
                accessibilityState={{ selected: color === c }}
                className="h-7 w-7 items-center justify-center rounded-full"
                style={{
                  backgroundColor: c,
                  borderWidth: color === c ? 2.5 : 1,
                  borderColor: color === c ? colors.primary : colors.border,
                }}
              />
            ))}
            <Pressable
              onPress={() => setInkOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Custom ink colour"
              className="h-7 w-7 items-center justify-center rounded-full border border-dashed"
              style={{ borderColor: colors.border, backgroundColor: withAlpha(color, opacity) }}>
              <Plus size={13} color={colors.mutedForeground} />
            </Pressable>
            <View className="flex-1" />
            {selectedId ? (
              <IconButton icon={Trash2} label="Delete annotation" size="sm" onPress={deleteSelected} />
            ) : null}
          </View>

          {/* The preview bar tracks the drag through a shared value, so
              dragging costs zero React renders — the AdjustSliders pattern.
              Committing on release is also what keeps a restyle to ONE undo
              entry instead of one per frame. */}
          <View className="flex-row items-center gap-2">
            <Animated.View
              className="rounded-full"
              style={[{ width: 24, backgroundColor: colors.foreground }, strokeBarStyle]}
            />
            <Slider
              style={{ flex: 1, height: 32 }}
              accessibilityLabel="Stroke thickness"
              minimumValue={MIN_STROKE}
              maximumValue={MAX_STROKE}
              value={stroke}
              onValueChange={(v) => {
                strokePreview.value = v;
              }}
              onSlidingComplete={(v) => applyInk({ strokeWidth: v })}
              minimumTrackTintColor={colors.primary}
              maximumTrackTintColor={colors.border}
              thumbTintColor={colors.primary}
            />
          </View>

          {tool === 'highlight' ? (
            <Text variant="caption" tone="muted">
              Highlighter uses its own colour and width.
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Tool strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-1 px-3 py-2"
        className="max-h-16 border-t border-border">
        {TOOLS.map((t) => {
          const active = tool === t.id;
          const Icon = t.icon;
          return (
            <Pressable
              key={t.id}
              onPress={() => {
                setTool(t.id);
                setSelectedId(null);
              }}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: active }}
              className="items-center justify-center rounded-xl px-3 py-2"
              style={{ backgroundColor: active ? withAlpha(colors.primary, 0.15) : 'transparent' }}>
              <Icon size={20} color={active ? colors.primary : colors.mutedForeground} />
            </Pressable>
          );
        })}
      </ScrollView>

      <InkSheet
        visible={inkOpen}
        onClose={() => setInkOpen(false)}
        color={color}
        opacity={opacity}
        onConfirm={(c, a) => {
          applyInk({ color: c, opacity: a });
          void pushInkRecent(c);
        }}
      />

      <PromptModal
        visible={textPrompt !== null}
        title={textPrompt === 'note' ? 'Sticky note' : 'Text'}
        initialValue=""
        confirmLabel="Add"
        onCancel={() => setTextPrompt(null)}
        onConfirm={(value) => {
          const kind = textPrompt;
          setTextPrompt(null);
          if (kind) addText(kind, value);
        }}
      />
      <ActionSheet
        visible={stampOpen}
        onClose={() => setStampOpen(false)}
        title="Stamp"
        actions={STAMP_PRESETS.map((label) => ({
          label,
          onPress: () => {
            const p = pendingPointRef.current;
            commit([
              ...list,
              {
                id: annotationId(),
                kind: 'stamp',
                x: p.x,
                y: p.y,
                text: label,
                color,
                fontScale: DEFAULT_FONT_SCALE * 1.2,
              },
            ]);
          },
        }))}
      />
      {sigOpen ? (
        <SignatureSheet visible onClose={() => setSigOpen(false)} onSelect={addSignature} />
      ) : null}
    </View>
  );
}
