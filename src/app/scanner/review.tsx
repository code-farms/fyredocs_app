import { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Switch, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react-native';

import { ScanPage, useScanSession } from '@/context/ScanSessionContext';
import { ScanToPdfOptions } from '@/types';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { findDocumentByJob, updateDocument } from '@/api/documentsApi';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { FILTER_LABELS, isNeutralEnhancement } from '@/lib/scanner/filters';
import { DOC_SIZE_LABELS, DocSize, fullImageQuad, insetQuad } from '@/lib/scanner/quad';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/Badge';
import { Segmented } from '@/components/ui/Segmented';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';
import { useJob } from '@/hooks/useJob';
import { downloadAndShare } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { useColors } from '@/theme/colors';

type Enhance = 'none' | 'grayscale' | 'bw' | 'color-boost';

export default function ReviewScreen() {
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const { pages, removePage, movePage, retryUpload, clear } = useScanSession();

  const [pageSize, setPageSize] = useState<DocSize>('auto');
  const [enhance, setEnhance] = useState<Enhance>('none');
  const [ocr, setOcr] = useState(false);
  const [language, setLanguage] = useState('eng');
  const [docName, setDocName] = useState(() => `Scan ${format(new Date(), 'MMM d')}`);
  const [phase, setPhase] = useState<'review' | 'processing' | 'complete'>('review');
  const [downloading, setDownloading] = useState(false);
  const [saving, setSaving] = useState(false);

  const job = useJob({
    onComplete: () => setPhase('complete'),
    onError: (msg) => {
      setPhase('review');
      Alert.alert('Scan failed', msg);
    },
  });

  // Majority vote across pages, not the first page's size. A multi-page scan is
  // usually one document, so the most common detected size is a better default than
  // any single page — the first page in particular is often the least
  // representative (a cover or a photographed ID). 'auto' is excluded from the vote
  // so pages whose size could not be detected do not outvote the ones that were.
  const suggestedSize = useMemo((): DocSize => {
    const counts = new Map<DocSize, number>();
    pages.forEach((p) => counts.set(p.detectedSize, (counts.get(p.detectedSize) ?? 0) + 1));
    let best: DocSize = 'auto';
    let bestCount = 0;
    counts.forEach((count, size) => {
      if (size !== 'auto' && count > bestCount) {
        best = size;
        bestCount = count;
      }
    });
    return best;
  }, [pages]);

  const allUploaded = pages.length > 0 && pages.every((p) => p.uploadStatus === 'uploaded');
  const anyFailed = pages.some((p) => p.uploadStatus === 'failed');
  // Pages still baking/uploading their filtered variant. A 'failed' bake is
  // NOT pending — that page simply ships its original upload.
  const enhancePending = pages.some(
    (p) => p.enhancedUploadStatus === 'pending' || p.enhancedUploadStatus === 'uploading'
  );

  const createPdf = () => {
    // Filtered pages submit their baked upload; everything else (neutral
    // enhancement, failed bake, Expo Go) submits the original.
    const uploadIds = pages
      .map((p) => (p.enhancedUploadStatus === 'uploaded' && p.enhancedUploadId ? p.enhancedUploadId : p.uploadId))
      .filter(Boolean) as string[];
    if (uploadIds.length !== pages.length) {
      Alert.alert('Still uploading', 'Wait for all pages to finish uploading.');
      return;
    }
    const effectiveSize = pageSize === 'auto' ? suggestedSize : pageSize;
    const options: ScanToPdfOptions = {
      ocr,
      ...(ocr ? { language } : {}),
      pageSize: effectiveSize,
      // With on-device filters the pixels are already graded before upload —
      // the backend must not enhance again. The wire field stays for
      // compatibility (and carries the legacy choice in Expo Go).
      enhance: skiaAvailable ? 'none' : enhance,
      pages: pages.map((p) => {
        // Prefer user-adjusted corners; fall back to detected corners for
        // pages that didn't come pre-cropped from the native scanner.
        let corners = p.corners ?? (p.preCropped ? undefined : p.detected);
        // Border cleanup is pure geometry: pull the crop 2% toward the
        // centroid. Pre-cropped/uncropped pages get it against the full
        // frame, which trims the residual background sliver.
        if (p.enhancement?.borderCleanup) {
          corners = insetQuad(corners ?? fullImageQuad(), 0.02);
        }
        return {
          ...(corners ? { corners } : {}),
          ...(p.rotation ? { rotation: p.rotation } : {}),
        };
      }),
    };
    setPhase('processing');
    job.createJob('scan-to-pdf', uploadIds, options);
  };

  const onDownload = async () => {
    if (!job.job?.result) return;
    setDownloading(true);
    try {
      await downloadAndShare(job.job.result.downloadUrl, job.job.result.fileName);
    } catch (e) {
      Alert.alert('Download failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const finish = () => {
    clear();
    job.resetJob();
    router.dismissAll();
    router.back();
  };

  /**
   * "Save to library": the document already materializes server-side from
   * the completed job (document-service consumes the job event and stamps
   * metadata.jobId) — saving means finding that document, giving it the
   * user's name, and landing on it. Materialization is async, so a miss
   * inside the retry window is not an error: the scan still files itself.
   * NOTE: Phase 3 (local-first library) replaces this body with a local
   * store write; docName already feeds it.
   */
  const saveToLibrary = async () => {
    const currentJob = job.job;
    if (!currentJob) return;
    setSaving(true);
    const orgId = activeOrgId ?? undefined;
    try {
      const doc = await findDocumentByJob(currentJob.id, orgId);
      if (!doc) {
        toast.info('Your scan is being filed — it will appear in Files shortly.');
        finish();
        return;
      }
      const name = docName.trim();
      if (name && name !== doc.name) {
        await updateDocument(doc.id, { name }, orgId);
      }
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      clear();
      job.resetJob();
      // Unwind the scanner stack first, then open the document. If this
      // sequencing races on some router versions, replace with a single
      // router.replace('/document/…') — flagged in the plan.
      router.dismissAll();
      router.back();
      router.push({ pathname: '/document/[id]', params: { id: doc.id } });
    } catch {
      toast.error("Couldn't reach your library — the scan will still appear in Files.");
      finish();
    } finally {
      setSaving(false);
    }
  };

  const renderPage = (page: ScanPage, index: number) => (
    <View key={page.id} className="mb-3 flex-row rounded-2xl border border-border bg-card p-3">
      <Pressable onPress={() => router.push({ pathname: '/scanner/crop', params: { pageId: page.id } })}>
        <Image source={{ uri: page.uri }} className="h-24 w-[72px] rounded-lg bg-muted" resizeMode="cover" />
        {(page.corners ?? page.detected) && !page.preCropped ? (
          <View className="absolute bottom-1 right-1 rounded-full bg-primary p-1">
            <Crop size={10} color={colors.primaryForeground} />
          </View>
        ) : null}
      </Pressable>

      <View className="ml-3 flex-1 justify-between py-1">
        <View>
          <Text className="font-semibold">Page {index + 1}</Text>
          <View className="mt-1 flex-row flex-wrap gap-1.5">
            <Badge variant="muted" label={DOC_SIZE_LABELS[page.detectedSize]} />
            {page.rotation !== 0 ? <Badge variant="muted" label={`${page.rotation}°`} /> : null}
            {page.preCropped ? <Badge variant="muted" label="Auto-cropped" /> : null}
            {page.enhancement && !isNeutralEnhancement(page.enhancement) ? (
              <View className="rounded-full bg-primary/10 px-2 py-0.5">
                <Text variant="caption" className="font-medium text-primary">
                  {FILTER_LABELS[page.enhancement.filter]}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <View className="flex-row flex-wrap items-center gap-1.5">
          {page.uploadStatus === 'uploaded' ? (
            <CheckCircle2 size={13} color={colors.success} />
          ) : page.uploadStatus === 'failed' ? (
            <Pressable
              onPress={() => retryUpload(page.id)}
              accessibilityRole="button"
              accessibilityLabel="Retry upload">
              <Badge variant="destructive" label="Retry upload" />
            </Pressable>
          ) : (
            <Badge variant="muted" label="Uploading" />
          )}
          <Text variant="caption" tone="muted">
            {formatBytes(page.fileSize)}
          </Text>
          {page.enhancedUploadStatus === 'pending' || page.enhancedUploadStatus === 'uploading' ? (
            <Text variant="caption" tone="muted">
              · Enhancing…
            </Text>
          ) : null}
        </View>
      </View>

      <View className="items-center justify-between py-0.5">
        {skiaAvailable ? (
          <IconButton
            icon={Wand2}
            label={`Enhance page ${index + 1}`}
            size="sm"
            color={colors.primary}
            onPress={() => router.push({ pathname: '/scanner/enhance', params: { pageId: page.id } })}
          />
        ) : null}
        <IconButton
          icon={ChevronUp}
          label={`Move page ${index + 1} up`}
          size="sm"
          disabled={index === 0}
          onPress={() => movePage(page.id, -1)}
        />
        <IconButton
          icon={Trash2}
          label={`Remove page ${index + 1}`}
          size="sm"
          color={colors.destructive}
          onPress={() =>
            void confirm({ title: 'Remove page?', confirmLabel: 'Remove', destructive: true }).then(
              (ok) => ok && removePage(page.id)
            )
          }
        />
        <IconButton
          icon={ChevronDown}
          label={`Move page ${index + 1} down`}
          size="sm"
          disabled={index === pages.length - 1}
          onPress={() => movePage(page.id, 1)}
        />
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: `Review (${pages.length})` }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
        {phase === 'review' && (
          <>
            {pages.map(renderPage)}

            <Pressable
              onPress={() => router.back()}
              className="mb-5 flex-row items-center justify-center rounded-xl border border-dashed border-border py-3 active:opacity-70">
              <Plus size={16} color={colors.primary} />
              <Text className="ml-1.5 font-medium text-primary">Scan more pages</Text>
            </Pressable>

            <Text variant="body" className="mb-2 font-medium">
              Page size {pageSize === 'auto' && suggestedSize !== 'auto' ? `(detected: ${DOC_SIZE_LABELS[suggestedSize]})` : ''}
            </Text>
            <Segmented
              value={pageSize}
              onChange={setPageSize}
              options={[
                { label: 'Auto', value: 'auto' },
                { label: 'A4', value: 'a4' },
                { label: 'Letter', value: 'letter' },
                { label: 'ID card', value: 'id' },
              ]}
            />

            {skiaAvailable ? (
              // On-device filters replaced the backend enhance modes: each
              // page carries its own filter, edited via the wand on its row.
              <Text variant="caption" tone="muted" className="mt-4">
                Filters are applied per page — tap the wand on a page to enhance it.
              </Text>
            ) : (
              <>
                <Text variant="body" className="mb-2 mt-4 font-medium">
                  Enhancement
                </Text>
                <Segmented
                  value={enhance}
                  onChange={setEnhance}
                  options={[
                    { label: 'Original', value: 'none' },
                    { label: 'Grayscale', value: 'grayscale' },
                    { label: 'B&W scan', value: 'bw' },
                    { label: 'Color boost', value: 'color-boost' },
                  ]}
                />
              </>
            )}

            <View className="mt-4 flex-row items-center justify-between">
              <Text variant="body" className="font-medium">
                Make searchable (OCR)
              </Text>
              <Switch value={ocr} onValueChange={setOcr} />
            </View>
            {ocr ? (
              <View className="mt-2">
                <Segmented
                  value={language}
                  onChange={setLanguage}
                  options={[
                    { label: 'English', value: 'eng' },
                    { label: 'Deutsch', value: 'deu' },
                    { label: 'Français', value: 'fra' },
                    { label: 'Español', value: 'spa' },
                    { label: 'हिन्दी', value: 'hin' },
                  ]}
                />
              </View>
            ) : null}

            <View className="mt-4">
              <Input label="Document name" value={docName} onChangeText={setDocName} />
            </View>

            <View className="mt-4">
              <Button
                title={pages.length > 1 ? `Create PDF (${pages.length} pages)` : 'Create PDF'}
                onPress={createPdf}
                disabled={!allUploaded || enhancePending}
              />
              {(!allUploaded || enhancePending) && pages.length > 0 ? (
                <Text variant="caption" tone="muted" className="mt-2 text-center">
                  {anyFailed
                    ? 'Some uploads failed — tap "Retry upload" on the page.'
                    : enhancePending && allUploaded
                      ? 'Enhancing pages…'
                      : 'Uploading pages…'}
                </Text>
              ) : null}
            </View>
          </>
        )}

        {phase === 'processing' && (
          <View className="mt-10">
            <Text className="mb-2 font-semibold">
              {job.job?.progress.currentStep ?? 'Processing'}…
            </Text>
            <ProgressBar value={job.job?.progress.percentage ?? 0} />
            <Text tone="muted" className="mt-2">
              {job.job?.progress.percentage ?? 0}%
            </Text>
            <View className="mt-8">
              <Button
                title="Cancel"
                variant="outline"
                onPress={() => {
                  job.cancelJob();
                  setPhase('review');
                }}
              />
            </View>
          </View>
        )}

        {phase === 'complete' && job.job?.result && (
          <View className="mt-8 items-center">
            <CheckCircle2 size={56} color={colors.success} />
            <Text className="mt-3 text-lg font-bold">Scan ready!</Text>
            <Text tone="muted" className="mt-1 text-center">
              {job.job.result.fileName}
              {job.job.result.fileSize ? ` · ${formatBytes(job.job.result.fileSize)}` : ''}
            </Text>
            {isAuthenticated ? (
              <View className="mt-6 w-full gap-3">
                <Button
                  title={saving ? 'Saving…' : 'Save to library'}
                  variant="gradient"
                  loading={saving}
                  onPress={() => void saveToLibrary()}
                />
                <Button
                  title={downloading ? 'Preparing…' : 'Share'}
                  variant="outline"
                  loading={downloading}
                  onPress={() => void onDownload()}
                />
                <Button title="Done" variant="ghost" onPress={finish} />
              </View>
            ) : (
              <View className="mt-6 w-full gap-3">
                <Button
                  title={downloading ? 'Preparing…' : 'Download / Share'}
                  loading={downloading}
                  onPress={() => void onDownload()}
                />
                <Button title="Done" variant="outline" onPress={finish} />
                <Text variant="caption" tone="muted" className="text-center">
                  Sign in to keep scans in your library.
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </>
  );
}
