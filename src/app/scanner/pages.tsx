import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import {
  Camera,
  Copy,
  Crop,
  FlipHorizontal,
  Plus,
  Redo2,
  RefreshCcw,
  RotateCw,
  ScanLine,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react-native';

import { useScanSession } from '@/context/ScanSessionContext';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { useColors } from '@/theme/colors';
import { ActionSheet, type SheetAction } from '@/components/ui/ActionSheet';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { PageGrid } from '@/components/scanner/PageGrid';

/**
 * Page editor: drag-reorder grid + per-page structure actions. Review stays
 * the "options + submit" screen; this screen owns page order, geometry, and
 * presence (duplicate/delete/blank/replace) — with undo/redo in the header.
 */
export default function PagesScreen() {
  const router = useRouter();
  const colors = useColors();
  const session = useScanSession();
  const [sheetPageId, setSheetPageId] = useState<string | null>(null);

  const sheetPage = sheetPageId ? session.pages.find((p) => p.id === sheetPageId) : undefined;
  const sheetIndex = sheetPageId ? session.pages.findIndex((p) => p.id === sheetPageId) : -1;

  const pageActions = (id: string): SheetAction[] => [
    { label: 'Rotate 90°', icon: RotateCw, onPress: () => session.rotatePage(id, 90) },
    ...(skiaAvailable
      ? [{ label: 'Flip horizontal', icon: FlipHorizontal, onPress: () => session.flipPage(id) }]
      : []),
    { label: 'Duplicate', icon: Copy, onPress: () => session.duplicatePage(id) },
    {
      label: 'Replace (re-scan)',
      icon: RefreshCcw,
      onPress: () => {
        session.setReplaceTarget(id);
        // Land back on the camera; the scanner shows a "replacing page N" banner.
        router.dismissTo('/scanner');
      },
    },
    {
      label: 'Crop',
      icon: Crop,
      onPress: () => router.push({ pathname: '/scanner/crop', params: { pageId: id } }),
    },
    ...(skiaAvailable
      ? [
          {
            label: 'Enhance',
            icon: Wand2,
            onPress: () => router.push({ pathname: '/scanner/enhance', params: { pageId: id } }),
          },
        ]
      : []),
    {
      label: 'Delete page',
      icon: Trash2,
      destructive: true,
      onPress: () =>
        void confirm({ title: 'Delete this page?', confirmLabel: 'Delete', destructive: true }).then(
          (ok) => ok && session.removePage(id)
        ),
    },
  ];

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: 'Edit pages',
          headerRight: () => (
            <View className="flex-row">
              <IconButton icon={Undo2} label="Undo" disabled={!session.canUndo} onPress={session.undo} />
              <IconButton icon={Redo2} label="Redo" disabled={!session.canRedo} onPress={session.redo} />
            </View>
          ),
        }}
      />

      {session.pages.length === 0 ? (
        <EmptyState
          icon={ScanLine}
          title="No pages"
          subtitle={session.canUndo ? 'Undo to bring pages back, or scan new ones.' : 'Scan some pages to edit them here.'}
          action={<Button title="Scan pages" variant="gradient" onPress={() => router.dismissTo('/scanner')} />}
        />
      ) : (
        <ScrollView contentContainerClassName="pb-28">
          <PageGrid pages={session.pages} onReorder={session.reorderPages} onPressPage={setSheetPageId} />
        </ScrollView>
      )}

      <View className="absolute inset-x-0 bottom-0 flex-row gap-3 border-t border-border bg-background px-4 pb-8 pt-3">
        {skiaAvailable ? (
          <View className="flex-1">
            <Button
              title="Add blank page"
              variant="outline"
              icon={<Plus size={16} color={colors.primary} />}
              onPress={() => void session.addBlankPage()}
            />
          </View>
        ) : null}
        <View className="flex-1">
          <Button
            title="Scan more"
            variant="outline"
            icon={<Camera size={16} color={colors.primary} />}
            onPress={() => router.dismissTo('/scanner')}
          />
        </View>
      </View>

      <ActionSheet
        visible={sheetPageId !== null}
        onClose={() => setSheetPageId(null)}
        title={sheetPage ? `Page ${sheetIndex + 1}` : undefined}
        actions={sheetPageId ? pageActions(sheetPageId) : []}
      />
    </View>
  );
}
