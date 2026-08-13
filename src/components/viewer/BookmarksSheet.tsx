import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Bookmark as BookmarkIcon, ListTree, Pencil, Trash2 } from 'lucide-react-native';

import { useBookmarks, useLibraryMutations } from '@/hooks/useLibrary';
import type { LocalDocument } from '@/lib/library/types';
import { loadOutlinesForDoc, type OutlineEntry } from '@/lib/pdf/outlines';
import { useColors, withAlpha } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { IconButton } from '@/components/ui/IconButton';
import { PromptModal } from '@/components/ui/PromptModal';
import { Text } from '@/components/ui/Typography';

/**
 * Bookmarks + table of contents sheet (Phase 12). Bookmarks are the local
 * `document_bookmarks` rows; Contents comes from the PDF's /Outlines via
 * pdf-lib (size-gated — a caption explains when the file was too large to
 * parse). Both sections jump on tap.
 */

interface BookmarksSheetProps {
  visible: boolean;
  onClose: () => void;
  doc: LocalDocument;
  onJump: (page: number) => void;
}

export const BookmarksSheet = ({ visible, onClose, doc, onJump }: BookmarksSheetProps) => {
  const colors = useColors();
  const bookmarks = useBookmarks(doc.id);
  const mut = useLibraryMutations();

  const [outlines, setOutlines] = useState<OutlineEntry[]>([]);
  const [outlinesTooLarge, setOutlinesTooLarge] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  // Outlines load once per open, deferred off the sheet animation; the
  // module-level cache makes repeats free.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void loadOutlinesForDoc(doc).then(({ entries, tooLarge }) => {
        if (cancelled) return;
        setOutlines(entries);
        setOutlinesTooLarge(tooLarge);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [visible, doc]);

  const jump = (page: number) => {
    onClose();
    onJump(page);
  };

  const rows = bookmarks.data ?? [];

  return (
    <>
      <BottomSheet visible={visible} onClose={onClose} title="Bookmarks & contents">
        <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
          <View className="mb-1.5 flex-row items-center gap-1.5">
            <BookmarkIcon size={14} color={colors.mutedForeground} />
            {/* header role → VoiceOver/TalkBack heading rotor (Phase 21) */}
            <Text variant="caption" tone="muted" className="font-medium" accessibilityRole="header">
              Bookmarks
            </Text>
          </View>
          {rows.length === 0 ? (
            <Text variant="caption" tone="muted" className="mb-3">
              None yet — tap the bookmark icon in the reader to mark the current page.
            </Text>
          ) : (
            rows.map((b) => (
              <View key={b.id} className="flex-row items-center gap-1">
                <Pressable
                  onPress={() => jump(b.page)}
                  accessibilityRole="button"
                  accessibilityLabel={`Go to ${b.name}, page ${b.page + 1}`}
                  className="flex-1 flex-row items-center justify-between rounded-lg px-2 py-2.5 active:opacity-70">
                  <Text variant="body-sm" numberOfLines={2} className="flex-1 pr-2">
                    {b.name}
                  </Text>
                  <Text variant="caption" tone="muted">
                    p. {b.page + 1}
                  </Text>
                </Pressable>
                <IconButton
                  icon={Pencil}
                  label={`Rename ${b.name}`}
                  size="sm"
                  onPress={() => setRenaming({ id: b.id, name: b.name })}
                />
                <IconButton
                  icon={Trash2}
                  label={`Delete ${b.name}`}
                  size="sm"
                  color={colors.destructive}
                  onPress={() => mut.deleteBookmark.mutate({ id: b.id, docId: doc.id })}
                />
              </View>
            ))
          )}

          {outlines.length > 0 || outlinesTooLarge ? (
            <>
              <View className="mb-1.5 mt-4 flex-row items-center gap-1.5">
                <ListTree size={14} color={colors.mutedForeground} />
                <Text variant="caption" tone="muted" className="font-medium" accessibilityRole="header">
                  Contents
                </Text>
              </View>
              {outlinesTooLarge ? (
                <Text variant="caption" tone="muted">
                  This file is too large to read its table of contents on device.
                </Text>
              ) : (
                outlines.map((o, i) => (
                  <Pressable
                    key={`${o.page}-${i}`}
                    onPress={() => jump(o.page)}
                    accessibilityRole="button"
                    accessibilityLabel={`Go to ${o.title}, page ${o.page + 1}`}
                    className="flex-row items-center justify-between rounded-lg px-2 py-2.5 active:opacity-70"
                    style={o.depth > 0 ? { paddingLeft: 8 + o.depth * 16 } : undefined}>
                    <Text variant="body-sm" numberOfLines={2} className="flex-1 pr-2">
                      {o.title}
                    </Text>
                    <Text variant="caption" style={{ color: withAlpha(colors.mutedForeground, 0.9) }}>
                      p. {o.page + 1}
                    </Text>
                  </Pressable>
                ))
              )}
            </>
          ) : null}
          <View className="pb-2" />
        </ScrollView>
      </BottomSheet>

      <PromptModal
        visible={renaming !== null}
        title="Rename bookmark"
        initialValue={renaming?.name ?? ''}
        confirmLabel="Rename"
        onCancel={() => setRenaming(null)}
        onConfirm={(value) => {
          const name = value.trim();
          if (renaming && name) mut.renameBookmark.mutate({ id: renaming.id, name, docId: doc.id });
          setRenaming(null);
        }}
      />
    </>
  );
};
