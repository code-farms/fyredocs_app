import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Check, ChevronLeft, ChevronRight, Folder, FolderPlus } from 'lucide-react-native';

import { useLibraryMutations, useLocalFolders } from '@/hooks/useLibrary';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { IconButton } from '@/components/ui/IconButton';
import { PromptModal } from '@/components/ui/PromptModal';
import { Text } from '@/components/ui/Typography';

/**
 * Nested folder picker: drill through the tree, select any level (or root).
 * Tapping a row SELECTS that folder; the trailing chevron drills into it.
 * "New folder here" chains a PromptModal AFTER the sheet dismisses (iOS
 * presents one modal at a time), then reports the fresh folder as selected.
 *
 * Reused beyond Phase 3 (merge targets, default-save location, …).
 */

interface FolderPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Highlighted as the current location. */
  currentFolderId: string | null;
  /** null = root. Fired after the sheet has fully dismissed. */
  onSelect: (folderId: string | null) => void;
  allowCreate?: boolean;
}

export const FolderPickerSheet = ({
  visible,
  onClose,
  title = 'Move to folder',
  currentFolderId,
  onSelect,
  allowCreate = true,
}: FolderPickerSheetProps) => {
  const colors = useColors();
  const folders = useLocalFolders();
  const mut = useLibraryMutations();

  // Drill state: the folder level currently listed (null = root).
  const [level, setLevel] = useState<string | null>(null);
  const pendingRef = useRef<{ kind: 'select'; folderId: string | null } | { kind: 'create' } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  // Where "New folder here" creates — captured when the chain starts, since
  // the sheet (and its level state) unmounts before the prompt confirms.
  const createParentRef = useRef<string | null>(null);

  // Hidden folders never appear as move targets — moving a doc into one
  // should be a deliberate act from the (unlocked) Files view, not a picker.
  const all = useMemo(() => (folders.data ?? []).filter((f) => !f.hidden), [folders.data]);
  const children = useMemo(
    () => all.filter((f) => f.parentId === level).sort((a, b) => a.name.localeCompare(b.name)),
    [all, level]
  );
  const levelFolder = level ? all.find((f) => f.id === level) : undefined;

  const park = (action: NonNullable<typeof pendingRef.current>) => {
    pendingRef.current = action;
    onClose();
  };

  return (
    <>
      <BottomSheet
        visible={visible}
        onClose={onClose}
        title={title}
        onDismissed={() => {
          const action = pendingRef.current;
          pendingRef.current = null;
          if (!action) {
            setLevel(null);
            return;
          }
          if (action.kind === 'select') {
            setLevel(null);
            onSelect(action.folderId);
          } else {
            createParentRef.current = level;
            setLevel(null);
            setCreateOpen(true);
          }
        }}>
        <View className="mb-2 flex-row items-center gap-1">
          {level !== null ? (
            <IconButton
              icon={ChevronLeft}
              label="Back to parent folder"
              size="sm"
              onPress={() => setLevel(levelFolder?.parentId ?? null)}
            />
          ) : null}
          <Text tone="muted" variant="body-sm" className="flex-1" numberOfLines={1}>
            {levelFolder ? levelFolder.name : 'On device'}
          </Text>
        </View>

        <ScrollView className="max-h-96">
          {/* Select the level itself */}
          <Pressable
            onPress={() => park({ kind: 'select', folderId: level })}
            accessibilityRole="button"
            accessibilityLabel={`Move here: ${levelFolder ? levelFolder.name : 'On device'}`}
            className="mb-1 flex-row items-center gap-3 rounded-xl px-2 py-3 active:bg-muted">
            <Check size={18} color={colors.primary} />
            <Text className="font-medium text-primary">Move here</Text>
            {currentFolderId === level ? (
              <Text variant="caption" tone="muted">
                (current location)
              </Text>
            ) : null}
          </Pressable>

          {children.map((f) => (
            <View key={f.id} className="flex-row items-center">
              <Pressable
                onPress={() => park({ kind: 'select', folderId: f.id })}
                accessibilityRole="button"
                accessibilityLabel={`Select folder ${f.name}`}
                className="flex-1 flex-row items-center gap-3 rounded-xl px-2 py-3 active:bg-muted">
                <Folder size={18} color={colors.accentForeground} />
                <Text className="flex-1" numberOfLines={1}>
                  {f.name}
                </Text>
                {currentFolderId === f.id ? <Check size={16} color={colors.mutedForeground} /> : null}
              </Pressable>
              <IconButton
                icon={ChevronRight}
                label={`Open folder ${f.name}`}
                size="sm"
                onPress={() => setLevel(f.id)}
              />
            </View>
          ))}

          {allowCreate ? (
            <Pressable
              onPress={() => park({ kind: 'create' })}
              accessibilityRole="button"
              accessibilityLabel="New folder here"
              className="mt-1 flex-row items-center gap-3 rounded-xl border border-dashed border-border px-2 py-3 active:bg-muted">
              <FolderPlus size={18} color={colors.mutedForeground} />
              <Text tone="muted">New folder here</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </BottomSheet>

      <PromptModal
        visible={createOpen}
        title="New folder"
        placeholder="Folder name"
        confirmLabel="Create"
        onCancel={() => setCreateOpen(false)}
        onConfirm={(name) => {
          setCreateOpen(false);
          mut.createFolder.mutate(
            { name, parentId: createParentRef.current },
            { onSuccess: (folder) => onSelect(folder.id) }
          );
        }}
      />
    </>
  );
};
