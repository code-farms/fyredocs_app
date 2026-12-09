import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import Slider from '@react-native-community/slider';
import { Camera, Download, ImageUp, Share2, ShieldCheck } from 'lucide-react-native';

import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Heading, Text } from '@/components/ui/Typography';
import { useAuth } from '@/auth/authContext';
import { EXAM_ASSETS, EXAM_SPECS, getExamSpec, type ExamAsset } from '@/content/exam/specs';
import { LOCAL_EVENTS } from '@/lib/activity/events';
import { trackActivity } from '@/lib/activity/track';
import { GallerySaveError, saveImageToGallery, shareLocalFile } from '@/lib/download';
import {
  ExamImageError,
  assertUsableImage,
  formatKB,
  parseCustomTarget,
  resizeForExam,
  type ExamResizeResult,
  type ExamTarget,
} from '@/lib/examImage';
import { captureImage, pickImages } from '@/lib/filePicker';
import type { PickedFile } from '@/types';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';

const ASSET_LABEL: Record<ExamAsset, string> = { photo: 'Photo', signature: 'Signature' };
const CUSTOM = 'custom';
const CUSTOM_DEFAULT = { width: '350', height: '450', minKB: '10', maxKB: '50' };

const STATUS: Record<ExamResizeResult['status'], { label: string; variant: BadgeVariant }> = {
  ok: { label: 'Within range', variant: 'success' },
  padded: { label: 'Padded to the minimum', variant: 'info' },
  'too-large': { label: 'Still too large', variant: 'destructive' },
};

/**
 * Exam photo/signature resizer (the app twin of /exam-photo-resize on the
 * web). Pick an exam or a custom size, pick or capture an image, slide the
 * crop, resize on-device, then save to the gallery or share. Nothing is uploaded.
 */
export default function ExamResizeScreen() {
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const params = useLocalSearchParams<{ exam?: string }>();
  const [slug, setSlug] = useState<string>(getExamSpec(params.exam) ? params.exam! : CUSTOM);
  const spec = getExamSpec(slug);
  const available = useMemo(() => (spec ? EXAM_ASSETS.filter((k) => spec.assets[k]) : []), [spec]);
  const [picked, setAsset] = useState<ExamAsset>('photo');
  // An exam without the picked asset falls back to one it does take.
  const asset = available.includes(picked) ? picked : (available[0] ?? picked);
  const [custom, setCustom] = useState(CUSTOM_DEFAULT);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [position, setPosition] = useState(0.5);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ExamResizeResult | null>(null);


  const assetSpec = spec?.assets[asset];
  const target: ExamTarget | string = assetSpec
    ? { width: assetSpec.width, height: assetSpec.height, minKB: assetSpec.minKB, maxKB: assetSpec.maxKB }
    : parseCustomTarget(custom);
  const label = `${spec?.slug ?? CUSTOM}-${spec ? asset : 'image'}`;

  const choose = async (from: 'gallery' | 'camera') => {
    const picked = from === 'gallery' ? await pickImages({ maxFiles: 1 }, 1) : await captureImage();
    const f = picked[0];
    if (!f) return;
    try {
      assertUsableImage(f.name, f.mimeType);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return;
    }
    setFile(f);
    setPosition(0.5);
    setResult(null);
  };

  const run = async () => {
    if (!file || typeof target === 'string') return;
    setBusy(true);
    setResult(null);
    try {
      const r = await resizeForExam(file, target, position, label);
      setResult(r);
      trackActivity(
        { eventType: LOCAL_EVENTS.examResized, metadata: { exam: spec?.slug ?? CUSTOM, asset: spec ? asset : 'custom', status: r.status } },
        { signedIn: isAuthenticated }
      );
    } catch (e) {
      toast.error(e instanceof ExamImageError ? e.message : 'Something went wrong while resizing. Try another image.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!result) return;
    setSaving(true);
    try {
      await saveImageToGallery(result.uri);
      toast.success('Saved to gallery');
      trackActivity(
        { eventType: LOCAL_EVENTS.examSaved, metadata: { exam: spec?.slug ?? CUSTOM, asset: spec ? asset : 'custom' } },
        { signedIn: isAuthenticated }
      );
    } catch (e) {
      toast.error(e instanceof GallerySaveError ? e.message : 'Could not save the image. Try Share instead.');
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (!result) return;
    try {
      await shareLocalFile(result.uri);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not share the image');
    }
  };

  const aspect = typeof target === 'string' ? 1 : target.width / target.height;
  const pct = `${Math.round(position * 100)}%`;

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-5 px-4 pb-12 pt-4">
      <Stack.Screen options={{ title: 'Exam photo & signature' }} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {[{ slug: CUSTOM, name: 'Custom' }, ...EXAM_SPECS].map((e) => {
          const active = slug === e.slug;
          return (
            <Pressable
              key={e.slug}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setSlug(e.slug);
                setResult(null);
              }}
              className={`min-h-9 justify-center rounded-full border px-4 ${active ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
              <Text className={active ? 'font-medium text-primary-foreground' : 'font-medium'}>{e.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {spec ? (
        <View className="gap-2">
          {available.length > 1 ? (
            <Segmented
              options={available.map((k) => ({ label: ASSET_LABEL[k], value: k }))}
              value={asset}
              onChange={(k) => {
                setAsset(k);
                setResult(null);
              }}
            />
          ) : null}
          {assetSpec ? (
            <Text tone="muted">
              {spec.name} {asset}: {assetSpec.width} × {assetSpec.height} px · JPG · {assetSpec.minKB}–{assetSpec.maxKB} KB
              {assetSpec.defaultSize
                ? ` (${assetSpec.defaultNote ?? 'the notice fixes no pixel size'}; this is a safe default — use Custom size to change it)`
                : ''}
            </Text>
          ) : null}
          {EXAM_ASSETS.map((k) =>
            spec.notes?.[k] ? (
              <Text key={k} variant="body-sm" tone="muted">
                {spec.notes[k]}
              </Text>
            ) : null
          )}
          <Text variant="caption" tone="subtle">
            Source: {spec.source.label}, checked {spec.checkedOn}.
          </Text>
        </View>
      ) : (
        <View className="gap-3">
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Input label="Width (px)" keyboardType="number-pad" value={custom.width} onChangeText={(v) => setCustom((c) => ({ ...c, width: v }))} />
            </View>
            <View className="flex-1">
              <Input label="Height (px)" keyboardType="number-pad" value={custom.height} onChangeText={(v) => setCustom((c) => ({ ...c, height: v }))} />
            </View>
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Input label="Min KB" keyboardType="number-pad" value={custom.minKB} onChangeText={(v) => setCustom((c) => ({ ...c, minKB: v }))} />
            </View>
            <View className="flex-1">
              <Input label="Max KB" keyboardType="number-pad" value={custom.maxKB} onChangeText={(v) => setCustom((c) => ({ ...c, maxKB: v }))} />
            </View>
          </View>
          {typeof target === 'string' ? (
            <Text variant="body-sm" className="text-destructive" accessibilityRole="alert">
              {target}
            </Text>
          ) : null}
        </View>
      )}

      <View className="flex-row gap-3">
        <View className="flex-1">
          <Button title="Gallery" variant="outline" icon={<ImageUp size={18} color={colors.foreground} />} onPress={() => void choose('gallery')} />
        </View>
        <View className="flex-1">
          <Button title="Camera" variant="outline" icon={<Camera size={18} color={colors.foreground} />} onPress={() => void choose('camera')} />
        </View>
      </View>

      {file && typeof target !== 'string' ? (
        <View className="gap-4">
          <View className="items-center">
            <View className="w-56 overflow-hidden rounded-lg border border-border bg-card" style={{ aspectRatio: aspect, maxHeight: 320 }}>
              <Image
                source={{ uri: file.uri }}
                contentFit="cover"
                contentPosition={{ left: pct, top: pct }}
                style={{ width: '100%', height: '100%' }}
                accessibilityLabel="Crop preview"
              />
            </View>
          </View>
          <View>
            <Text variant="body-sm" tone="muted">
              Move the crop
            </Text>
            <Slider
              accessibilityLabel="Move the crop"
              minimumValue={0}
              maximumValue={1}
              value={position}
              onSlidingComplete={(v) => {
                setPosition(v);
                setResult(null);
              }}
              minimumTrackTintColor={colors.primary}
            />
          </View>
          <Button title={busy ? 'Resizing…' : `Resize to ${target.width} × ${target.height} px`} loading={busy} onPress={() => void run()} />
        </View>
      ) : null}

      {result && typeof target !== 'string' ? (
        <View className="gap-3 rounded-xl border border-border bg-card p-4" accessibilityLiveRegion="polite">
          <Badge variant={STATUS[result.status].variant} label={STATUS[result.status].label} />
          <Heading level="h4">
            {result.width} × {result.height} px · {formatKB(result.bytes)}
          </Heading>
          {result.status === 'too-large' ? (
            <Text tone="muted">
              Even at the lowest quality this image is above {target.maxKB} KB. Use a plainer background or a tighter crop and try again.
            </Text>
          ) : (
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Button
                  title="Save to gallery"
                  loading={saving}
                  icon={<Download size={18} color={colors.primaryForeground} />}
                  onPress={() => void save()}
                />
              </View>
              <View className="flex-1">
                <Button title="Share" variant="outline" icon={<Share2 size={18} color={colors.foreground} />} onPress={() => void share()} />
              </View>
            </View>
          )}
        </View>
      ) : null}

      <View className="flex-row items-center gap-2">
        <ShieldCheck size={16} color={colors.mutedForeground} />
        <Text variant="body-sm" tone="muted" className="flex-1">
          Your photo never leaves your phone — the resize runs on this device.
        </Text>
      </View>
    </ScrollView>
  );
}
