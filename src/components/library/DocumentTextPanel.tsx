import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileDown, FileText, Pencil, ScanText, Share2 } from 'lucide-react-native';

import type { Job, JobResult, PickedFile, ToolOptions } from '@/types';
import { useDocumentText, useLibraryMutations } from '@/hooks/useLibrary';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { useAuth } from '@/auth/authContext';
import { EXTRACT_CHUNK_THRESHOLD } from '@/lib/budgets';
import { ocrPageLimit } from '@/lib/uploadLimits';
import { getDocPermissions } from '@/lib/library/docPermissions';
import { saveJobResultToLibrary, saveTextToLibrary } from '@/lib/library/importers';
import { readBase64File, toAbsoluteUri, writeTempCacheFile } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { extractPageRange, readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { extractDocumentText, textLayerAvailable } from '@/lib/pdf/textLayer';
import {
  applyChunkResult,
  assembleText,
  CHUNK_SIZE,
  chunkRanges,
  clearExtractionRecord,
  isComplete,
  loadExtractionRecord,
  newRecord,
  nextPageOf,
  saveExtractionRecord,
  type ExtractionRecord,
} from '@/lib/textExtraction';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { formatRelative } from '@/lib/format';
import { looksServerCapped } from '@/lib/ocr/pageText';
import { getPreferences } from '@/lib/preferences';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { confirm } from '@/components/ui/ConfirmSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';
import { TranscribeAction } from '@/components/ai/TranscribeAction';

/**
 * The "Text" tab on the local document detail (Phase 5): extracted OCR text
 * with copy/edit/export, or an inline extract flow that runs the backend OCR
 * job right here (no tool screen detour), in the Settings OCR language
 * (English, Hindi, or both).
 */

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);

/** Pages are \f-separated in storage; render them as paragraph gaps. */
const displayText = (content: string) => content.replace(/\f+/g, '\n\n');

export const DocumentTextPanel = ({ doc }: { doc: LocalDocument }) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const colors = useColors();
  const text = useDocumentText(doc.id);
  const mut = useLibraryMutations();
  // The plan's OCR page limit (guest 10 by default): one OCR job may not hold
  // more pages, so both the whole-document threshold and the chunk size
  // shrink to it.
  const { planLimits } = useAuth();
  const ocrLimit = ocrPageLimit(planLimits);
  const chunkSize = Math.min(CHUNK_SIZE, ocrLimit);
  const chunkThreshold = Math.min(EXTRACT_CHUNK_THRESHOLD, ocrLimit);

  const isPdf = doc.fileType === 'pdf';
  const isImage = IMAGE_TYPES.has(doc.fileType);
  const canExtract = isPdf || isImage;

  const [phase, setPhase] = useState<
    'idle' | 'uploading' | 'processing' | 'chunking' | 'extracting-local'
  >('idle');
  /** Progress for the on-device text-layer pass (Phase 9). */
  const [localPct, setLocalPct] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  // Chunked extraction (Phase 17): live status + the persisted resume record.
  const [chunkStatus, setChunkStatus] = useState('');
  const [chunkPct, setChunkPct] = useState(0);
  const [resumeRecord, setResumeRecord] = useState<ExtractionRecord | null>(null);
  const cancelChunkRef = useRef(false);
  // The OCR job's searchable-PDF byproduct, offered (not auto-saved) after a
  // successful extract.
  const [pdfOffer, setPdfOffer] = useState<{ result: JobResult; jobId: string } | null>(null);
  const [savingPdf, setSavingPdf] = useState(false);

  const upload = useFileUpload();
  const job = useJob({
    onComplete: (finished) => {
      setPhase('idle');
      const extracted = finished.result?.extractedText;
      if (extracted) {
        mut.setText.mutate(
          { docId: doc.id, content: extracted, source: 'ocr', language: getPreferences().ocrLanguage },
          { onError: () => toast.error("Couldn't store the extracted text.") }
        );
        if (finished.result) setPdfOffer({ result: finished.result, jobId: finished.id });
        // Phase 19: the server caps extracted text at 512 KB — say so
        // instead of letting the missing tail look like an OCR failure.
        if (finished.result?.textTruncated) {
          toast.info('Text extracted — capped at 512 KB, so the end of this large document is not included.');
        } else {
          toast.success('Text extracted');
        }
      } else {
        toast.info('No readable text was found in this document.');
      }
    },
    onError: (message) => {
      setPhase('idle');
      toast.error(message || 'Text extraction failed — try again.');
    },
  });

  /** Phase 9: born-digital PDFs extract their REAL text layer on-device —
   *  instant, offline, exact. Returns true when it handled the extraction;
   *  false falls through to the OCR paths (scans, CJK-degraded text, oracle
   *  off/unavailable). */
  const tryTextLayer = async (): Promise<boolean> => {
    if (!isPdf || !textLayerAvailable()) return false;
    setPhase('extracting-local');
    try {
      const result = await extractDocumentText(doc, (done, total) =>
        setLocalPct(total > 0 ? Math.round((done / total) * 100) : 0)
      );
      if (!result.ok) {
        setPhase('idle');
        if (result.reason === 'encrypted') {
          toast.info('This PDF is password-protected — unlock it first, then extract.');
          return true; // handled: OCR would hit the same wall
        }
        return false; // scan or no oracle — the OCR path takes over
      }
      await mut.setText.mutateAsync({ docId: doc.id, content: result.text, source: 'text-layer' });
      setPhase('idle');
      toast.success('Text extracted from the PDF’s own text layer.');
      return true;
    } catch {
      setPhase('idle');
      return false; // any surprise → OCR fallback, never a dead end
    }
  };

  const extract = async () => {
    if (text.data?.source === 'edited') {
      // Guard the user's edits — they can still re-extract from the empty
      // state after clearing, but we never silently overwrite edited text.
      toast.info('This text was edited by hand — edit it instead of re-extracting.');
      return;
    }
    // Text layer first (Phase 9): exact and offline when the PDF has one.
    if (await tryTextLayer()) return;
    // Page budget (Phase 17), surfaced BEFORE the wait: big PDFs run as
    // resumable page-range chunks instead of one silent whole-document job.
    if (isPdf) {
      let pageCount = doc.pageCount ?? 0;
      if (pageCount === 0 && doc.fileSize <= WRITER_MAX_BYTES) {
        try {
          pageCount = (await readPdfPageInfo(await readBase64File(doc.filePath))).pageCount;
        } catch {
          // Unreadable probe — fall through to the whole-doc path.
        }
      }
      if (pageCount > chunkThreshold && doc.fileSize <= WRITER_MAX_BYTES) {
        const chunks = chunkRanges(pageCount, chunkSize).length;
        const ok = await confirm({
          title: `Extract ${pageCount} pages?`,
          message: `This runs in ${chunks} chunks so it stays cancellable — you can pause and resume anytime, and search works on pages already extracted.`,
          confirmLabel: 'Start',
        });
        if (ok) void runChunked(newRecord(doc.id, doc.fileSize, pageCount, chunkSize));
        return;
      }
    }

    setPhase('uploading');
    try {
      const picked: PickedFile = {
        uri: toAbsoluteUri(doc.filePath),
        name: `${doc.name}.${doc.fileType}`,
        size: doc.fileSize,
        mimeType: doc.mimeType ?? (isPdf ? 'application/pdf' : 'image/jpeg'),
      };
      const ids = await upload.uploadAll([picked]);
      setPhase('processing');
      // PDFs run the ocr tool; images go through scan-to-pdf's OCR path
      // (the ocr tool is PDF-only server-side).
      const language = getPreferences().ocrLanguage;
      const options = (isPdf ? { language } : { ocr: true, language }) as ToolOptions;
      job.createJob(isPdf ? 'ocr' : 'scan-to-pdf', ids, options);
    } catch {
      setPhase('idle');
      upload.reset();
      toast.error("Couldn't upload the document — check your connection.");
    }
  };

  /** Recovers a capped document's missing tail: the existing resumable
   *  chunk loop, started even under the usual page threshold. */
  const reextractInChunks = async () => {
    let pageCount = doc.pageCount ?? 0;
    try {
      if (pageCount === 0) pageCount = (await readPdfPageInfo(await readBase64File(doc.filePath))).pageCount;
    } catch {
      toast.error("Couldn't read this PDF's pages.");
      return;
    }
    if (pageCount > 0) void runChunked(newRecord(doc.id, doc.fileSize, pageCount, chunkSize));
  };

  const cancelExtract = () => {
    job.cancelJob();
    upload.reset();
    setPhase('idle');
  };

  // ── Chunked extraction (Phase 17) ──────────────────────────────────────────

  // Promise bridge over the callback-shaped useJob, so chunks can run as a
  // sequential await loop. One job in flight at a time by construction.
  const chunkResolverRef = useRef<{ resolve: (j: Job) => void; reject: (e: Error) => void } | null>(null);
  const chunkJob = useJob({
    onComplete: (finished) => chunkResolverRef.current?.resolve(finished),
    onError: (message) => chunkResolverRef.current?.reject(new Error(message || 'OCR failed')),
  });
  const runChunkJob = (ids: string[]): Promise<Job> =>
    new Promise((resolve, reject) => {
      chunkResolverRef.current = { resolve, reject };
      chunkJob.createJob('ocr', ids, { language: getPreferences().ocrLanguage } as ToolOptions);
    });

  // Resume detection: a persisted record for THIS file (size must match —
  // a replaced file invalidates the resume point).
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      void loadExtractionRecord(doc.id).then((record) => {
        if (cancelled || !record) return;
        if (record.fileSize !== doc.fileSize || isComplete(record)) {
          void clearExtractionRecord(doc.id);
          return;
        }
        setResumeRecord(record);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [doc.id, doc.fileSize]);

  /** Sequential chunk loop: build page-range PDF → upload → ocr job → fold
   *  text in → persist. Cumulative text stores after EVERY chunk, so search
   *  and read-aloud work on extracted-so-far pages, and any interruption
   *  resumes from the last chunk boundary. */
  const runChunked = async (record: ExtractionRecord) => {
    setPhase('chunking');
    cancelChunkRef.current = false;
    let rec = record;
    try {
      const base64 = await readBase64File(doc.filePath);
      const ranges = chunkRanges(rec.pageCount, rec.chunkSize);
      while (rec.nextChunk < ranges.length) {
        if (cancelChunkRef.current) {
          setResumeRecord(rec);
          setPhase('idle');
          toast.info(`Extraction paused at page ${nextPageOf(rec) + 1} — resume anytime.`);
          return;
        }
        const { start, end } = ranges[rec.nextChunk];
        setChunkStatus(`Pages ${start + 1}–${end} of ${rec.pageCount}`);
        setChunkPct(Math.round((start / rec.pageCount) * 100));
        const bytes = await extractPageRange(base64, start, end);
        const tempUri = writeTempCacheFile(`extract-chunk-${Date.now()}.pdf`, bytes);
        const ids = await upload.uploadAll([
          { uri: tempUri, name: `${doc.name}-p${start + 1}.pdf`, size: bytes.byteLength, mimeType: 'application/pdf' },
        ]);
        const finished = await runChunkJob(ids);
        rec = applyChunkResult(rec, finished.result?.extractedText ?? '');
        await saveExtractionRecord(rec);
        mut.setText.mutate({ docId: doc.id, content: assembleText(rec), source: 'ocr', language: getPreferences().ocrLanguage });
        upload.reset();
      }
      await clearExtractionRecord(doc.id);
      setResumeRecord(null);
      setPhase('idle');
      toast.success('Text extracted');
    } catch {
      // The record persisted at the last completed chunk — resumable.
      setResumeRecord(rec);
      setPhase('idle');
      toast.error('Extraction interrupted — you can resume from where it stopped.');
    } finally {
      upload.reset();
    }
  };

  const cancelChunked = () => {
    cancelChunkRef.current = true;
    chunkJob.cancelJob();
  };

  const onCopy = async () => {
    if (!text.data) return;
    // Phase 16: honour the source document's copy-extraction permission —
    // getDocPermissions is null (fail-open) for non-PDFs and probe failures.
    if ((await getDocPermissions(doc))?.copy === false) {
      toast.info("Copying text is restricted by this document's permissions.");
      return;
    }
    try {
      await copyToClipboard(text.data.content);
      toast.success('Copied to clipboard');
    } catch {
      toast.error("Couldn't copy the text.");
    }
  };

  const saveSearchablePdf = async () => {
    if (!pdfOffer) return;
    setSavingPdf(true);
    try {
      const saved = await saveJobResultToLibrary(pdfOffer.result, `${doc.name} (searchable)`, {
        source: 'tool',
        jobId: pdfOffer.jobId,
        orgId: doc.orgId,
      });
      setPdfOffer(null);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success('Searchable PDF saved');
      router.push({ pathname: '/library/[id]', params: { id: saved.id } });
    } catch {
      toast.error("Couldn't save the searchable PDF — try again.");
    } finally {
      setSavingPdf(false);
    }
  };

  const exportTxt = async () => {
    if (!text.data) return;
    try {
      const saved = await saveTextToLibrary(`${doc.name} (text)`, text.data.content);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success('Saved as TXT');
      router.push({ pathname: '/library/[id]', params: { id: saved.id } });
    } catch {
      toast.error("Couldn't save the TXT file.");
    }
  };

  if (text.isLoading) {
    return <Skeleton className="h-40 w-full rounded-2xl" />;
  }

  // ── Chunked extraction in progress (Phase 17) ──────────────────────────────
  if (phase === 'chunking') {
    return (
      <Card>
        <Text className="font-medium">Extracting text…</Text>
        <Text variant="caption" tone="muted" className="mt-1">
          {chunkStatus || 'Preparing the first chunk.'} Pausing keeps everything extracted so far.
        </Text>
        <View className="mt-3">
          <ProgressBar value={chunkPct} />
        </View>
        <Button title="Pause" variant="ghost" className="mt-3" onPress={cancelChunked} />
      </Card>
    );
  }

  // ── On-device text-layer extraction (Phase 9) ──────────────────────────────
  if (phase === 'extracting-local') {
    return (
      <Card>
        <Text className="font-medium">Reading the text layer…</Text>
        <Text variant="caption" tone="muted" className="mt-1">
          Extracting the PDF&apos;s own text on this device — no upload, works offline.
        </Text>
        <View className="mt-3">
          <ProgressBar value={localPct} />
        </View>
      </Card>
    );
  }

  // ── Extract-in-progress ────────────────────────────────────────────────────
  if (phase !== 'idle') {
    const processing = phase === 'processing';
    const pct = processing ? job.job?.progress.percentage ?? 0 : upload.progress;
    return (
      <Card>
        <Text className="font-medium">{processing ? 'Reading text…' : 'Uploading…'}</Text>
        <Text variant="caption" tone="muted" className="mt-1">
          {processing
            ? 'Running OCR on the document. This can take a minute for long documents.'
            : 'Sending the document for text recognition.'}
        </Text>
        <View className="mt-3">
          <ProgressBar value={pct} />
        </View>
        <Button title="Cancel" variant="ghost" className="mt-3" onPress={cancelExtract} />
      </Card>
    );
  }

  // ── Paused chunked extraction — resumable (Phase 17) ───────────────────────
  if (resumeRecord) {
    return (
      <Card>
        <Text className="font-medium">Extraction paused</Text>
        <Text variant="caption" tone="muted" className="mt-1">
          {`Stopped at page ${nextPageOf(resumeRecord) + 1} of ${resumeRecord.pageCount}. Pages already extracted are searchable now.`}
        </Text>
        <View className="mt-3 gap-2">
          <Button title="Resume extraction" onPress={() => void runChunked(resumeRecord)} />
          <Button
            title="Discard progress"
            variant="ghost"
            onPress={() => {
              void clearExtractionRecord(doc.id);
              setResumeRecord(null);
            }}
          />
        </View>
      </Card>
    );
  }

  // ── No text yet ────────────────────────────────────────────────────────────
  if (!text.data) {
    return (
      <Card>
        <EmptyState
          icon={ScanText}
          title="No text yet"
          subtitle={
            canExtract
              ? isPdf && textLayerAvailable()
                ? 'Extract the text to read, search, copy, and export it. PDFs with a real text layer extract instantly on-device; scans run text recognition (OCR) in English, Hindi, or both — set in Settings.'
                : 'Run text recognition (OCR) to read, search, copy, and export the text in this document — English, Hindi, or both, set in Settings.'
              : `Text extraction isn't available for .${doc.fileType} files.`
          }
          action={
            canExtract ? (
              <Button
                title={isPdf && textLayerAvailable() ? 'Extract text' : 'Extract text (OCR)'}
                variant="gradient"
                icon={<ScanText size={18} color={colors.onBrand} />}
                onPress={() => void extract()}
              />
            ) : undefined
          }
        />
        <View className="items-center">
          <TranscribeAction doc={doc} />
        </View>
      </Card>
    );
  }

  // ── Has text ───────────────────────────────────────────────────────────────
  // Provenance is the whole point of the 'text-layer' source (Phase 9): the
  // PDF's own text is exact; OCR is a recognition guess over pixels.
  const sourceLabel =
    text.data.source === 'edited'
      ? 'Edited by hand'
      : text.data.source === 'text-layer'
        ? "From the PDF's text layer"
        : 'Extracted (OCR)';
  const meta = `${sourceLabel} · ${formatRelative(new Date(text.data.updatedAt))}`;

  return (
    <View>
      <Card className="py-3">
        <Text variant="caption" tone="muted">
          {meta}
        </Text>
        {/* OCR text cut by the server's 512 KB cap (exact byte check — the
            old ≥500k-CHARACTER heuristic missed Hindi, whose characters are
            3 bytes, and flagged long text-layer/edited text that was never
            capped). The fix is chunked re-extraction: each 25-page chunk
            stays under the cap on its own. */}
        {looksServerCapped(text.data.content, text.data.source) ? (
          <View className="mt-1">
            <Text variant="caption" tone="muted">
              This text was capped at 512 KB — the end of the document is missing.
            </Text>
            {isPdf && doc.fileSize <= WRITER_MAX_BYTES ? (
              <View className="mt-1.5 items-start">
                <Button title="Re-extract in chunks" size="sm" variant="outline" onPress={() => void reextractInChunks()} />
              </View>
            ) : null}
          </View>
        ) : null}
        <ScrollView style={{ maxHeight: 320 }} className="mt-2" nestedScrollEnabled>
          <Text variant="body-sm" selectable>
            {displayText(text.data.content)}
          </Text>
        </ScrollView>
      </Card>

      {pdfOffer ? (
        <Button
          title={savingPdf ? 'Saving…' : 'Save searchable PDF to library'}
          variant="outline"
          loading={savingPdf}
          icon={<FileDown size={18} color={colors.primary} />}
          className="mt-3"
          onPress={() => void saveSearchablePdf()}
        />
      ) : null}

      <View className="mt-3 flex-row gap-2">
        {clipboardAvailable ? (
          <View className="flex-1">
            <Button
              title="Copy"
              variant="outline"
              icon={<Copy size={16} color={colors.primary} />}
              onPress={() => void onCopy()}
            />
          </View>
        ) : null}
        <View className="flex-1">
          <Button
            title="Edit"
            variant="outline"
            icon={<Pencil size={16} color={colors.primary} />}
            onPress={() => router.push({ pathname: '/library/edit-text', params: { docId: doc.id } })}
          />
        </View>
        <View className="flex-1">
          <Button
            title="Export"
            variant="outline"
            icon={<Share2 size={16} color={colors.primary} />}
            onPress={() => setExportOpen(true)}
          />
        </View>
      </View>
      {!clipboardAvailable ? (
        <Text variant="caption" tone="muted" className="mt-2">
          Copy becomes available after the next app update.
        </Text>
      ) : null}
      {/* OCR often returns junk on handwriting — the AI alternative. */}
      {text.data.source === 'ocr' ? <TranscribeAction doc={doc} compact /> : null}

      <ActionSheet
        visible={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export text"
        actions={[
          {
            label: 'Save as TXT',
            icon: FileText,
            onPress: () => void exportTxt(),
          },
          ...(isPdf
            ? [
                {
                  label: 'Export as DOCX (Word)',
                  icon: FileDown,
                  onPress: () =>
                    router.push({
                      pathname: '/tool/[toolId]',
                      params: { toolId: 'pdf-to-word', docId: doc.id },
                    }),
                },
                {
                  label: 'Make searchable PDF',
                  icon: ScanText,
                  onPress: () =>
                    router.push({
                      pathname: '/tool/[toolId]',
                      params: { toolId: 'ocr', docId: doc.id },
                    }),
                },
              ]
            : []),
        ]}
      />
    </View>
  );
};
