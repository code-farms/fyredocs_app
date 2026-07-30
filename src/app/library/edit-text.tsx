import { useState } from 'react';
import { KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { useDocumentText, useLibraryMutations, useLocalDocument } from '@/hooks/useLibrary';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';

/**
 * Full-screen editor for a document's extracted text (Phase 5). Saving marks
 * the text 'edited' — the OCR flow refuses to overwrite edited text, and the
 * FTS index re-syncs on save. Page breaks are stored as \f; they're edited
 * as-is (shown as blank lines by the panel, preserved here verbatim).
 */
export default function EditTextScreen() {
  const router = useRouter();
  const { docId } = useLocalSearchParams<{ docId: string }>();
  const colors = useColors();

  const doc = useLocalDocument(docId ?? '');
  const text = useDocumentText(docId ?? '');
  const mut = useLibraryMutations();

  // Draft seeds once from the loaded text; keyed remount not needed because
  // this screen only mounts with the data already cached by the panel.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? text.data?.content ?? '';
  const dirty = draft !== null && draft !== (text.data?.content ?? '');

  const save = () => {
    if (!docId || !dirty) return;
    mut.setText.mutate(
      { docId, content: value, source: 'edited', language: text.data?.language },
      {
        onSuccess: () => {
          toast.success('Text saved');
          router.back();
        },
        onError: () => toast.error("Couldn't save the text — try again."),
      }
    );
  };

  if (doc.isLoading || text.isLoading) {
    return (
      <View className="flex-1 bg-background px-4 pt-4">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="mt-4 h-64 w-full rounded-2xl" />
      </View>
    );
  }

  if (!doc.data || !text.data) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: 'Edit text' }} />
        <ErrorState
          title="Nothing to edit"
          message="This document has no extracted text yet — run Extract text first."
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: 'Edit text' }} />
      <View className="flex-1 px-4 pt-3">
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {doc.data.name}
        </Text>
        <TextInput
          value={value}
          onChangeText={setDraft}
          multiline
          textAlignVertical="top"
          autoCorrect={false}
          className="mt-2 flex-1 rounded-2xl border border-border bg-card p-3 text-sm text-foreground"
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel="Extracted text editor"
        />
        <View className="py-3">
          <Button
            title={mut.setText.isPending ? 'Saving…' : 'Save changes'}
            variant="gradient"
            disabled={!dirty}
            loading={mut.setText.isPending}
            onPress={save}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
