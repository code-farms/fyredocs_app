import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Download, FileText, Plus, X } from 'lucide-react-native';

import { getToolById } from '@/config/tools';
import { getNavGroupMeta } from '@/config/navigation';
import { PickedFile, ToolId, ToolOptions } from '@/types';
import { ToolIcon } from '@/components/ToolIcon';
import { Button } from '@/components/ui/Button';
import { ProgressBar } from '@/components/ProgressBar';
import { ToolOptionsPanel } from '@/components/options/ToolOptionsPanel';
import { captureImage, isImageTool, pickDocuments, pickImages } from '@/lib/filePicker';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { downloadAndShare } from '@/lib/download';
import { formatBytes } from '@/lib/format';

type Phase = 'select' | 'configure' | 'uploading' | 'processing' | 'complete';

export default function ToolScreen() {
  const { toolId } = useLocalSearchParams<{ toolId: string }>();
  const router = useRouter();
  const tool = getToolById(toolId as ToolId);

  const [files, setFiles] = useState<PickedFile[]>([]);
  const [options, setOptions] = useState<ToolOptions>((tool?.defaultOptions as ToolOptions) ?? {});
  const [phase, setPhase] = useState<Phase>('select');
  const [downloading, setDownloading] = useState(false);

  const upload = useFileUpload();
  const job = useJob({
    onComplete: () => setPhase('complete'),
    onError: (msg) => {
      setPhase('select');
      Alert.alert('Job failed', msg);
    },
  });

  const accent = useMemo(() => (tool ? getNavGroupMeta(tool.navGroup).color : '#6366f1'), [tool]);

  if (!tool) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="text-foreground">Unknown tool.</Text>
      </View>
    );
  }

  const addFiles = async () => {
    try {
      const picked = isImageTool(tool) ? await pickImages(tool) : await pickDocuments(tool);
      if (picked.length === 0) return;
      setFiles((prev) => [...prev, ...picked].slice(0, tool.maxFiles));
    } catch {
      Alert.alert('Could not open picker', 'Please try again.');
    }
  };

  const addFromCamera = async () => {
    const shot = await captureImage();
    if (shot.length) setFiles((prev) => [...prev, ...shot].slice(0, tool.maxFiles));
  };

  const removeFile = (uri: string) => setFiles((prev) => prev.filter((f) => f.uri !== uri));

  const canProceed = files.length >= tool.minFiles && files.length <= tool.maxFiles && !tool.bespoke;

  const runJob = async () => {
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
    setOptions((tool.defaultOptions as ToolOptions) ?? {});
    setPhase('select');
  };

  const actionLabel = tool.actionLabel?.(files.length) ?? `Run ${tool.name}`;

  return (
    <>
      <Stack.Screen options={{ title: tool.navLabel ?? tool.name }} />
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
        {/* Header */}
        <View className="mb-5 flex-row items-center">
          <View className="h-12 w-12 items-center justify-center rounded-xl" style={{ backgroundColor: `${accent}1A` }}>
            <ToolIcon name={tool.icon} color={accent} />
          </View>
          <View className="ml-3 flex-1">
            <Text className="text-xl font-bold text-foreground">{tool.name}</Text>
            <Text className="text-sm text-muted-foreground">{tool.description}</Text>
          </View>
        </View>

        {/* File selection */}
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
                <Pressable onPress={() => removeFile(f.uri)} hitSlop={8} className="p-1">
                  <X size={18} color="#94a3b8" />
                </Pressable>
              </View>
            ))}

            {files.length < tool.maxFiles && (
              <Pressable
                onPress={addFiles}
                className="mb-2 flex-row items-center justify-center rounded-xl border border-dashed border-border bg-card py-4 active:opacity-70">
                <Plus size={18} color={accent} />
                <Text className="ml-2 font-medium text-foreground">
                  {isImageTool(tool) ? 'Choose photos' : 'Choose files'}
                </Text>
              </Pressable>
            )}
            {isImageTool(tool) && files.length < tool.maxFiles && (
              <Pressable onPress={addFromCamera} className="mb-2 items-center py-1 active:opacity-70">
                <Text className="text-sm font-medium text-primary">Take a photo</Text>
              </Pressable>
            )}

            <Text className="mt-1 text-xs text-muted-foreground">
              {tool.minFiles === tool.maxFiles
                ? `${tool.minFiles} file${tool.minFiles > 1 ? 's' : ''}`
                : `${tool.minFiles}–${tool.maxFiles} files`}{' '}
              · up to {formatBytes(tool.maxFileSize)} each
            </Text>

            {tool.optionsPanel || tool.bespoke ? (
              <ToolOptionsPanel tool={tool} value={options as Record<string, unknown>} onChange={(v) => setOptions(v as ToolOptions)} />
            ) : null}

            <View className="mt-6">
              <Button title={actionLabel} onPress={runJob} disabled={!canProceed} />
              {tool.bespoke ? (
                <Text className="mt-2 text-center text-xs text-muted-foreground">Not available on mobile yet.</Text>
              ) : null}
            </View>
          </View>
        )}

        {/* Uploading */}
        {phase === 'uploading' && (
          <View className="mt-6">
            <Text className="mb-2 font-semibold text-foreground">Uploading…</Text>
            <ProgressBar value={upload.progress} color={accent} />
            <Text className="mt-2 text-sm text-muted-foreground">{upload.progress}%</Text>
          </View>
        )}

        {/* Processing */}
        {phase === 'processing' && (
          <View className="mt-6">
            <Text className="mb-2 font-semibold text-foreground">{job.job?.progress.currentStep ?? 'Processing'}…</Text>
            <ProgressBar value={job.job?.progress.percentage ?? 0} color={accent} />
            <Text className="mt-2 text-sm text-muted-foreground">{job.job?.progress.percentage ?? 0}%</Text>
            <View className="mt-6">
              <Button title="Cancel" variant="outline" onPress={() => { job.cancelJob(); setPhase('select'); }} />
            </View>
          </View>
        )}

        {/* Complete */}
        {phase === 'complete' && job.job?.result && (
          <View className="mt-4 items-center">
            <CheckCircle2 size={56} color="#16a34a" />
            <Text className="mt-3 text-lg font-bold text-foreground">Done!</Text>
            <Text className="mt-1 text-center text-muted-foreground">
              {job.job.result.fileName}
              {job.job.result.fileSize ? ` · ${formatBytes(job.job.result.fileSize)}` : ''}
            </Text>
            <View className="mt-6 w-full gap-3">
              <Button
                title={downloading ? 'Preparing…' : 'Download / Share'}
                loading={downloading}
                onPress={onDownload}
              />
              <Button title="Do another" variant="outline" onPress={restart} />
              <Button title="Back to tools" variant="ghost" onPress={() => router.replace('/(tabs)')} />
            </View>
            <View className="mt-2 flex-row items-center">
              <Download size={14} color="#94a3b8" />
              <Text className="ml-1 text-xs text-muted-foreground">Saved via your device share sheet</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </>
  );
}
