import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileText, UploadCloud, X } from 'lucide-react-native';

import { getPopularTools, getToolById } from '@/config/tools';
import { getNavGroupMeta } from '@/config/navigation';
import { ImageToPdfOptions, PickedFile, ToolId, ToolOptions } from '@/types';
import { ToolIcon } from '@/components/ToolIcon';
import { ToolStepper } from '@/components/tools/ToolStepper';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ProgressBar } from '@/components/ProgressBar';
import { ToolOptionsPanel } from '@/components/options/ToolOptionsPanel';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useLocalDocument } from '@/hooks/useLibrary';
import { isFlagEnabled } from '@/lib/flags';
import { readBase64Uri, toAbsoluteUri, writeTempCacheFile } from '@/lib/library/files';
import { stripExtension } from '@/lib/library/ids';
import { linkServerDocument, savePdfToLibrary, saveJobResultToLibrary } from '@/lib/library/importers';
import { normalizeImageForEmbed } from '@/lib/pdf/imageInput';
import {
  buildPdfFromImages,
  extractPageRange,
  readPdfPageInfo,
  WRITER_MAX_BYTES,
  type NormalizedImage,
} from '@/lib/pdf/writer';
import { getPreferences } from '@/lib/preferences';
import { resolveDefaultOptions } from '@/lib/toolDefaults';
import { admitPickedFiles, captureImage, isImageTool, pickDocuments, pickImages } from '@/lib/filePicker';
import {
  formatMb,
  maxFileBytes,
  maxFilesPerJob,
  ocrPageLimit,
  planOcrParts,
  type PageRange,
} from '@/lib/uploadLimits';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { useOcrParts } from '@/hooks/useOcrParts';
import { OcrPageLimitSheet, type OcrPageLimitState } from '@/components/tools/OcrPageLimitSheet';
import { downloadAndShare } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { toast } from '@/lib/toast';
import { useColors, withAlpha } from '@/theme/colors';

/**
 * The single screen behind all ~40 tools.
 *
 * There is no per-tool screen: the tool is a route param, looked up in the registry
 * at src/config/tools.ts, and everything visible — title, accent colour, accepted
 * input types, options panel — is derived from that entry. Adding a tool means
 * adding a registry entry, not a file. The corollary is that a change here affects
 * every tool at once.
 *
 * Phase is explicit state rather than derived (the web app's ToolWorkbench derives
 * it) because the mobile flow has a distinct 'select' step for choosing between
 * documents, photos, and the camera, which has no equivalent on web.
 */
type Phase = 'select' | 'configure' | 'uploading' | 'processing' | 'complete';

const STEPS = ['Files', 'Process', 'Done'];

export default function ToolScreen() {
  const { toolId, docId } = useLocalSearchParams<{ toolId: string; docId?: string }>();
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { isAuthenticated, planLimits } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const tool = getToolById(toolId as ToolId);

  const [files, setFiles] = useState<PickedFile[]>([]);
  const [options, setOptions] = useState<ToolOptions>(
    tool ? resolveDefaultOptions(tool, getPreferences()) : {}
  );
  const [phase, setPhase] = useState<Phase>('select');
  const [downloading, setDownloading] = useState(false);
  const [saving, setSaving] = useState(false);
  // Phase 14 on-device image-to-pdf: progress + a "no Cancel" marker for the
  // processing card while pdf-lib builds locally.
  const [localBuilding, setLocalBuilding] = useState(false);
  const [localProgress, setLocalProgress] = useState(0);

  // OCR scan over the plan's page limit: split into parts or keep the first
  // pages (OcrPageLimitSheet / useOcrParts). `ocrLimit` drives the sheet;
  // `splitPlan` is the accepted split the Run button then executes.
  const [ocrLimit, setOcrLimit] = useState<(OcrPageLimitState & { file: PickedFile; base64: string }) | null>(null);
  const [splitPlan, setSplitPlan] = useState<{ base64: string; stem: string; parts: PageRange[]; merge: boolean } | null>(
    null
  );
  const ocrParts = useOcrParts();

  const upload = useFileUpload();
  const job = useJob({
    onComplete: () => setPhase('complete'),
    onError: (msg) => {
      // Phase 19 retry affordance: back to CONFIGURE, not select — the files
      // and options (a mistyped password especially) survive for another go.
      setPhase('configure');
      Alert.alert("That didn't work", msg);
    },
  });

  // ?docId= preloads a library document (the Tools row on local detail).
  // One-shot: the guard survives failure paths so the screen degrades to
  // the normal picker instead of retrying a broken preload every render.
  const preload = useLocalDocument(docId ?? '');
  const seededRef = useRef(false);
  useEffect(() => {
    if (!docId || !tool || seededRef.current || preload.isLoading) return;
    seededRef.current = true;
    const doc = preload.data;
    if (!doc || doc.trashedAt !== null) {
      toast.error("Couldn't load that document — pick a file instead.");
      return;
    }
    if (!tool.acceptedFileTypes.includes(`.${doc.fileType}`)) {
      toast.error(`${tool.name} doesn't accept .${doc.fileType} files.`);
      return;
    }
    const picked: PickedFile = {
      uri: toAbsoluteUri(doc.filePath),
      name: `${doc.name}.${doc.fileType}`,
      size: doc.fileSize,
      mimeType: doc.mimeType ?? 'application/pdf',
    };
    // Same plan limits as a manual pick — an oversize document is refused here.
    if (admitPickedFiles({ limits: planLimits, tool, existing: [], incoming: [picked] }).length === 0) return;
    // Deferred a tick so the seed doesn't cascade into the mount render
    // (scanner/index.tsx precedent for the set-state-in-effect rule).
    const t = setTimeout(() => setFiles((prev) => (prev.length > 0 ? prev : [picked])), 0);
    return () => clearTimeout(t);
  }, [docId, tool, preload.isLoading, preload.data, planLimits]);

  // One OCR scan over the plan's page limit (picked or preloaded from the
  // library) opens the split sheet — once per file. Files the on-device
  // writer can't load, or several at once, keep the server path, whose
  // TOO_MANY_PAGES sentence explains the limit.
  const ocrCheckedUriRef = useRef<string | null>(null);
  const singleOcrFile = tool?.id === 'ocr' && files.length === 1 ? files[0] : null;
  useEffect(() => {
    if (!singleOcrFile || ocrCheckedUriRef.current === singleOcrFile.uri) return;
    if (singleOcrFile.size > WRITER_MAX_BYTES) return;
    const limit = ocrPageLimit(planLimits);
    let cancelled = false;
    void (async () => {
      try {
        const base64 = await readBase64Uri(singleOcrFile.uri);
        const { pageCount } = await readPdfPageInfo(base64);
        if (cancelled) return;
        // Marked only once a check finished, so an interrupted check re-runs.
        ocrCheckedUriRef.current = singleOcrFile.uri;
        if (pageCount > limit) {
          setOcrLimit({ file: singleOcrFile, base64, pages: pageCount, limit, parts: planOcrParts(pageCount, limit) });
        }
      } catch {
        // Unreadable here — the server still checks the page count.
        if (!cancelled) ocrCheckedUriRef.current = singleOcrFile.uri;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [singleOcrFile, planLimits]);

  const accent = useMemo(
    () => (tool ? colors.category[getNavGroupMeta(tool.navGroup).categoryKey] : colors.primary),
    [tool, colors]
  );

  if (!tool) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="text-foreground">Unknown tool.</Text>
      </View>
    );
  }

  const stepIndex = phase === 'complete' ? 2 : phase === 'uploading' || phase === 'processing' ? 1 : 0;

  // Effective limits: the user's plan, narrowed by the tool's own caps.
  const fileCountLimit = maxFilesPerJob(planLimits, tool);
  const fileSizeLimit = maxFileBytes(planLimits, tool);

  // Every pick goes through the plan limits: an over-limit selection raises
  // an Alert naming the limit and adds nothing (never a silent slice).
  const admit = (incoming: PickedFile[]) => {
    const accepted = admitPickedFiles({ limits: planLimits, tool, existing: files, incoming });
    if (accepted.length) setFiles((prev) => [...prev, ...accepted]);
  };

  const acceptSplit = (merge: boolean) => {
    if (!ocrLimit) return;
    setSplitPlan({
      base64: ocrLimit.base64,
      stem: stripExtension(ocrLimit.file.name) || 'Scan',
      parts: ocrLimit.parts,
      merge,
    });
    setOcrLimit(null);
  };

  const acceptFirstPages = async () => {
    if (!ocrLimit) return;
    const { file, base64, limit } = ocrLimit;
    setOcrLimit(null);
    try {
      const bytes = await extractPageRange(base64, 0, limit);
      const name = `${stripExtension(file.name) || 'Scan'} (pages 1-${limit}).pdf`;
      const uri = writeTempCacheFile(`ocr-first-${Date.now()}.pdf`, bytes);
      setFiles([{ uri, name, size: bytes.byteLength, mimeType: 'application/pdf' }]);
    } catch {
      toast.error("Couldn't trim this PDF on the device.");
    }
  };

  const runSplitOcr = async (resume = false) => {
    if (!splitPlan) return;
    setPhase('processing');
    try {
      const docs = resume
        ? await ocrParts.resume()
        : await ocrParts.start({ ...splitPlan, options });
      if (!docs) return; // cancelled
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      setSplitPlan(null);
      if (docs.length === 1) {
        toast.success('OCR done — saved as one searchable PDF');
        router.replace({ pathname: '/library/[id]', params: { id: docs[0].id } });
      } else {
        toast.success(`OCR done — saved ${docs.length} parts to your library`);
        router.replace('/(tabs)/files');
      }
    } catch (e) {
      setPhase('configure');
      Alert.alert("That didn't work", e instanceof Error ? e.message : 'OCR failed.', [
        { text: 'Cancel', style: 'cancel', onPress: () => ocrParts.cancel() },
        { text: 'Retry from this part', onPress: () => void runSplitOcr(true) },
      ]);
    }
  };

  const addFiles = async () => {
    let picked: PickedFile[];
    try {
      picked = isImageTool(tool)
        ? await pickImages(tool, Math.max(fileCountLimit - files.length, 1))
        : await pickDocuments(tool);
    } catch {
      Alert.alert('Could not open picker', 'Please try again.');
      return;
    }
    admit(picked);
  };

  const addFromCamera = async () => {
    admit(await captureImage());
  };

  const removeFile = (uri: string) => {
    setFiles((prev) => prev.filter((f) => f.uri !== uri));
    setSplitPlan(null);
  };

  const canProceed = files.length >= tool.minFiles && files.length <= fileCountLimit && !tool.bespoke;

  /**
   * Phase 14: builds image-to-pdf ON-DEVICE (pdf-lib) — offline, no upload.
   * Returns true when the request was handled locally; false falls through
   * to the server path (whose payload carries no options — the backend
   * contract is unchanged). A password can't be applied on-device (pdf-lib
   * cannot encrypt): the local bytes chain into the password-protect job.
   */
  const runImageToPdfLocally = async (): Promise<boolean> => {
    const opts = options as ImageToPdfOptions;
    const password = (opts.password ?? '').trim();
    if (password && (opts.confirmPassword ?? '') !== password) {
      Alert.alert("Passwords don't match", 'Re-enter the confirmation and try again.');
      return true; // handled — stay on configure
    }
    // Backend contract (Phase 16): 4–128 chars. Rejecting here avoids
    // building + uploading the PDF only to 400 at job creation.
    if (password && password.length < 4) {
      Alert.alert('Password too short', 'Use at least 4 characters.');
      return true;
    }

    let bytes: Uint8Array;
    try {
      setLocalBuilding(true);
      setLocalProgress(0);
      setPhase('processing');
      const images: NormalizedImage[] = [];
      for (let i = 0; i < files.length; i += 1) {
        images.push(await normalizeImageForEmbed(files[i].uri, files[i].mimeType, opts.quality ?? 'high'));
        setLocalProgress(Math.round(((i + 1) / files.length) * 50));
      }
      bytes = await buildPdfFromImages(
        images,
        {
          pageSize: opts.pageSize ?? 'auto',
          margin: opts.margin ?? 'none',
          orientation: opts.orientation ?? 'auto',
        },
        (done, total) => setLocalProgress(50 + Math.round((done / total) * 50))
      );
    } catch {
      setLocalBuilding(false);
      setLocalProgress(0);
      setPhase('configure');
      toast.error("Couldn't build on this device — using the server instead.");
      return false; // fall through to the upload+job path
    }

    if (!password) {
      try {
        const name = stripExtension(files[0]?.name ?? '') || 'Images';
        const doc = await savePdfToLibrary(name, bytes, { pageCount: files.length });
        void queryClient.invalidateQueries({ queryKey: ['library'] });
        toast.success('PDF created on this device');
        router.replace({ pathname: '/library/[id]', params: { id: doc.id } });
      } catch {
        setPhase('configure');
        toast.error("Couldn't save the PDF — try again.");
      } finally {
        setLocalBuilding(false);
      }
      return true;
    }

    // Password chain: local bytes → cache temp (NOT the library docs dir) →
    // upload → backend password-protect job; the normal phases take over.
    try {
      setLocalBuilding(false);
      setPhase('uploading');
      const tempUri = writeTempCacheFile(`image-to-pdf-${Date.now()}.pdf`, bytes);
      const name = `${stripExtension(files[0]?.name ?? '') || 'Images'}.pdf`;
      const uploadIds = await upload.uploadAll([
        { uri: tempUri, name, size: bytes.byteLength, mimeType: 'application/pdf' },
      ]);
      setPhase('processing');
      job.createJob('password-protect', uploadIds, { password });
    } catch (e) {
      setPhase('configure');
      Alert.alert(
        'Upload failed',
        e instanceof Error ? e.message : 'Adding a password needs a connection — remove it to build offline.'
      );
    }
    return true;
  };

  const runJob = async () => {
    if (splitPlan) {
      await runSplitOcr();
      return;
    }
    if (tool.id === 'image-to-pdf' && isFlagEnabled('onDevicePdfWriter')) {
      if (await runImageToPdfLocally()) return;
    }
    setPhase('uploading');
    try {
      const uploadIds = await upload.uploadAll(files);
      setPhase('processing');
      job.createJob(tool.id, uploadIds, options);
    } catch (e) {
      setPhase('configure');
      Alert.alert('Upload failed', e instanceof Error ? e.message : 'Please try again.');
    }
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

  const restart = () => {
    upload.reset();
    job.resetJob();
    setFiles([]);
    setSplitPlan(null);
    setOptions(resolveDefaultOptions(tool, getPreferences()));
    setLocalBuilding(false);
    setLocalProgress(0);
    setPhase('select');
  };

  /** Saves the result to the device library (mirrors the scanner's flow —
   *  guests included) and lands on the new document. Failure keeps the
   *  screen so Save can be retried until the result expires. */
  const saveToDevice = async () => {
    const currentJob = job.job;
    const result = currentJob?.result;
    if (!currentJob || !result) return;
    setSaving(true);
    const orgId = activeOrgId ?? undefined;
    try {
      const name = stripExtension(result.fileName);
      const doc = await saveJobResultToLibrary(result, name, {
        source: 'tool',
        jobId: currentJob.id,
        orgId,
      });
      if (isAuthenticated) {
        void linkServerDocument(doc.id, currentJob.id, name, orgId);
      }
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      router.replace({ pathname: '/library/[id]', params: { id: doc.id } });
    } catch {
      toast.error("Couldn't save to this device — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const actionLabel = splitPlan
    ? `Run OCR on ${splitPlan.parts.length} parts`
    : (tool.actionLabel?.(files.length) ?? `Run ${tool.name}`);
  const nextTools = getPopularTools().filter((t) => t.id !== tool.id).slice(0, 3);

  return (
    <>
      <Stack.Screen options={{ title: tool.navLabel ?? tool.name }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
        {/* Header */}
        <View className="mb-5 flex-row items-center">
          <View
            className="h-12 w-12 items-center justify-center rounded-2xl"
            style={{ backgroundColor: withAlpha(accent, 0.13) }}>
            <ToolIcon name={tool.icon} color={accent} size={24} />
          </View>
          <View className="ml-3 flex-1">
            <Text className="text-xl font-bold text-foreground">{tool.name}</Text>
            <Text className="text-sm text-muted-foreground">{tool.description}</Text>
          </View>
        </View>

        <ToolStepper steps={STEPS} activeIndex={stepIndex} />

        {/* File selection + configure */}
        {(phase === 'select' || phase === 'configure') && (
          <View>
            {files.map((f) => (
              <View key={f.uri} className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
                <FileText size={20} color={accent} />
                <View className="ml-3 flex-1">
                  <Text numberOfLines={1} className="font-medium text-foreground">
                    {f.name}
                  </Text>
                  <Text className="text-xs text-muted-foreground">{formatBytes(f.size)}</Text>
                </View>
                <Pressable
                  onPress={() => removeFile(f.uri)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${f.name}`}
                  className="p-1">
                  <X size={18} color={colors.mutedForeground} />
                </Pressable>
              </View>
            ))}

            {files.length < fileCountLimit && (
              <Pressable
                onPress={addFiles}
                accessibilityRole="button"
                className="mb-2 items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/40 py-8 active:opacity-70">
                <View
                  className="mb-2 h-12 w-12 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: withAlpha(accent, 0.13) }}>
                  <UploadCloud size={22} color={accent} />
                </View>
                <Text className="text-base font-semibold text-foreground">
                  {isImageTool(tool) ? 'Choose photos' : 'Choose files'}
                </Text>
                <Text className="mt-0.5 text-xs text-muted-foreground">
                  {tool.minFiles >= fileCountLimit
                    ? `${tool.minFiles} file${tool.minFiles > 1 ? 's' : ''}`
                    : `${tool.minFiles}–${fileCountLimit} files`}{' '}
                  · up to {formatMb(fileSizeLimit)} each
                </Text>
              </Pressable>
            )}
            {isImageTool(tool) && files.length < fileCountLimit && (
              <Pressable
                onPress={addFromCamera}
                accessibilityRole="button"
                className="mb-2 items-center py-1 active:opacity-70">
                <Text className="text-sm font-medium text-primary">Take a photo</Text>
              </Pressable>
            )}

            {tool.optionsPanel || tool.bespoke ? (
              <ToolOptionsPanel
                tool={tool}
                value={options as Record<string, unknown>}
                onChange={(v) => setOptions(v as ToolOptions)}
              />
            ) : null}

            {splitPlan ? (
              <View className="mt-4 rounded-xl bg-muted p-3">
                <Text className="text-sm text-muted-foreground">
                  OCR runs in {splitPlan.parts.length} parts, one after another
                  {splitPlan.merge ? ', then joins them into one searchable PDF.' : ', saved as separate PDFs.'}
                </Text>
              </View>
            ) : null}

            <View className="mt-6">
              <Button title={actionLabel} variant="gradient" onPress={runJob} disabled={!canProceed} />
              {tool.bespoke ? (
                <Text className="mt-2 text-center text-xs text-muted-foreground">Not available on mobile yet.</Text>
              ) : null}
            </View>
          </View>
        )}

        {/* Uploading */}
        {phase === 'uploading' && (
          <Card className="mt-2">
            <Text className="mb-2 font-semibold text-foreground">Uploading…</Text>
            <ProgressBar value={upload.progress} color={accent} />
            <Text className="mt-2 text-sm text-muted-foreground">{upload.progress}%</Text>
          </Card>
        )}

        {/* Processing — also hosts the on-device build (no Cancel there:
            pdf-lib runs to completion in-process) */}
        {phase === 'processing' && splitPlan && (
          <Card className="mt-2">
            <Text className="mb-2 font-semibold text-foreground">{ocrParts.status.label || 'Starting'}…</Text>
            <ProgressBar value={ocrParts.status.percentage} color={accent} />
            <Text className="mt-2 text-sm text-muted-foreground">{ocrParts.status.percentage}%</Text>
            <View className="mt-5">
              <Button
                title="Cancel"
                variant="outline"
                onPress={() => {
                  ocrParts.cancel();
                  setPhase('configure');
                }}
              />
            </View>
          </Card>
        )}

        {phase === 'processing' && !splitPlan && (
          <Card className="mt-2">
            <Text className="mb-2 font-semibold text-foreground">
              {job.job?.progress.currentStep ??
                (localBuilding ? 'Building PDF on this device' : 'Processing')}
              …
            </Text>
            <ProgressBar value={job.job?.progress.percentage ?? localProgress} color={accent} />
            <Text className="mt-2 text-sm text-muted-foreground">
              {job.job?.progress.percentage ?? localProgress}%
            </Text>
            {!localBuilding ? (
              <View className="mt-5">
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => {
                    job.cancelJob();
                    setPhase('select');
                  }}
                />
              </View>
            ) : null}
          </Card>
        )}

        {/* Complete */}
        {phase === 'complete' && job.job?.result && (
          <View className="mt-2">
            <Card>
              <View className="items-center">
                <View
                  className="h-14 w-14 items-center justify-center rounded-full"
                  style={{ backgroundColor: colors.successSubtle }}>
                  <CheckCircle2 size={30} color={colors.success} />
                </View>
                <Text className="mt-3 text-lg font-bold text-foreground">All done!</Text>
                <Text className="mt-1 text-center text-muted-foreground">
                  {job.job.result.fileName}
                  {job.job.result.fileSize ? ` · ${formatBytes(job.job.result.fileSize)}` : ''}
                </Text>
              </View>
              <View className="mt-5 gap-3">
                <Button
                  title={saving ? 'Saving…' : 'Save to device'}
                  variant="gradient"
                  loading={saving}
                  onPress={() => void saveToDevice()}
                />
                <Button
                  title={downloading ? 'Preparing…' : 'Share'}
                  variant="outline"
                  loading={downloading}
                  icon={<Download size={18} color={colors.primary} />}
                  onPress={onDownload}
                />
                <Button title="Do another" variant="ghost" onPress={restart} />
              </View>
            </Card>

            {nextTools.length > 0 && (
              <View className="mt-6">
                <Text className="mb-2 text-base font-bold text-foreground">Try next</Text>
                {nextTools.map((t) => (
                  <Pressable
                    key={t.id}
                    onPress={() => router.replace(`/tool/${t.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={t.navLabel ?? t.name}
                    className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3 active:opacity-70">
                    <ToolIcon name={t.icon} color={colors.category[getNavGroupMeta(t.navGroup).categoryKey]} size={18} />
                    <Text className="ml-3 flex-1 font-medium text-foreground">{t.navLabel ?? t.name}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <OcrPageLimitSheet
        state={ocrLimit}
        showCreateAccount={!isAuthenticated}
        onClose={() => setOcrLimit(null)}
        onSplit={acceptSplit}
        onFirstPages={() => void acceptFirstPages()}
        onCreateAccount={() => {
          setOcrLimit(null);
          router.push('/(auth)/sign-up');
        }}
      />
    </>
  );
}
