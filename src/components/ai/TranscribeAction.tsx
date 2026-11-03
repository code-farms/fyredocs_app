import { useRef, useState } from 'react';
import { View } from 'react-native';
import { PenLine } from 'lucide-react-native';

import { ApiHttpError } from '@/api/client';
import { useAuth } from '@/auth/authContext';
import { useAiQuota } from '@/hooks/useAiQuota';
import { useLibraryMutations } from '@/hooks/useLibrary';
import { checkCost, formatTokens } from '@/lib/ai/cost';
import { aiAvailable } from '@/lib/ai/provider';
import { estimateTranscribe, TRANSCRIBE_MAX_PAGES, TranscribeCancelled, transcribeDocument } from '@/lib/ai/transcribe';
import { isFlagEnabled } from '@/lib/flags';
import { formatDate } from '@/lib/format';
import { humanizeJobFailure } from '@/lib/jobErrors';
import { readBase64File } from '@/lib/library/files';
import { getDocumentText } from '@/lib/library/store';
import type { LocalDocument } from '@/lib/library/types';
import { mergePageText } from '@/lib/ocr/pageText';
import { pdfRasterAvailable } from '@/lib/pdf/raster';
import { readPdfPageInfo } from '@/lib/pdf/writer';
import { getPreferences } from '@/lib/preferences';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { Text } from '@/components/ui/Typography';
import { PageRangeSheet } from '@/components/library/PageRangeSheet';

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);

/**
 * "Handwritten? Transcribe with AI" on the Text tab (Phase 5): tesseract
 * can't read handwriting, the AI vision path can. Shown only where it can
 * work — signed in, AI on, and a document that can become page images
 * (images, or PDFs with the on-device renderer). Costs are stated up front
 * and runs over TRANSCRIBE_MAX_PAGES pick a range instead of a surprise bill.
 * Results merge page-by-page into stored text; hand-edited text is never
 * overwritten (the same guard as Extract).
 */
export const TranscribeAction = ({ doc, compact = false }: { doc: LocalDocument; compact?: boolean }) => {
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const quota = useAiQuota(isAuthenticated);
  const mut = useLibraryMutations();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [rangeFor, setRangeFor] = useState<number | null>(null);
  const cancelled = useRef(false);

  const isImage = IMAGE_TYPES.has(doc.fileType);
  const renderable = isImage || (doc.fileType === 'pdf' && pdfRasterAvailable);
  if (!renderable || !isAuthenticated || !aiAvailable() || !isFlagEnabled('aiReading')) return null;

  const pageCountOf = async (): Promise<number> => {
    if (isImage) return 1;
    if (doc.pageCount) return doc.pageCount;
    return (await readPdfPageInfo(await readBase64File(doc.filePath))).pageCount;
  };

  const runPages = async (indices: number[], pageCount: number) => {
    const c = checkCost(estimateTranscribe(indices.length), quota.data, Math.ceil(indices.length / 2));
    if (c.kind === 'insufficient') {
      toast.error(`Not enough AI quota left this month — this needs about ${formatTokens(c.estimate)} tokens. It resets ${formatDate(c.resetsAt)}.`);
      return;
    }
    const ok = await confirm({
      title: indices.length === 1 ? 'Transcribe this page with AI?' : `Transcribe ${indices.length} pages with AI?`,
      message: `Reads handwriting and print exactly as written. Uses up to about ${formatTokens(c.estimate)} AI tokens${
        c.kind === 'confirm' && c.remaining !== undefined ? ` of the ${formatTokens(c.remaining)} left this month` : ''
      }.`,
      confirmLabel: 'Transcribe',
    });
    if (!ok) return;

    cancelled.current = false;
    setProgress({ done: 0, total: indices.length });
    try {
      const language = getPreferences().ocrLanguage;
      const text = await transcribeDocument(doc, indices, {
        language,
        onProgress: (done, total) => setProgress({ done, total }),
        isCancelled: () => cancelled.current,
      });
      const pages = text.split('\f');
      let merged = (await getDocumentText(doc.id))?.content ?? null;
      let found = 0;
      for (const p of indices) {
        if (!pages[p]?.trim()) continue;
        merged = mergePageText(merged, p, pageCount, pages[p]);
        found++;
      }
      if (found === 0 || merged === null) {
        toast.info('No text found on those pages.');
        return;
      }
      await mut.setText.mutateAsync({ docId: doc.id, content: merged, source: 'ocr', language });
      toast.success(found === 1 ? 'Transcribed 1 page' : `Transcribed ${found} pages`);
    } catch (err) {
      if (err instanceof TranscribeCancelled) toast.info('Transcription stopped.');
      else toast.error(humanizeJobFailure(err instanceof ApiHttpError ? err.code : undefined, undefined));
    } finally {
      setProgress(null);
    }
  };

  const start = async () => {
    const existing = await getDocumentText(doc.id);
    if (existing?.source === 'edited') {
      toast.info('This text was edited by hand — edit it instead of re-transcribing.');
      return;
    }
    let pageCount: number;
    try {
      pageCount = await pageCountOf();
    } catch {
      toast.error("Couldn't read this document's pages.");
      return;
    }
    if (pageCount > TRANSCRIBE_MAX_PAGES) {
      setRangeFor(pageCount);
      return;
    }
    void runPages([...Array(pageCount).keys()], pageCount);
  };

  if (progress) {
    return (
      <View className={compact ? 'mt-3' : 'mt-2'}>
        <Text variant="body-sm" tone="muted" accessibilityLiveRegion="polite">
          Transcribing page {Math.min(progress.done + 1, progress.total)} of {progress.total}…
        </Text>
        <View className="mt-2 items-start">
          <Button title="Stop" variant="ghost" size="sm" onPress={() => (cancelled.current = true)} />
        </View>
      </View>
    );
  }

  return (
    <View className={compact ? 'mt-3' : 'mt-2'}>
      <Button
        title="Handwritten? Transcribe with AI"
        variant={compact ? 'ghost' : 'outline'}
        size="sm"
        icon={<PenLine size={14} color={colors.primary} />}
        onPress={() => void start()}
      />
      {rangeFor !== null ? (
        <PageRangeSheet
          visible
          onClose={() => setRangeFor(null)}
          doc={doc}
          pageCountHint={rangeFor}
          title={`Transcribe up to ${TRANSCRIBE_MAX_PAGES} pages`}
          confirmLabel="Transcribe these pages"
          onConfirm={(sel) => {
            const pc = rangeFor;
            setRangeFor(null);
            if (sel.indices.length > TRANSCRIBE_MAX_PAGES) {
              toast.error(`Pick at most ${TRANSCRIBE_MAX_PAGES} pages.`);
              return;
            }
            void runPages(sel.indices, pc);
          }}
        />
      ) : null}
    </View>
  );
};
