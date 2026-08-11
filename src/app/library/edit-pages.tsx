import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileX2, ImagePlus, Plus, Redo2, RotateCw, Trash2, Undo2 } from 'lucide-react-native';

import { gridColumns, useBreakpoint } from '@/hooks/useBreakpoint';
import { useLocalDocument } from '@/hooks/useLibrary';
import { pickImages } from '@/lib/filePicker';
import { isFlagEnabled } from '@/lib/flags';
import { readBase64File, toAbsoluteUri } from '@/lib/library/files';
import { savePdfToLibrary } from '@/lib/library/importers';
import { normalizeImageForEmbed } from '@/lib/pdf/imageInput';
import {
  deletePage,
  duplicatePage,
  initialPlan,
  insertBlankAfter,
  insertImageAfter,
  isDirty,
  movePage,
  rotatePageBy90,
  type PageSpec,
  type SrcPageSize,
} from '@/lib/pdf/pagePlan';
import { closePdf, pdfRasterAvailable } from '@/lib/pdf/raster';
import { getThumb, peekThumb } from '@/lib/pdf/thumbCache';
import { applyPagePlan, readPdfPageInfo, WRITER_MAX_BYTES, type NormalizedImage } from '@/lib/pdf/writer';
import { getPreferences } from '@/lib/preferences';
import { toast } from '@/lib/toast';
import { formatBytes } from '@/lib/format';
import { HUD, useColors } from '@/theme/colors';
import { ActionSheet, type SheetAction } from '@/components/ui/ActionSheet';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { DraggableGrid, type CellGeometry } from '@/components/ui/DraggableGrid';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';
import { InsertImageSheet, type InsertImageChoice } from '@/components/library/InsertImageSheet';
import type { PickedFile, ToolDefinition } from '@/types';

/**
 * On-device PDF page editor (Phase 14): reorder / duplicate / rotate /
 * delete / insert-blank / insert-image on an EXISTING PDF, no server round
 * trip. State is a pure PageSpec plan (src/lib/pdf/pagePlan) with a snapshot
 * undo stack; pdf-lib touches the file exactly twice — the probe here and
 * applyPagePlan at save. Saving creates a NEW library document — the
 * original (and its bookmarks, reading position, extracted text) is never
 * touched. Encrypted PDFs are refused: saving would silently strip their
 * protection.
 */

type Status = 'loading' | 'ready' | 'locked' | 'too-large' | 'error';

export default function EditPagesScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { docId } = useLocalSearchParams<{ docId: string }>();
  const queryClient = useQueryClient();
  const breakpoint = useBreakpoint();
  const doc = useLocalDocument(docId ?? '');

  const [status, setStatus] = useState<Status>('loading');
  /** Bumped by the error-state Retry to re-run the one-shot probe (Phase 19). */
  const [probeTick, setProbeTick] = useState(0);
  const [srcPageCount, setSrcPageCount] = useState(0);
  const [srcSizes, setSrcSizes] = useState<SrcPageSize[]>([]);
  const [history, setHistory] = useState<PageSpec[][]>([[]]);
  const [cursor, setCursor] = useState(0);
  const [sheetSpecId, setSheetSpecId] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<{ file: PickedFile; after: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const startedRef = useRef(false);
  /** mimeTypes for picked images, keyed by uri — needed at save time. */
  const pickedRef = useRef(new Map<string, PickedFile>());
  const savedRef = useRef(false);

  const plan = history[cursor] ?? [];
  const dirty = status === 'ready' && isDirty(plan, srcPageCount);
  // Latest-value mirror for the beforeRemove listener (written post-commit).
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const rasterOk = pdfRasterAvailable && isFlagEnabled('onDevicePdfRenderer');
  const absUri = useMemo(
    () => (doc.data ? toAbsoluteUri(doc.data.filePath) : ''),
    [doc.data]
  );

  // One-shot probe (the tool-screen deferred-effect pattern).
  useEffect(() => {
    if (startedRef.current || doc.isLoading) return;
    startedRef.current = true;
    const t = setTimeout(() => {
      const data = doc.data;
      if (!data || data.fileType !== 'pdf') {
        setStatus('error');
        return;
      }
      if (data.fileSize > WRITER_MAX_BYTES) {
        setStatus('too-large');
        return;
      }
      void (async () => {
        try {
          const base64 = await readBase64File(data.filePath);
          const info = await readPdfPageInfo(base64);
          if (info.encrypted) {
            setStatus('locked');
            return;
          }
          setSrcPageCount(info.pageCount);
          setSrcSizes(info.sizes);
          setHistory([initialPlan(info.pageCount)]);
          setCursor(0);
          setStatus('ready');
        } catch {
          setStatus('error');
        }
      })();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on doc load (probeTick re-arms it)
  }, [doc.isLoading, doc.data?.id, probeTick]);

  // Release the native renderer's page files on leave (Phase 16 leak fix:
  // on iOS rendered pages land at the Documents root until closePdf runs —
  // the viewer's unmount-close precedent).
  useEffect(
    () => () => {
      if (absUri) void closePdf(absUri);
    },
    [absUri]
  );

  // Guard the header back button while edits are unsaved.
  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (!dirtyRef.current || savedRef.current) return;
      e.preventDefault();
      void confirm({ title: 'Discard page edits?', confirmLabel: 'Discard', destructive: true }).then(
        (ok) => {
          if (ok) navigation.dispatch(e.data.action);
        }
      );
    });
    return sub;
  }, [navigation]);

  /** Commits one op: truncate any redo tail, push the new snapshot. */
  const apply = (next: PageSpec[]) => {
    if (next === plan) return;
    setHistory((h) => [...h.slice(0, cursor + 1), next]);
    setCursor((c) => c + 1);
  };

  const startInsertImage = async (after: number) => {
    // pickImages only reads maxFiles — a minimal descriptor keeps this
    // picker single-select without inventing a registry entry.
    const files = await pickImages({ maxFiles: 1 } as ToolDefinition);
    if (files.length === 0) return;
    setPendingImage({ file: files[0], after });
  };

  const specActions = (id: string): SheetAction[] => {
    const index = plan.findIndex((s) => s.id === id);
    if (index < 0) return [];
    return [
      { label: 'Rotate 90°', icon: RotateCw, onPress: () => apply(rotatePageBy90(plan, index)) },
      { label: 'Duplicate', icon: Copy, onPress: () => apply(duplicatePage(plan, index)) },
      {
        label: 'Insert blank page after',
        icon: Plus,
        onPress: () => apply(insertBlankAfter(plan, index, srcSizes)),
      },
      { label: 'Insert image after', icon: ImagePlus, onPress: () => void startInsertImage(index) },
      {
        label: 'Delete page',
        icon: Trash2,
        destructive: true,
        onPress: () =>
          void confirm({ title: 'Delete this page?', confirmLabel: 'Delete', destructive: true }).then(
            (ok) => ok && apply(deletePage(plan, index))
          ),
      },
    ];
  };

  const save = async () => {
    const data = doc.data;
    if (!data || saving || plan.length === 0) return;
    setSaving(true);
    try {
      const base64 = await readBase64File(data.filePath);
      const images = new Map<string, NormalizedImage>();
      for (const spec of plan) {
        if (spec.kind === 'image' && !images.has(spec.uri)) {
          const picked = pickedRef.current.get(spec.uri);
          images.set(
            spec.uri,
            await normalizeImageForEmbed(spec.uri, picked?.mimeType, getPreferences().cameraQuality)
          );
        }
      }
      const bytes = await applyPagePlan(base64, plan, srcSizes, images);
      const created = await savePdfToLibrary(`${data.name} (edited)`, bytes, {
        pageCount: plan.length,
      });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      savedRef.current = true;
      toast.success('Saved as a new document');
      router.replace({ pathname: '/library/[id]', params: { id: created.id } });
    } catch {
      toast.error("Couldn't save the edited PDF — try again.");
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading' || doc.isLoading) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: 'Edit pages' }} />
      </View>
    );
  }

  if (status !== 'ready') {
    const messages: Record<Exclude<Status, 'ready' | 'loading'>, { title: string; message: string }> = {
      locked: {
        title: 'Password-protected PDF',
        message: 'Editing would remove its protection. Unlock it first, then edit the copy.',
      },
      'too-large': {
        title: 'Too large to edit on-device',
        message: `On-device editing tops out at ${formatBytes(WRITER_MAX_BYTES)}. The Organize PDF tools handle bigger files.`,
      },
      error: { title: "Couldn't open this document", message: 'It may have been moved, deleted, or is not a PDF.' },
    };
    const m = messages[status];
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: 'Edit pages' }} />
        <ErrorState
          title={m.title}
          message={m.message}
          onRetry={
            // Locked and too-large are terminal; a parse/read hiccup retries.
            status === 'error'
              ? () => {
                  startedRef.current = false;
                  setStatus('loading');
                  setProbeTick((t) => t + 1);
                }
              : undefined
          }
        />
        <View className="gap-2 px-8 pb-10">
          {status === 'locked' && docId ? (
            <Button
              title="Unlock PDF"
              variant="outline"
              onPress={() =>
                router.replace({ pathname: '/tool/[toolId]', params: { toolId: 'unlock-pdf', docId } })
              }
            />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: 'Edit pages',
          headerRight: () => (
            <View className="flex-row">
              <IconButton
                icon={Undo2}
                label="Undo"
                disabled={cursor === 0}
                onPress={() => setCursor((c) => Math.max(0, c - 1))}
              />
              <IconButton
                icon={Redo2}
                label="Redo"
                disabled={cursor >= history.length - 1}
                onPress={() => setCursor((c) => Math.min(history.length - 1, c + 1))}
              />
            </View>
          ),
        }}
      />

      {plan.length === 0 ? (
        <EmptyState
          icon={FileX2}
          title="No pages left"
          subtitle="Undo to bring pages back — an empty PDF can't be saved."
        />
      ) : (
        <ScrollView contentContainerClassName="pb-28">
          <DraggableGrid
            items={plan}
            onReorder={(from, to) => apply(movePage(plan, from, to))}
            onPressItem={setSheetSpecId}
            cols={gridColumns(breakpoint, 'pages')}
            renderCell={(spec, index, geo) => (
              <>
                <SpecThumb spec={spec} geo={geo} docUri={absUri} docId={docId ?? ''} rasterOk={rasterOk} />
                <View className="flex-row items-center justify-between px-1.5 py-1">
                  <Text variant="caption" tone="muted">
                    {index + 1}
                  </Text>
                  {spec.kind !== 'source' ? (
                    <Text variant="caption" tone="muted">
                      {spec.kind === 'blank' ? 'Blank' : 'Image'}
                    </Text>
                  ) : null}
                </View>
              </>
            )}
            renderClone={(spec, geo) => (
              <SpecThumb spec={spec} geo={geo} docUri={absUri} docId={docId ?? ''} rasterOk={rasterOk} />
            )}
          />
        </ScrollView>
      )}

      <View className="absolute inset-x-0 bottom-0 border-t border-border bg-background px-4 pb-8 pt-3">
        <Button
          title={saving ? 'Saving…' : 'Save as new document'}
          variant="gradient"
          disabled={!dirty || saving || plan.length === 0}
          onPress={() => void save()}
        />
      </View>

      <ActionSheet
        visible={sheetSpecId !== null}
        onClose={() => setSheetSpecId(null)}
        title={sheetSpecId ? `Page ${plan.findIndex((s) => s.id === sheetSpecId) + 1}` : undefined}
        actions={sheetSpecId ? specActions(sheetSpecId) : []}
      />

      <InsertImageSheet
        visible={pendingImage !== null}
        onClose={() => setPendingImage(null)}
        imageUri={pendingImage?.file.uri ?? null}
        onInsert={(choice: InsertImageChoice) => {
          if (pendingImage) {
            pickedRef.current.set(pendingImage.file.uri, pendingImage.file);
            apply(
              insertImageAfter(plan, pendingImage.after, srcSizes, {
                uri: pendingImage.file.uri,
                ...choice,
              })
            );
          }
          setPendingImage(null);
        }}
      />
    </View>
  );
}

/** One grid cell's media area: a lazy raster thumb for source pages (the
 *  viewer ThumbCell pattern), the picked image for image pages, an empty
 *  bordered box for blanks — and a numbered placeholder when the raster
 *  module isn't in this build (drag/edit still fully works). */
const SpecThumb = ({
  spec,
  geo,
  docUri,
  docId,
  rasterOk,
}: {
  spec: PageSpec;
  geo: CellGeometry;
  docUri: string;
  docId: string;
  rasterOk: boolean;
}) => {
  const colors = useColors();
  const src = spec.kind === 'source' ? spec.src : -1;
  // Two-tier thumb cache (Phase 17): drag reorders remount cells constantly;
  // the memory tier makes that free.
  const [uri, setUri] = useState<string | null>(() =>
    src >= 0 ? peekThumb(docId, src, 240) : null
  );

  useEffect(() => {
    if (src < 0 || !rasterOk || !docUri || uri) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void getThumb(docUri, docId, src, 240).then((thumb) => {
        if (!cancelled && thumb) setUri(thumb);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot fetch per cell
  }, [docUri, docId, src, rasterOk]);

  if (spec.kind === 'blank') {
    return (
      <View
        className="items-center justify-center"
        style={{ height: geo.mediaH, backgroundColor: HUD.white }}>
        <View
          className="rounded-md border border-dashed"
          style={{ borderColor: colors.border, width: '60%', height: '70%' }}
        />
      </View>
    );
  }

  const imageUri = spec.kind === 'image' ? spec.uri : uri;
  const rotate = spec.rotate;

  if (!imageUri) {
    return (
      <View className="items-center justify-center bg-muted/40" style={{ height: geo.mediaH }}>
        <Text variant="body-sm" tone="muted">
          {spec.kind === 'source' ? `Page ${spec.src + 1}` : ''}
        </Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: imageUri }}
      style={{
        width: '100%',
        height: geo.mediaH,
        transform: [{ rotate: `${rotate}deg` }],
        backgroundColor: HUD.white,
      }}
      resizeMode="cover"
    />
  );
};
