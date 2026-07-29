import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { Check, Plus } from 'lucide-react-native';

import { useDocumentTagIds, useLibraryMutations, useLocalTags } from '@/hooks/useLibrary';
import { nextTagColor } from '@/lib/library/tagColors';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/**
 * Tag editor for one document: create tags and toggle attachments in place
 * (no Apply step — attach/detach are instant, restorable operations). Tag
 * colors auto-cycle through a persisted content palette (see
 * lib/library/tagColors.ts); an explicit picker is a later nicety.
 */

interface TagsEditorSheetProps {
  visible: boolean;
  onClose: () => void;
  documentId: string;
}

export const TagsEditorSheet = ({ visible, onClose, documentId }: TagsEditorSheetProps) => {
  const colors = useColors();
  const tags = useLocalTags();
  const attached = useDocumentTagIds(documentId);
  const mut = useLibraryMutations();
  const [newTag, setNewTag] = useState('');

  const attachedSet = new Set(attached.data ?? []);
  const allTags = tags.data ?? [];

  const addTag = () => {
    const name = newTag.trim();
    if (!name) return;
    setNewTag('');
    const color = nextTagColor(allTags.length);
    mut.createTag.mutate(
      { name, color },
      {
        onSuccess: (tag) => mut.attachTag.mutate({ documentId, tagId: tag.id }),
      }
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Tags">
      <View className="mb-3 flex-row items-center gap-2">
        <View className="flex-1 flex-row items-center rounded-xl border border-border bg-background px-3">
          <TextInput
            value={newTag}
            onChangeText={setNewTag}
            onSubmitEditing={addTag}
            returnKeyType="done"
            placeholder="New tag"
            placeholderTextColor={colors.mutedForeground}
            className="h-10 flex-1 text-base text-foreground"
            autoCapitalize="none"
          />
        </View>
        <IconButton icon={Plus} label="Add tag" variant="outline" color={colors.primary} onPress={addTag} />
      </View>

      <ScrollView className="max-h-80">
        {allTags.length === 0 ? (
          <Text tone="muted" className="py-4 text-center">
            No tags yet — create one above.
          </Text>
        ) : (
          allTags.map((tag) => {
            const isAttached = attachedSet.has(tag.id);
            return (
              <Pressable
                key={tag.id}
                onPress={() =>
                  isAttached
                    ? mut.detachTag.mutate({ documentId, tagId: tag.id })
                    : mut.attachTag.mutate({ documentId, tagId: tag.id })
                }
                accessibilityRole="checkbox"
                accessibilityLabel={`Tag ${tag.name}`}
                accessibilityState={{ checked: isAttached }}
                className="flex-row items-center gap-3 rounded-xl px-2 py-3 active:bg-muted">
                <View
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: tag.color ?? colors.mutedForeground }}
                />
                <Text className="flex-1" numberOfLines={1}>
                  {tag.name}
                </Text>
                {isAttached ? <Check size={18} color={colors.primary} /> : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </BottomSheet>
  );
};
