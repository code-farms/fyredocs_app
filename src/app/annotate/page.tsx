import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Stack, useLocalSearchParams } from 'expo-router';
import {
  ArrowUpRight,
  CalendarDays,
  Circle as CircleIcon,
  Droplets,
  EyeOff,
  Highlighter,
  MousePointer2,
  Pen,
  PenTool,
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
import {
  annotationAt,
  annotationId,
  shouldFlushDraft,
  dragRect,
  moveAnnotation,
  pointsBounds,
  DEFAULT_FONT_SCALE,
  DEFAULT_SIGNATURE_W,
  DEFAULT_STROKE,
  HIGHLIGHT_STROKE,
  STAMP_PRESETS,
  type Annotation,
  type AnnotationKind,
  type Pt,
} from '@/lib/annotate/model';
import type { SavedSignature } from '@/lib/annotate/signatures';
import { formatDate } from '@/lib/format';
import { useColors, withAlpha } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { IconButton } from '@/components/ui/IconButton';
import { PromptModal } from '@/components/ui/PromptModal';
import { Text } from '@/components/ui/Typography';
import { AnnotationCanvas, type Draft } from '@/components/annotate/AnnotationCanvas';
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

type Tool = 'select' | AnnotationKind;

const TOOLS: { id: Tool; icon: LucideIcon; label: string }[] = [
  { id: 'select', icon: MousePointer2, label: 'Select' },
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
  const [selectedId, setSelectedId] = useState<string | null>(null);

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

  const inkColor = tool === 'highlight' ? HIGHLIGHT_INK : color;
  const inkStroke = tool === 'highlight' ? HIGHLIGHT_STROKE : stroke;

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

  const norm = (x: number, y: number): Pt => ({
    x: Math.min(1, Math.max(0, x / disp.w)),
    y: Math.min(1, Math.max(0, y / disp.h)),
  });

  // Select-mode move bookkeeping: the pre-move list is pushed to history
  // once, then updates mutate the working copy per event.
  const moveRef = useRef<{ id: string; last: Pt; started: boolean } | null>(null);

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
    // eslint-disable-next-line react-hooks/refs
    .onBegin((e) => {
      if (disp.w <= 0) return;
      const p = norm(e.x, e.y);
      if (tool === 'select') {
        const hit = annotationAt(list, p.x, p.y);
        setSelectedId(hit?.id ?? null);
        moveRef.current = hit ? { id: hit.id, last: p, started: false } : null;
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
      const p = norm(e.x, e.y);
      if (tool === 'select') {
        const mv = moveRef.current;
        if (!mv) return;
        if (!mv.started) {
          mv.started = true;
          pastRef.current.push(list);
          futureRef.current = [];
          setHistDepth({ past: pastRef.current.length, future: 0 });
        }
        const dx = p.x - mv.last.x;
        const dy = p.y - mv.last.y;
        mv.last = p;
        setList((prev) => {
          const next = prev.map((a) => (a.id === mv.id ? moveAnnotation(a, dx, dy) : a));
          session.setPageAnnotations(pageIndex, next);
          return next;
        });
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
    // eslint-disable-next-line react-hooks/refs
    .onFinalize((e) => {
      if (tool === 'select') {
        moveRef.current = null;
        return;
      }
      const d = draftRef.current;
      draftRef.current = null;
      setDraft(null);
      if (!d || disp.w <= 0) return;

      if (d.kind === 'pen' || d.kind === 'highlight') {
        const points = d.points ?? [];
        if (points.length < 2) {
          if (TAP_PLACE_TOOLS.has(tool)) placeAt(tool, norm(e.x, e.y));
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
          },
        ]);
        return;
      }
      const r = dragRect(d.x1!, d.y1!, d.x2!, d.y2!);
      if (d.kind === 'rect' || d.kind === 'ellipse') {
        commit([
          ...list,
          { id: annotationId(), kind: d.kind, ...r, color: d.color, strokeWidth: d.strokeWidth },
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
      const p = norm(e.x, e.y);
      if (TAP_PLACE_TOOLS.has(tool)) {
        placeAt(tool, p);
      } else if (tool === 'select') {
        setSelectedId(annotationAt(list, p.x, p.y)?.id ?? null);
      }
    });

  const gesture = Gesture.Exclusive(pan, tap);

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
          <GestureDetector gesture={gesture}>
            <View style={{ width: disp.w, height: disp.h }}>
              <AnnotationCanvas
                baseUri={baseUri}
                W={disp.w}
                H={disp.h}
                list={list}
                draft={draft}
                selectedId={selectedId}
              />
            </View>
          </GestureDetector>
        ) : (
          <Text tone="muted">Loading page…</Text>
        )}
      </View>

      {/* Options row */}
      <View className="flex-row items-center gap-2 border-t border-border px-3 py-2">
        {INK_COLORS.map((c) => (
          <Pressable
            key={c}
            onPress={() => setColor(c)}
            accessibilityRole="button"
            accessibilityLabel={`Ink color ${c}`}
            className="h-7 w-7 items-center justify-center rounded-full"
            style={{
              backgroundColor: c,
              borderWidth: color === c ? 2.5 : 1,
              borderColor: color === c ? colors.primary : colors.border,
            }}
          />
        ))}
        <View className="mx-1 h-6 w-px bg-border" />
        {[DEFAULT_STROKE / 2, DEFAULT_STROKE, DEFAULT_STROKE * 2].map((w) => (
          <Pressable
            key={w}
            onPress={() => setStroke(w)}
            accessibilityRole="button"
            accessibilityLabel={`Stroke width ${w === DEFAULT_STROKE ? 'medium' : w < DEFAULT_STROKE ? 'thin' : 'thick'}`}
            className="h-7 w-9 items-center justify-center rounded-lg"
            style={{ backgroundColor: stroke === w ? withAlpha(colors.primary, 0.15) : 'transparent' }}>
            <View
              className="w-6 rounded-full"
              style={{ height: Math.max(2, w * 900), backgroundColor: colors.foreground }}
            />
          </Pressable>
        ))}
        <View className="flex-1" />
        {selectedId ? <IconButton icon={Trash2} label="Delete annotation" size="sm" onPress={deleteSelected} /> : null}
      </View>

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
