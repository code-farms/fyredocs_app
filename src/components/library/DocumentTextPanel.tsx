import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileDown, FileText, Pencil, ScanText, Share2 } from 'lucide-react-native';

import type { JobResult, PickedFile, ToolOptions } from '@/types';
import { useDocumentText, useLibraryMutations } from '@/hooks/useLibrary';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { getDocPermissions } from '@/lib/library/docPermissions';
import { saveJobResultToLibrary, saveTextToLibrary } from '@/lib/library/importers';
import { toAbsoluteUri } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { formatRelative } from '@/lib/format';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';

/**
 * The "Text" tab on the local document detail (Phase 5): extracted OCR text
 * with copy/edit/export, or an inline extract flow that runs the backend OCR
 * job right here (no tool screen detour). English-only until the optimize-pdf
 * image ships more language packs.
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

  const isPdf = doc.fileType === 'pdf';
  const isImage = IMAGE_TYPES.has(doc.fileType);
  const canExtract = isPdf || isImage;

  const [phase, setPhase] = useState<'idle' | 'uploading' | 'processing'>('idle');
  const [exportOpen, setExportOpen] = useState(false);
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
          { docId: doc.id, content: extracted, source: 'ocr', language: 'eng' },
          { onError: () => toast.error("Couldn't store the extracted text.") }
        );
        if (finished.result) setPdfOffer({ result: finished.result, jobId: finished.id });
        toast.success('Text extracted');
      } else {
        toast.info('No readable text was found in this document.');
      }
    },
    onError: (message) => {
      setPhase('idle');
      toast.error(message || 'Text extraction failed — try again.');
    },
  });

  const extract = async () => {
    if (text.data?.source === 'edited') {
      // Guard the user's edits — they can still re-extract from the empty
      // state after clearing, but we never silently overwrite edited text.
      toast.info('This text was edited by hand — edit it instead of re-extracting.');
      return;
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
      const options = (isPdf ? { language: 'eng' } : { ocr: true, language: 'eng' }) as ToolOptions;
      job.createJob(isPdf ? 'ocr' : 'scan-to-pdf', ids, options);
    } catch {
      setPhase('idle');
      upload.reset();
      toast.error("Couldn't upload the document — check your connection.");
    }
  };

  const cancelExtract = () => {
    job.cancelJob();
    upload.reset();
    setPhase('idle');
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

  // ── No text yet ────────────────────────────────────────────────────────────
  if (!text.data) {
    return (
      <Card>
        <EmptyState
          icon={ScanText}
          title="No text yet"
          subtitle={
            canExtract
              ? 'Run text recognition (OCR) to read, search, copy, and export the text in this document. English only for now.'
              : `Text extraction isn't available for .${doc.fileType} files.`
          }
          action={
            canExtract ? (
              <Button
                title="Extract text (OCR)"
                variant="gradient"
                icon={<ScanText size={18} color={colors.onBrand} />}
                onPress={() => void extract()}
              />
            ) : undefined
          }
        />
      </Card>
    );
  }

  // ── Has text ───────────────────────────────────────────────────────────────
  const meta = `${text.data.source === 'edited' ? 'Edited by hand' : 'Extracted (OCR)'} · ${formatRelative(
    new Date(text.data.updatedAt)
  )}`;

  return (
    <View>
      <Card className="py-3">
        <Text variant="caption" tone="muted">
          {meta}
        </Text>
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
