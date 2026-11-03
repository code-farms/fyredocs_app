import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { BookOpen, RotateCw, ScanSearch, Undo2 } from 'lucide-react-native';

import { useScanSession } from '@/context/ScanSessionContext';
import { useColors } from '@/theme/colors';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { CornerEditor } from '@/components/scanner/CornerEditor';
import { Button } from '@/components/ui/Button';
import {
  ZERO_BOWS,
  bowsFromMids,
  isCurved,
  midsFromBows,
  pageMids,
  type EdgeMids,
} from '@/lib/scanner/curve';
import { DOC_SIZE_LABELS, Quad, classifyDocSize, fullImageQuad } from '@/lib/scanner/quad';

export default function CropScreen() {
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  const router = useRouter();
  const colors = useColors();
  const { pages, applyCrop } = useScanSession();

  const page = pages.find((p) => p.id === pageId);
  const [quad, setQuad] = useState<Quad>(() => page?.corners ?? page?.detected ?? fullImageQuad());
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(page?.rotation ?? 0);
  // Curved crop (Phase 23 §4) as BOWS from the straight edge midpoints, so a
  // corner drag carries the curve along. Seeded from the user's curve, or
  // detection's suggestion while the corners are still the detected ones.
  const [bows, setBows] = useState<EdgeMids | null>(() => {
    if (!page) return null;
    const m = pageMids(page);
    const base = page.corners ?? page.detected;
    return m && base ? bowsFromMids(base, m) : null;
  });
  const curved = bows !== null;
  const mids = bows ? midsFromBows(quad, bows) : undefined;
  /** Detection's suggestion as bows, for "Curved" on and "Detected". */
  const suggestedBows =
    page?.suggestedMids && page.detected ? bowsFromMids(page.detected, page.suggestedMids) : null;

  const sizeLabel = useMemo(() => {
    if (!page) return DOC_SIZE_LABELS.auto;
    return DOC_SIZE_LABELS[classifyDocSize(quad, page.width, page.height)];
  }, [quad, page]);

  if (!page) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="text-foreground">Page not found.</Text>
      </View>
    );
  }

  // A curve too slight to matter commits as an explicit flat crop (null),
  // so a stale detection suggestion can't reappear later.
  const committedMids = (): EdgeMids | null => (isCurved(quad, mids, page.width, page.height) ? mids : null);

  // applyCrop (not updatePage) so the commit lands in the undo history.
  const save = () => {
    applyCrop(page.id, {
      corners: quad,
      rotation,
      detectedSize: classifyDocSize(quad, page.width, page.height),
      edgeMids: committedMids(),
    });
    router.back();
  };

  // Same commit, but lands on the enhance editor instead of back on review —
  // replace (not push) so backing out of enhance skips this crop screen.
  const saveAndEnhance = () => {
    applyCrop(page.id, {
      corners: quad,
      rotation,
      detectedSize: classifyDocSize(quad, page.width, page.height),
      edgeMids: committedMids(),
    });
    router.replace({ pathname: '/scanner/enhance', params: { pageId: page.id } });
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Adjust crop' }} />
      <View className="flex-1 bg-black">
        <CornerEditor
          imageUri={page.uri}
          imageWidth={page.width}
          imageHeight={page.height}
          quad={quad}
          onChange={setQuad}
          mids={mids}
          onMidsChange={(m) => setBows(bowsFromMids(quad, m))}
        />

        <View className="border-t border-border bg-background px-4 pb-8 pt-3">
          <View className="mb-3 flex-row items-center justify-between">
            <View className="rounded-full bg-muted px-3 py-1">
              <Text className="text-xs font-medium text-foreground">Detected: {sizeLabel}</Text>
            </View>
            <View className="flex-row gap-4">
              <Pressable
                onPress={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Rotate page, currently ${rotation} degrees`}
                className="items-center active:opacity-60">
                <RotateCw size={20} color={colors.primary} />
                <Text className="text-xs text-muted-foreground">{rotation}°</Text>
              </Pressable>
              <Pressable
                onPress={() => setBows(curved ? null : (suggestedBows ?? ZERO_BOWS))}
                hitSlop={8}
                accessibilityRole="switch"
                accessibilityState={{ checked: curved }}
                accessibilityLabel="Curved page"
                accessibilityHint="Adds edge handles to flatten a curved book page"
                className="items-center active:opacity-60">
                <BookOpen size={20} color={curved ? colors.primary : colors.mutedForeground} />
                <Text className="text-xs text-muted-foreground">Curved</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!page.detected) return;
                  setQuad(page.detected);
                  if (curved) setBows(suggestedBows ?? ZERO_BOWS);
                }}
                disabled={!page.detected}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Use detected corners"
                accessibilityState={{ disabled: !page.detected }}
                className="items-center active:opacity-60">
                <ScanSearch size={20} color={page.detected ? colors.primary : colors.mutedForeground} />
                <Text className="text-xs text-muted-foreground">Detected</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setQuad(fullImageQuad());
                  setBows(null);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Reset crop to full page"
                className="items-center active:opacity-60">
                <Undo2 size={20} color={colors.primary} />
                <Text className="text-xs text-muted-foreground">Full</Text>
              </Pressable>
            </View>
          </View>
          <Button title="Apply crop" onPress={save} />
          {skiaAvailable ? (
            <View className="mt-2">
              <Button title="Apply & enhance" variant="outline" onPress={saveAndEnhance} />
            </View>
          ) : null}
        </View>
      </View>
    </>
  );
}
