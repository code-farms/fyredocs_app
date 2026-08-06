import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';

import type { PickedFile } from '@/types';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useAnnotateSession } from '@/context/AnnotateSessionContext';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { useLocalDocument } from '@/hooks/useLibrary';
import { flattenPage, skiaAvailable } from '@/lib/annotate/engine';
import { unzipPageImages } from '@/lib/annotate/zip';
import { downloadToCache } from '@/lib/download';
import { toAbsoluteUri } from '@/lib/library/files';
import { linkServerDocument, saveJobResultToLibrary } from '@/lib/library/importers';
import { setPageCount } from '@/lib/library/store';
import { isFlagEnabled } from '@/lib/flags';
import {
  closePdf,
  openPdf,
  pdfRasterAvailable,
  PdfRasterError,
  renderPdfPage,
} from '@/lib/pdf/raster';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { toast } from '@/lib/toast';
import { useColors, withAlpha } from '@/theme/colors';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';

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

  const doc = useLocalDocument(docId ?? '');
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [lockedPdf, setLockedPdf] = useState(false);
  const [localPct, setLocalPct] = useState(0);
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
          session.clear();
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

  /** Renders every page on-device. True = handled (ready, or a terminal
   *  locked error); false = caller should fall back to the backend path. */
  const prepareLocally = async (data: NonNullable<typeof doc.data>): Promise<boolean> => {
    const abs = toAbsoluteUri(data.filePath);
    try {
      const { pageCount } = await openPdf(abs);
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
        setErrorMsg('This PDF is password-protected. Remove the password first, then annotate it.');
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

  const save = async () => {
    const source = session.doc;
    if (!source || session.annotatedPageCount === 0) {
      toast.info('Nothing to save yet — annotate a page first.');
      return;
    }
    const ok = await confirm({
      title: 'Save annotated copy?',
      message:
        'Saves a new image-based PDF with your annotations baked in. Text in the copy is no longer selectable or searchable — run Extract text on it if you need that back. Blurred and redacted areas are permanently removed in the copy.',
      confirmLabel: 'Save copy',
    });
    if (!ok) return;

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

  if (phase === 'error') {
    return (
      <View className="flex-1 bg-background">
        <ErrorState title="Annotation unavailable" message={errorMsg} />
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
          headerRight: () =>
            session.annotatedPageCount > 0 ? (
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
            ) : null,
        }}
      />
      <FlatList
        data={session.pageUris}
        keyExtractor={(_, i) => String(i)}
        numColumns={2}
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
    </View>
  );
}
