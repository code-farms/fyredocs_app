import { useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Switch, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  CheckCircle2,
  LayoutGrid,
  Crop,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react-native';

import { ScanPage, useScanSession } from '@/context/ScanSessionContext';
import { ScanCleanup, ScanToPdfOptions } from '@/types';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { aiAvailable } from '@/lib/ai/provider';
import { extractScan, saveExtraction } from '@/lib/ai/extractRun';
import type { Extraction } from '@/lib/ai/extraction';
import { isFlagEnabled } from '@/lib/flags';
import { linkServerDocument, saveScanToLibrary } from '@/lib/library/importers';
import { setDocumentText } from '@/lib/library/store';
import { getPreferences } from '@/lib/preferences';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { FILTER_LABELS, isNeutralEnhancement } from '@/lib/scanner/filters';
import { insetMids, mirrorMidsH, pageMids } from '@/lib/scanner/curve';
import { DOC_SIZE_LABELS, DocSize, fullImageQuad, insetQuad, mirrorQuadH } from '@/lib/scanner/quad';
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
  const { pages, removePage, retryUpload, clear } = useScanSession();

  const [pageSize, setPageSize] = useState<DocSize>('auto');
  const [margin, setMargin] = useState<'none' | 'small' | 'normal' | 'large'>('none');
  const [enhance, setEnhance] = useState<Enhance>('none');
  const [ocr, setOcr] = useState(false);
  // Server-side clean-up (Phase 23 §4), applied to every page. Document-level
  // rather than per page: these run in the worker regardless of on-device
  // Skia, and a scan session is one document.
  const [cleanup, setCleanup] = useState<ScanCleanup>({});
  const [language, setLanguage] = useState<string>(() => getPreferences().ocrLanguage);
  const [docName, setDocName] = useState(() => `Scan ${format(new Date(), 'MMM d')}`);
  const [phase, setPhase] = useState<'review' | 'processing' | 'complete'>('review');
  const [downloading, setDownloading] = useState(false);
  const [saving, setSaving] = useState(false);

  // AI understanding of the finished scan (Phase 23 §3): started the moment
  // the PDF exists, so a suggested name is usually ready by the time the
  // user reaches Save. Best-effort — a failure only means no suggestion and
  // no Details card; it never blocks or delays saving.
  const [suggestion, setSuggestion] = useState<Extraction | null>(null);
  const extractionRef = useRef<Promise<Extraction | null> | null>(null);

  const job = useJob({
    onComplete: (finished) => {
      setPhase('complete');
      if (isAuthenticated && aiAvailable() && isFlagEnabled('aiReading')) {
        const first = pages[0];
        const promise = extractScan(
          finished.result?.extractedText,
          // Dimensions are read from the render: the enhanced bake may not
          // share the capture's recorded size.
          first ? { uri: first.enhancedUri ?? first.uri } : undefined,
        ).catch(() => null);
        extractionRef.current = promise;
        void promise.then((r) => {
          if (r && extractionRef.current === promise) setSuggestion(r);
        });
      }
    },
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
    // The uploadId choice and the corner transform must agree — factored so
    // they can never diverge: a page whose flipped bake failed ships the
    // UNflipped original, and its corners must then stay unmirrored.
    const usesEnhanced = (p: ScanPage) => p.enhancedUploadStatus === 'uploaded' && !!p.enhancedUploadId;
    const options: ScanToPdfOptions = {
      ocr,
      ...(ocr ? { language } : {}),
      pageSize: effectiveSize,
      ...(margin !== 'none' ? { margin } : {}),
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
        // flipH bakes mirrored pixels — corners detected on the unflipped
        // image must mirror WITH them, but only when the bake actually ships.
        // The curve follows its quad through the same two transforms, so a
        // curved crop never drifts off an inset or mirrored page. A curve
        // only exists with corners (it is relative to them).
        const base = p.corners ?? (p.preCropped ? undefined : p.detected);
        let edgeMids = base ? pageMids(p) : undefined;
        if (edgeMids && base && p.enhancement?.borderCleanup) {
          edgeMids = insetMids(base, edgeMids, 0.02);
        }
        if (edgeMids && p.enhancement?.flipH && usesEnhanced(p)) {
          edgeMids = mirrorMidsH(edgeMids);
        }
        if (p.enhancement?.flipH && usesEnhanced(p) && corners) {
          corners = mirrorQuadH(corners);
        }
        return {
          ...(corners ? { corners } : {}),
          ...(p.rotation ? { rotation: p.rotation } : {}),
          ...(corners && edgeMids ? { edgeMids } : {}),
          ...(Object.values(cleanup).some(Boolean) ? { cleanup } : {}),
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
   * "Save": writes the finished PDF's bytes to THIS DEVICE (guests included)
   * — the local library is primary and works offline afterwards. Bytes land
   * in the persistent library dir BEFORE the scan session's cache files are
   * cleared. For signed-in users the server copy still materializes from the
   * job event; a background task links it to the local row (best-effort).
   *
   * Failure: no local row is ever created without bytes. Guests keep the
   * Save button to retry (the job download URL stays valid until the result
   * expires); signed-in users fall back to the cloud copy.
   */
  const saveToLibrary = async () => {
    const currentJob = job.job;
    const result = currentJob?.result;
    if (!currentJob || !result) return;
    setSaving(true);
    const orgId = activeOrgId ?? undefined;
    try {
      const doc = await saveScanToLibrary(result, docName, { jobId: currentJob.id, orgId });
      // Store the extraction against the saved document, even if it is
      // still in flight — the write lands after navigation, and the Details
      // card picks it up via the library query.
      const pendingExtraction = extractionRef.current;
      extractionRef.current = null;
      if (pendingExtraction) {
        void pendingExtraction
          .then(async (r) => {
            if (!r) return;
            await saveExtraction(doc.id, r);
            void queryClient.invalidateQueries({ queryKey: ['library', 'extraction', doc.id] });
          })
          .catch(() => {});
      }
      if (result.extractedText) {
        // OCR sidecar → local text store (powers the Text tab + FTS search).
        // Non-fatal: a failure here just means "Extract text" runs again later.
        await setDocumentText(doc.id, result.extractedText, 'ocr', language).catch(() => {});
      }
      if (isAuthenticated) {
        void linkServerDocument(doc.id, currentJob.id, docName, orgId);
      }
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      clear();
      job.resetJob();
      // Single replace out of the nested scanner stack — the multi-step
      // dismissAll/back/push unwind was flagged as racy.
      router.replace({ pathname: '/library/[id]', params: { id: doc.id } });
    } catch {
      if (isAuthenticated) {
        toast.error("Couldn't save to this device — your scan will still appear in Files › Cloud.");
        finish();
      } else {
        // Guest: keep the screen so Save can be retried before the job expires.
        toast.error("Couldn't save — check your connection and try again.");
      }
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

      {/* Reordering moved to the drag grid in /scanner/pages — rows keep only
          the highest-frequency actions. */}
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
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: `Review (${pages.length})` }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
        {phase === 'review' && (
          <>
            <View className="mb-3">
              <Button
                title="Edit pages"
                variant="outline"
                icon={<LayoutGrid size={16} color={colors.primary} />}
                onPress={() => router.push('/scanner/pages')}
              />
            </View>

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
                { label: 'ID', value: 'id' },
                { label: 'Card', value: 'card' },
              ]}
            />

            <Text variant="body" className="mb-2 mt-4 font-medium">
              Margins
            </Text>
            <Segmented
              value={margin}
              onChange={setMargin}
              options={[
                { label: 'None', value: 'none' },
                { label: 'Small', value: 'small' },
                { label: 'Normal', value: 'normal' },
                { label: 'Large', value: 'large' },
              ]}
            />
            {margin !== 'none' && pageSize === 'auto' && suggestedSize === 'auto' ? (
              <Text variant="caption" tone="muted" className="mt-1.5">
                Margins need a fixed page size — pick A4, Letter, or ID card.
              </Text>
            ) : null}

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

            <Text variant="body" className="mb-1 mt-4 font-medium">
              Clean-up
            </Text>
            <Text variant="caption" tone="muted" className="mb-1">
              Runs when the PDF is built, so it shows in the result — not in the page previews.
            </Text>
            {(
              [
                ['shadows', 'Deep shadow removal'],
                ['background', 'Clean background (paper → white)'],
                ['fingers', 'Remove fingers at the edges'],
                ['holes', 'Remove punch holes'],
                ['glare', 'Reduce glare'],
                ...(skiaAvailable ? [] : ([['auto', 'Auto clean-up']] as const)),
              ] as const
            ).map(([key, label]) => (
              <View key={key} className="mt-1 flex-row items-center justify-between">
                <Text variant="body-sm">{label}</Text>
                <Switch
                  value={!!cleanup[key]}
                  onValueChange={(v) => setCleanup((c) => ({ ...c, [key]: v }))}
                  accessibilityLabel={label}
                />
              </View>
            ))}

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
            {job.job.result.warnings?.some((w) => w.code === 'glare') ? (
              <View className="mt-4 w-full rounded-2xl border border-border bg-card px-3 py-2.5" accessibilityLiveRegion="polite">
                <Text variant="body-sm">
                  {`Glare covered text on page ${job.job.result.warnings
                    .filter((w) => w.code === 'glare')
                    .map((w) => w.page)
                    .join(', ')} — reshoot at a slight angle to recover it.`}
                </Text>
              </View>
            ) : null}
            <Text variant="body-sm" className="mt-4 text-center">
              Name: <Text variant="body-sm" className="font-semibold">{docName}</Text>
            </Text>
            {suggestion?.title && suggestion.title !== docName ? (
              <View className="mt-2">
                <Button
                  title={`Use “${suggestion.title}”`}
                  size="sm"
                  variant="ghost"
                  icon={<Sparkles size={14} color={colors.primary} />}
                  onPress={() => setDocName(suggestion.title)}
                  accessibilityHint="Uses the AI-suggested document name"
                />
              </View>
            ) : null}
            <View className="mt-6 w-full gap-3">
              <Button
                title={saving ? 'Saving…' : isAuthenticated ? 'Save to library' : 'Save on this device'}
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
              <Text variant="caption" tone="muted" className="text-center">
                {isAuthenticated
                  ? 'Saved on this device · also in your cloud library'
                  : 'Saves to this device — no account needed.'}
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    </>
  );
}
