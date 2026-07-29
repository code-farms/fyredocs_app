import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { useScanSession } from '@/context/ScanSessionContext';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { PageEnhancement } from '@/lib/scanner/filters';
import { Button } from '@/components/ui/Button';

/**
 * Enhance route: a thin, Expo-Go-safe shell around the Skia editor. The
 * editor (and everything under it) imports Skia statically, so it is pulled
 * in via require() ONLY after the skiaAvailable check — in Expo Go this
 * screen renders a "needs a dev build" notice instead of crashing at import.
 */

export default function EnhanceScreen() {
  const router = useRouter();
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  const session = useScanSession();
  const page = session.pages.find((p) => p.id === pageId);

  // Navigation is a side effect — a page that vanished (removed on review
  // while this screen was open) closes the editor from an effect, not render.
  useEffect(() => {
    if (skiaAvailable && !page) router.back();
  }, [page, router]);

  if (!skiaAvailable) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Stack.Screen options={{ title: 'Enhance' }} />
        <Text className="text-center text-lg font-semibold text-foreground">
          Filters need a dev build
        </Text>
        <Text className="mt-1 text-center text-muted-foreground">
          On-device filters use Skia, which isn’t available in Expo Go. Install a development build
          to enhance scans.
        </Text>
        <View className="mt-6 w-full">
          <Button title="Go back" variant="outline" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  if (!page) return null; // effect above navigates back

  // Lazy so Expo Go never evaluates the Skia imports above this point.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EnhanceEditor } = require('@/components/scanner/EnhanceEditor') as {
    EnhanceEditor: React.ComponentType<{
      page: typeof page;
      onApply: (e: PageEnhancement) => void;
      onApplyAll: (e: PageEnhancement) => void;
    }>;
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Enhance' }} />
      <EnhanceEditor
        page={page}
        onApply={(e) => {
          session.applyEnhancement(page.id, e);
          router.back();
        }}
        onApplyAll={(e) => {
          session.applyEnhancementToAll(e);
          router.back();
        }}
      />
    </>
  );
}
