import { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Crop, Loader, Plus, Trash2 } from 'lucide-react-native';

import { ScanPage, useScanSession } from '@/context/ScanSessionContext';
import { ScanToPdfOptions } from '@/types';
import { DOC_SIZE_LABELS, DocSize } from '@/lib/scanner/quad';
import { Segmented } from '@/components/ui/Segmented';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ProgressBar } from '@/components/ProgressBar';
import { useJob } from '@/hooks/useJob';
import { downloadAndShare } from '@/lib/download';
import { formatBytes } from '@/lib/format';

type Enhance = 'none' | 'grayscale' | 'bw' | 'color-boost';

export default function ReviewScreen() {
  const router = useRouter();
  const { pages, removePage, movePage, retryUpload, clear } = useScanSession();

  const [pageSize, setPageSize] = useState<DocSize>('auto');
  const [enhance, setEnhance] = useState<Enhance>('none');
  const [ocr, setOcr] = useState(false);
  const [language, setLanguage] = useState('eng');
  const [phase, setPhase] = useState<'review' | 'processing' | 'complete'>('review');
  const [downloading, setDownloading] = useState(false);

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

  const createPdf = () => {
    const uploadIds = pages.map((p) => p.uploadId).filter(Boolean) as string[];
    if (uploadIds.length !== pages.length) {
      Alert.alert('Still uploading', 'Wait for all pages to finish uploading.');
      return;
    }
    const effectiveSize = pageSize === 'auto' ? suggestedSize : pageSize;
    const options: ScanToPdfOptions = {
      ocr,
      ...(ocr ? { language } : {}),
      pageSize: effectiveSize,
      enhance,
      pages: pages.map((p) => {
        // Prefer user-adjusted corners; fall back to detected corners for
        // pages that didn't come pre-cropped from the native scanner.
        const corners = p.corners ?? (p.preCropped ? undefined : p.detected);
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

  const renderPage = (page: ScanPage, index: number) => (
    <View key={page.id} className="mb-3 flex-row rounded-2xl border border-border bg-card p-3">
      <Pressable onPress={() => router.push({ pathname: '/scanner/crop', params: { pageId: page.id } })}>
        <Image source={{ uri: page.uri }} className="h-24 w-[72px] rounded-lg bg-muted" resizeMode="cover" />
        {(page.corners ?? page.detected) && !page.preCropped ? (
          <View className="absolute bottom-1 right-1 rounded-full bg-primary p-1">
            <Crop size={10} color="#fff" />
          </View>
        ) : null}
      </Pressable>

      <View className="ml-3 flex-1 justify-between py-1">
        <View>
          <Text className="font-semibold text-foreground">Page {index + 1}</Text>
          <View className="mt-1 flex-row flex-wrap gap-1.5">
            <View className="rounded-full bg-muted px-2 py-0.5">
              <Text className="text-[11px] text-foreground">{DOC_SIZE_LABELS[page.detectedSize]}</Text>
            </View>
            {page.rotation !== 0 ? (
              <View className="rounded-full bg-muted px-2 py-0.5">
                <Text className="text-[11px] text-foreground">{page.rotation}°</Text>
              </View>
            ) : null}
            {page.preCropped ? (
              <View className="rounded-full bg-muted px-2 py-0.5">
                <Text className="text-[11px] text-foreground">Auto-cropped</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View className="flex-row items-center gap-1.5">
          {page.uploadStatus === 'uploaded' ? (
            <CheckCircle2 size={13} color="#16a34a" />
          ) : page.uploadStatus === 'failed' ? (
            <Pressable onPress={() => retryUpload(page.id)} className="flex-row items-center gap-1">
              <AlertCircle size={13} color="#ef4444" />
              <Text className="text-[11px] font-medium text-destructive">Retry upload</Text>
            </Pressable>
          ) : (
            <Loader size={13} color="#94a3b8" />
          )}
          <Text className="text-[11px] text-muted-foreground">{formatBytes(page.fileSize)}</Text>
        </View>
      </View>

      <View className="items-center justify-between py-0.5">
        <Pressable onPress={() => movePage(page.id, -1)} disabled={index === 0} hitSlop={6}>
          <ChevronLeft size={18} color={index === 0 ? '#cbd5e1' : '#64748b'} style={{ transform: [{ rotate: '90deg' }] }} />
        </Pressable>
        <Pressable
          onPress={() =>
            Alert.alert('Remove page?', undefined, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => removePage(page.id) },
            ])
          }
          hitSlop={6}>
          <Trash2 size={16} color="#ef4444" />
        </Pressable>
        <Pressable onPress={() => movePage(page.id, 1)} disabled={index === pages.length - 1} hitSlop={6}>
          <ChevronRight
            size={18}
            color={index === pages.length - 1 ? '#cbd5e1' : '#64748b'}
            style={{ transform: [{ rotate: '90deg' }] }}
          />
        </Pressable>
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
              <Plus size={16} color="#C20FBD" />
              <Text className="ml-1.5 font-medium text-primary">Scan more pages</Text>
            </Pressable>

            <Text className="mb-2 text-sm font-medium text-foreground">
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

            <Text className="mb-2 mt-4 text-sm font-medium text-foreground">Enhancement</Text>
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

            <View className="mt-4 flex-row items-center justify-between">
              <Text className="text-sm font-medium text-foreground">Make searchable (OCR)</Text>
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

            <View className="mt-6">
              <Button
                title={pages.length > 1 ? `Create PDF (${pages.length} pages)` : 'Create PDF'}
                onPress={createPdf}
                disabled={!allUploaded}
              />
              {!allUploaded && pages.length > 0 ? (
                <Text className="mt-2 text-center text-xs text-muted-foreground">
                  {anyFailed ? 'Some uploads failed — tap "Retry upload" on the page.' : 'Uploading pages…'}
                </Text>
              ) : null}
            </View>
          </>
        )}

        {phase === 'processing' && (
          <View className="mt-10">
            <Text className="mb-2 font-semibold text-foreground">
              {job.job?.progress.currentStep ?? 'Processing'}…
            </Text>
            <ProgressBar value={job.job?.progress.percentage ?? 0} />
            <Text className="mt-2 text-sm text-muted-foreground">{job.job?.progress.percentage ?? 0}%</Text>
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
            <CheckCircle2 size={56} color="#16a34a" />
            <Text className="mt-3 text-lg font-bold text-foreground">Scan ready!</Text>
            <Text className="mt-1 text-center text-muted-foreground">
              {job.job.result.fileName}
              {job.job.result.fileSize ? ` · ${formatBytes(job.job.result.fileSize)}` : ''}
            </Text>
            <View className="mt-6 w-full gap-3">
              <Button title={downloading ? 'Preparing…' : 'Download / Share'} loading={downloading} onPress={onDownload} />
              <Button title="Done" variant="outline" onPress={finish} />
            </View>
          </View>
        )}
      </ScrollView>
    </>
  );
}
