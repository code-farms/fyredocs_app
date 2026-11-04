import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check, MoreVertical } from 'lucide-react-native';

import * as DocumentPicker from 'expo-document-picker';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { PDFDocument } from 'pdf-lib';

import type { PickedFile } from '@/types';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useAnnotateSession } from '@/context/AnnotateSessionContext';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { useLocalDocument } from '@/hooks/useLibrary';
import { gridColumns, useBreakpoint } from '@/hooks/useBreakpoint';
import { ANNOTATE_MAX_PAGES } from '@/lib/budgets';
import { parseDocument } from '@/lib/annotate/annotationsJson';
import { loadDrafts } from '@/lib/annotate/drafts';
import { exportAnnotationsFile, type AnnotationExportFormat } from '@/lib/annotate/exportFile';
import type { Annotation } from '@/lib/annotate/model';
import { flattenPage, skiaAvailable } from '@/lib/annotate/engine';
import { pageGeometries } from '@/lib/annotate/pageSpace';
import { appendAnnotationsToPdf } from '@/lib/annotate/pdfAnnots';
import { readAnnotationsFromPdf } from '@/lib/annotate/pdfAnnotsRead';
import { importXfdf } from '@/lib/annotate/xfdf';
import { unzipPageImages } from '@/lib/annotate/zip';
import { downloadToCache } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { readBase64File, toAbsoluteUri } from '@/lib/library/files';
import { linkServerDocument, saveJobResultToLibrary, savePdfToLibrary } from '@/lib/library/importers';
import { deleteDocumentAnnotations, setPageCount } from '@/lib/library/store';
import type { LocalDocument } from '@/lib/library/types';
import { isFlagEnabled } from '@/lib/flags';
import {
  closePdf,
  openPdf,
  pdfRasterAvailable,
  PdfRasterError,
  renderPdfPage,
} from '@/lib/pdf/raster';
import { readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { toast } from '@/lib/toast';
import { useColors, withAlpha } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';
import { SaveModeSheet, type SaveMode } from '@/components/annotate/SaveModeSheet';

/**
 * Annotate entry (Phase 7): renders the document into page images (PDFs go
 * through the backend pdf-to-image job — the app has no PDF renderer), then
 * shows a page grid; Save flattens annotated pages and rebuilds a PDF via
 * scan-to-pdf. The output is IMAGE-BASED — the confirm sheet says so.
 */

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);
const RENDER_DPI = '150';

type Phase = 'loading' | 'rendering' | 'ready' | 'saving' | 'error';

export default function AnnotateIndexScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const colors = useColors();
  const { docId } = useLocalSearchParams<{ docId: string }>();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const session = useAnnotateSession();
  const overviewCols = gridColumns(useBreakpoint(), 'annotate');

  const doc = useLocalDocument(docId ?? '');
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [lockedPdf, setLockedPdf] = useState(false);
  const [overBudget, setOverBudget] = useState(false);
  const [localPct, setLocalPct] = useState(0);
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [annotateBlocked, setAnnotateBlocked] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const startedRef = useRef(false);

  const renderUpload = useFileUpload();
  const renderJob = useJob({
    onComplete: (finished) => {
      void (async () => {
        try {
          const result = finished.result;
          if (!result) throw new Error('no result');
          const local = await downloadToCache(result.downloadUrl, result.fileName);
          const uris = result.fileName.toLowerCase().endsWith('.zip')
            ? await unzipPageImages(local, `annotate_${docId}`)
            : [local];
          if (uris.length === 0) throw new Error('no pages');
          session.setPageUris(uris);
          setPhase('ready');
        } catch {
          setErrorMsg("Couldn't prepare the pages — try again.");
          setPhase('error');
        }
      })();
    },
    onError: (message) => {
      setErrorMsg(message || "Couldn't render the document pages.");
      setPhase('error');
    },
  });

  const saveUpload = useFileUpload();
  const saveJob = useJob({
    onComplete: (finished) => {
      void (async () => {
        const result = finished.result;
        const source = session.doc;
        if (!result || !source) return;
        try {
          const saved = await saveJobResultToLibrary(result, `${source.name} (annotated)`, {
            source: 'tool',
            jobId: finished.id,
            orgId: source.orgId,
          });
          if (isAuthenticated) {
            void linkServerDocument(saved.id, finished.id, saved.name, activeOrgId ?? undefined);
          }
          void queryClient.invalidateQueries({ queryKey: ['library'] });
          toast.success('Annotated copy saved');
          // The markup now lives in the output file — drop the drafts so
          // they don't resurrect on the next annotate session.
          void deleteDocumentAnnotations(source.id);
          session.reset();
          router.replace({ pathname: '/library/[id]', params: { id: saved.id } });
        } catch {
          toast.error("Couldn't save the annotated copy — try again.");
          setPhase('ready');
        }
      })();
    },
    onError: (message) => {
      toast.error(message || 'Saving failed — try again.');
      setPhase('ready');
    },
  });

  // One-shot prepare: image docs annotate their own bytes; PDFs render
  // through pdf-to-image first.
  const prepare = () => {
    const data = doc.data;
    if (!docId || !data || data.trashedAt !== null) {
      setErrorMsg("Couldn't load this document.");
      setPhase('error');
      return;
    }
    if (!skiaAvailable) {
      setErrorMsg('Annotation needs the on-device renderer, which is unavailable in this build.');
      setPhase('error');
      return;
    }
    session.setDoc(data);
    // Phase 15: resume unsaved markup — drafts first, else annotations read
    // back out of a previously annotate-saved PDF (/Annots → model). Pages
    // aren't tappable until the session is ready, so the async seed can't
    // clobber fresh edits; a failed read never blocks (bonus, not gate).
    void (async () => {
      const drafts = await loadDrafts(data.id);
      if (Object.keys(drafts).length > 0) {
        session.seedAnnotations(drafts);
        return;
      }
      if (data.fileType !== 'pdf' || data.fileSize > WRITER_MAX_BYTES) return;
      try {
        // Own marks only: foreign ones stay in the file untouched (re-saving
        // reverse-mapped copies would duplicate them — pdfAnnotsRead.ts).
        const fromPdf = await readAnnotationsFromPdf(await readBase64File(data.filePath), { includeForeign: false });
        if (Object.keys(fromPdf).length > 0) session.seedAnnotations(fromPdf);
      } catch {
        // Unreadable/exotic PDF — start with a clean slate.
      }
    })();
    if (IMAGE_TYPES.has(data.fileType)) {
      session.setPageUris([toAbsoluteUri(data.filePath)]);
      setPhase('ready');
      return;
    }
    if (data.fileType !== 'pdf') {
      setErrorMsg(`Annotation isn't available for .${data.fileType} files.`);
      setPhase('error');
      return;
    }
    // Page budget (Phase 17), surfaced BEFORE any rendering: every page
    // renders up front and flatten writes a JPEG per page. Known counts gate
    // here (covers the backend path); unknown counts gate in prepareLocally
    // right after openPdf reports one.
    if ((data.pageCount ?? 0) > ANNOTATE_MAX_PAGES) {
      failOverBudget(data.pageCount ?? 0);
      return;
    }
    setPhase('rendering');
    void (async () => {
      // On-device first (Phase 9): offline, no page caps, no network. Locked
      // PDFs stop here with an unlock hint; any other failure falls back to
      // the backend pdf-to-image path, which is also the pre-rebuild path.
      // Flag + capability (Phase 10): the flag is the no-release kill switch.
      if (pdfRasterAvailable && isFlagEnabled('onDevicePdfRenderer') && (await prepareLocally(data))) return;

      const picked: PickedFile = {
        uri: toAbsoluteUri(data.filePath),
        name: `${data.name}.pdf`,
        size: data.fileSize,
        mimeType: data.mimeType ?? 'application/pdf',
      };
      try {
        const ids = await renderUpload.uploadAll([picked]);
        renderJob.createJob('pdf-to-image', ids, { format: 'png', dpi: RENDER_DPI });
      } catch {
        setErrorMsg("Couldn't upload the document — check your connection.");
        setPhase('error');
      }
    })();
  };

  /** Budget refusal (Phase 17) — an ErrorState with the Split CTA. */
  const failOverBudget = (pages: number) => {
    setOverBudget(true);
    setErrorMsg(
      `Annotation is capped at ${ANNOTATE_MAX_PAGES} pages (this document has ${pages}) — every page renders up front. Split the PDF first, then annotate the part you need.`
    );
    setPhase('error');
  };

  /** Renders every page on-device. True = handled (ready, or a terminal
   *  locked error); false = caller should fall back to the backend path. */
  const prepareLocally = async (data: NonNullable<typeof doc.data>): Promise<boolean> => {
    const abs = toAbsoluteUri(data.filePath);
    try {
      const { pageCount } = await openPdf(abs);
      if (pageCount > ANNOTATE_MAX_PAGES) {
        await closePdf(abs);
        if (data.pageCount == null) void setPageCount(data.id, pageCount);
        failOverBudget(pageCount);
        return true; // terminal — the budget doesn't change on the backend path
      }
      const uris: string[] = [];
      for (let i = 0; i < pageCount; i += 1) {
        setLocalPct(Math.round((i / Math.max(1, pageCount)) * 100));
        const page = await renderPdfPage(abs, i);
        uris.push(page.uri);
      }
      await closePdf(abs);
      if (data.pageCount == null) void setPageCount(data.id, pageCount);
      session.setPageUris(uris);
      setPhase('ready');
      return true;
    } catch (e) {
      await closePdf(abs);
      if (e instanceof PdfRasterError && e.cause2 === 'locked') {
        setLockedPdf(true);
        setErrorMsg(
          "The on-device renderer can't open encrypted PDFs at all — remove the password first, then annotate it."
        );
        setPhase('error');
        return true;
      }
      return false;
    }
  };

  // Deferred a tick per the set-state-in-effect rule (tool-screen precedent).
  useEffect(() => {
    if (startedRef.current || doc.isLoading) return;
    startedRef.current = true;
    const t = setTimeout(() => prepare(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot prepare on doc load
  }, [doc.isLoading, doc.data?.id]);

  const anyOfKind = (...kinds: string[]) =>
    Object.values(session.annotations).some((list) => list.some((a) => kinds.includes(a.kind)));

  const anyRotated = () =>
    Object.values(session.annotations).some((list) =>
      list.some((a) => a.kind === 'signature' && !!a.rotation)
    );

  /** Why annotate-mode saving is unavailable, or null when it's allowed.
   *  Probes the PDF for encryption — loading with ignoreEncryption and
   *  re-saving would silently strip the password (Phase 14's refusal). */
  const computeAnnotateBlocked = async (source: LocalDocument): Promise<string | null> => {
    if (anyOfKind('blur', 'redact')) {
      return 'Blur and redact need flattening — the original content must not survive in the copy.';
    }
    // Phase 7 rotation is a canvas + bake feature: pdfAnnots writes
    // axis-aligned /Rect appearance streams, so annotation-mode saving would
    // silently un-rotate the signature. Refusing is the honest option.
    if (anyRotated()) {
      return 'Rotated signatures need flattening — PDF annotations here are axis-aligned.';
    }
    if (!isFlagEnabled('onDevicePdfWriter')) return 'Annotation-mode saving is unavailable right now.';
    if (source.fileType !== 'pdf') return "Images can't hold PDF annotations — the copy is built from the image.";
    if (source.fileSize > WRITER_MAX_BYTES) {
      return `Annotation-mode saving tops out at ${formatBytes(WRITER_MAX_BYTES)}.`;
    }
    try {
      const info = await readPdfPageInfo(await readBase64File(source.filePath));
      if (info.encrypted) {
        return "Saving annotations would strip this PDF's password — unlock it first.";
      }
    } catch {
      return "This PDF couldn't be read for annotation-mode saving.";
    }
    return null;
  };

  const save = async () => {
    const source = session.doc;
    if (!source || session.annotatedPageCount === 0) {
      toast.info('Nothing to save yet — annotate a page first.');
      return;
    }
    await session.flushDrafts();
    setAnnotateBlocked(await computeAnnotateBlocked(source));
    setSaveSheetOpen(true);
  };

  /** Non-destructive save: real /Annot objects appended to the SAME loaded
   *  document (never copyPages — that would rebuild content streams and
   *  forfeit the intact-text-layer promise). Fully offline. */
  const saveAnnotate = async () => {
    const source = session.doc;
    if (!source) return;
    setPhase('saving');
    try {
      const base64 = await readBase64File(source.filePath);
      const pdfDoc = await PDFDocument.load(base64, { updateMetadata: false });
      const signatures = new Map<string, string>();
      for (const list of Object.values(session.annotations)) {
        for (const a of list) {
          if (a.kind === 'signature' && !signatures.has(a.sigRelPath)) {
            signatures.set(a.sigRelPath, await readBase64File(a.sigRelPath));
          }
        }
      }
      await appendAnnotationsToPdf(pdfDoc, session.annotations, { signatures });
      const bytes = await pdfDoc.save();
      const saved = await savePdfToLibrary(`${source.name} (annotated)`, bytes, {
        pageCount: pdfDoc.getPageCount(),
      });
      void deleteDocumentAnnotations(source.id);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success('Annotated copy saved — text layer intact');
      session.reset();
      router.replace({ pathname: '/library/[id]', params: { id: saved.id } });
    } catch {
      toast.error("Couldn't save as annotations — try Flatten instead.");
      setPhase('ready');
    }
  };

  const saveFlatten = async () => {
    setPhase('saving');
    try {
      const files: PickedFile[] = [];
      for (let i = 0; i < session.pageUris.length; i += 1) {
        const list = session.annotations[i] ?? [];
        let uri = session.pageUris[i];
        if (list.length > 0) {
          const baked = await flattenPage(uri, list, `annotated_${docId}_${i}_${Date.now()}.jpg`);
          if (!baked) throw new Error(`page ${i + 1} failed to flatten`);
          uri = baked.uri;
        }
        files.push({
          uri,
          name: `page_${String(i + 1).padStart(3, '0')}.jpg`,
          size: 0,
          mimeType: 'image/jpeg',
        });
      }
      const ids = await saveUpload.uploadAll(files);
      saveJob.createJob('scan-to-pdf', ids, {});
    } catch {
      toast.error("Couldn't prepare the annotated pages — try again.");
      setPhase('ready');
    }
  };

  const onPickMode = (mode: SaveMode) => {
    setSaveSheetOpen(false);
    if (mode === 'annotate') void saveAnnotate();
    else void saveFlatten();
  };

  // ── XFDF / JSON export + import (Phase 15) ────────────────────────────────

  const exportAnnotations = async (format: AnnotationExportFormat) => {
    const source = session.doc;
    if (!source || session.annotatedPageCount === 0) {
      toast.info('Nothing to export yet — annotate a page first.');
      return;
    }
    // The live session holds unpersisted edits, so it — not the drafts table —
    // is the truth here; everywhere else collectAnnotationsForExport is.
    await session.flushDrafts();
    try {
      await exportAnnotationsFile(source, session.annotations, format);
    } catch {
      toast.error("Couldn't export the annotations — try again.");
    }
  };

  const importAnnotations = async () => {
    const source = session.doc;
    if (!source) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      const asset = picked.canceled ? null : picked.assets?.[0];
      if (!asset) return;
      const raw = (await LegacyFileSystem.readAsStringAsync(asset.uri)).trim();

      let imported: Record<number, Annotation[]> | null = null;
      if (raw.startsWith('<')) {
        if (source.fileType !== 'pdf') {
          toast.error('XFDF import needs a PDF document.');
          return;
        }
        const pdfDoc = await PDFDocument.load(await readBase64File(source.filePath), {
          ignoreEncryption: true,
          updateMetadata: false,
        });
        imported = importXfdf(raw, pageGeometries(pdfDoc));
      } else {
        imported = parseDocument(raw);
      }
      if (!imported || Object.keys(imported).length === 0) {
        toast.error("Couldn't read any annotations from that file.");
        return;
      }
      if (session.annotatedPageCount > 0) {
        const ok = await confirm({
          title: 'Replace current markup?',
          message: 'Importing replaces the annotations in this session.',
          confirmLabel: 'Replace',
          destructive: true,
        });
        if (!ok) return;
      }
      // markDirty: imported annotations must persist as drafts too.
      session.seedAnnotations(imported, true);
      toast.success('Annotations imported');
    } catch {
      toast.error("Couldn't import that file.");
    }
  };

  if (phase === 'error') {
    return (
      <View className="flex-1 bg-background">
        <ErrorState
          title="Annotation unavailable"
          message={errorMsg}
          onRetry={
            // Locked and over-budget are terminal states — retrying can't
            // change them; everything else (render/network) gets a Retry.
            lockedPdf || overBudget
              ? undefined
              : () => {
                  setPhase('loading');
                  prepare();
                }
          }
        />
        {lockedPdf && docId ? (
          <View className="px-8 pb-10">
            <Button
              title="Unlock PDF"
              variant="outline"
              onPress={() =>
                router.replace({ pathname: '/tool/[toolId]', params: { toolId: 'unlock-pdf', docId } })
              }
            />
          </View>
        ) : null}
        {overBudget && docId ? (
          <View className="px-8 pb-10">
            <Button
              title="Split PDF"
              variant="outline"
              onPress={() =>
                router.replace({ pathname: '/tool/[toolId]', params: { toolId: 'split', docId } })
              }
            />
          </View>
        ) : null}
      </View>
    );
  }

  if (phase === 'loading' || phase === 'rendering' || phase === 'saving') {
    const rendering = phase === 'rendering';
    const saving = phase === 'saving';
    const pct = saving
      ? saveJob.job?.progress.percentage ?? saveUpload.progress
      : renderJob.job?.progress.percentage ?? Math.max(renderUpload.progress, localPct);
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="font-medium">
          {saving ? 'Saving annotated copy…' : rendering ? 'Preparing pages…' : 'Loading…'}
        </Text>
        {rendering || saving ? (
          <>
            <Text variant="caption" tone="muted" className="mt-1 text-center">
              {saving
                ? 'Baking annotations and rebuilding the PDF.'
                : 'Rendering the document into editable pages.'}
            </Text>
            <View className="mt-4 w-full">
              <ProgressBar value={pct} />
            </View>
          </>
        ) : null}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: session.doc?.name ?? 'Annotate',
          headerRight: () => (
            <View className="flex-row items-center">
              {session.annotatedPageCount > 0 ? (
                <Pressable
                  onPress={() => void save()}
                  accessibilityRole="button"
                  accessibilityLabel="Save annotated copy"
                  className="flex-row items-center gap-1 rounded-full px-3 py-1.5"
                  style={{ backgroundColor: withAlpha(colors.primary, 0.12) }}>
                  <Check size={16} color={colors.primary} />
                  <Text variant="body-sm" className="font-semibold" style={{ color: colors.primary }}>
                    Save
                  </Text>
                </Pressable>
              ) : null}
              <IconButton
                icon={MoreVertical}
                label="Annotation actions"
                size="sm"
                onPress={() => setMenuOpen(true)}
              />
            </View>
          ),
        }}
      />
      <FlatList
        data={session.pageUris}
        keyExtractor={(_, i) => String(i)}
        // Breakpoint-driven columns (Phase 18); the key remounts the list —
        // RN cannot change numColumns in place.
        key={`grid-${overviewCols}`}
        numColumns={overviewCols}
        columnWrapperClassName="gap-3"
        contentContainerClassName="gap-3 p-4 pb-12"
        ListHeaderComponent={
          <Text variant="caption" tone="muted" className="mb-1">
            Tap a page to annotate it. Saving creates a new copy — the original stays untouched.
          </Text>
        }
        renderItem={({ item, index }) => {
          const count = session.annotations[index]?.length ?? 0;
          return (
            <Pressable
              onPress={() => router.push({ pathname: '/annotate/page', params: { page: String(index) } })}
              accessibilityRole="button"
              accessibilityLabel={`Annotate page ${index + 1}`}
              className="flex-1 overflow-hidden rounded-2xl border border-border bg-card active:opacity-80">
              <Image source={{ uri: item }} className="aspect-[3/4] w-full bg-muted" resizeMode="contain" />
              <View className="flex-row items-center justify-between px-3 py-2">
                <Text variant="caption" tone="muted">
                  Page {index + 1}
                </Text>
                {count > 0 ? <Badge variant="muted" label={String(count)} /> : null}
              </View>
            </Pressable>
          );
        }}
      />

      <SaveModeSheet
        visible={saveSheetOpen}
        onClose={() => setSaveSheetOpen(false)}
        onPick={onPickMode}
        annotateBlocked={annotateBlocked}
        hasNotes={anyOfKind('note')}
      />

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Annotations"
        actions={[
          ...(session.doc?.fileType === 'pdf'
            ? [
                {
                  label: 'Export as XFDF (Acrobat)',
                  onPress: () => void exportAnnotations('xfdf'),
                },
              ]
            : []),
          { label: 'Export as JSON', onPress: () => void exportAnnotations('json') },
          { label: 'Import annotations…', onPress: () => void importAnnotations() },
        ]}
      />
    </View>
  );
}
