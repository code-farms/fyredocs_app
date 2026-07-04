import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText, FolderLock, FolderPlus, MoreVertical, Search, Share2 } from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { EmptyState } from '@/components/ui/EmptyState';
import { Segmented } from '@/components/ui/Segmented';
import { PromptModal } from '@/components/ui/PromptModal';
import { Button } from '@/components/ui/Button';
import { ApiDocument, useDocumentMutations, useDocuments, useFolders } from '@/hooks/useDocuments';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useAuth } from '@/auth/authContext';
import { useColors } from '@/theme/colors';
import { formatBytes, formatRelative } from '@/lib/format';

export default function FilesScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const [view, setView] = useState<'library' | 'trash'>('library');
  const [q, setQ] = useState('');
  const [folderId, setFolderId] = useState<string | undefined>(undefined);
  const [showFolderPrompt, setShowFolderPrompt] = useState(false);

  const orgId = activeOrgId ?? undefined;
  const docs = useDocuments({ q: q || undefined, trashed: view === 'trash', folderId, orgId }, isAuthenticated);
  const folders = useFolders(orgId, isAuthenticated);
  const mut = useDocumentMutations(orgId);

  // Guest state — the library needs an account (backend gates it).
  if (!isAuthenticated) {
    return (
      <Screen edges={['top']} className="justify-center">
        <EmptyState
          icon={FolderLock}
          title="Sign in to save your files"
          subtitle="Guests can use every tool for free — sign in to keep a searchable library of your processed documents, folders, and exports."
          action={<Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />}
        />
      </Screen>
    );
  }

  const openActions = (doc: ApiDocument) => {
    if (view === 'trash') {
      Alert.alert(doc.name, undefined, [
        { text: 'Restore', onPress: () => mut.restore.mutate(doc.id) },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Delete permanently?', 'This cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => mut.purge.mutate(doc.id) },
            ]),
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert(doc.name, undefined, [
      { text: 'Move to trash', style: 'destructive', onPress: () => mut.trash.mutate(doc.id) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const renderItem = ({ item }: { item: ApiDocument }) => (
    <Pressable onPress={() => openActions(item)} className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <FileText size={18} color={colors.primary} />
      </View>
      <View className="ml-3 flex-1">
        <Text numberOfLines={1} className="font-medium text-foreground">
          {item.name}
        </Text>
        <Text className="text-xs text-muted-foreground">
          {formatBytes(item.fileSize)} · {formatRelative(item.uploadedAt ?? item.createdAt)}
          {item.status !== 'ready' ? ` · ${item.status}` : ''}
        </Text>
      </View>
      <MoreVertical size={18} color={colors.mutedForeground} />
    </Pressable>
  );

  return (
    <Screen edges={['top']}>
      <View className="px-4 pt-3">
        <Text className="mb-3 text-2xl font-extrabold text-foreground">My files</Text>
        <View className="mb-3 flex-row items-center gap-2">
          <View className="flex-1 flex-row items-center rounded-xl border border-border bg-card px-3">
            <Search size={18} color={colors.mutedForeground} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search documents"
              placeholderTextColor={colors.mutedForeground}
              className="ml-2 h-10 flex-1 text-base text-foreground"
              autoCapitalize="none"
            />
          </View>
          <Pressable onPress={() => router.push('/exports')} hitSlop={8} className="h-10 w-10 items-center justify-center rounded-xl border border-border bg-card">
            <Share2 size={18} color={colors.primary} />
          </Pressable>
        </View>

        <Segmented
          value={view}
          onChange={setView}
          options={[
            { label: 'Library', value: 'library' },
            { label: 'Trash', value: 'trash' },
          ]}
        />

        {view === 'library' && (
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            <Pressable
              onPress={() => setFolderId(undefined)}
              className={`rounded-full border px-3 py-1.5 ${!folderId ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
              <Text className={`text-xs font-medium ${!folderId ? 'text-primary-foreground' : 'text-foreground'}`}>All</Text>
            </Pressable>
            {(folders.data ?? []).map((f) => (
              <Pressable
                key={f.id}
                onPress={() => setFolderId(f.id)}
                className={`rounded-full border px-3 py-1.5 ${folderId === f.id ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
                <Text className={`text-xs font-medium ${folderId === f.id ? 'text-primary-foreground' : 'text-foreground'}`}>{f.name}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setShowFolderPrompt(true)} className="flex-row items-center rounded-full border border-dashed border-border px-3 py-1.5">
              <FolderPlus size={13} color={colors.mutedForeground} />
              <Text className="ml-1 text-xs text-muted-foreground">New</Text>
            </Pressable>
          </View>
        )}
      </View>

      <FlatList
        data={docs.data?.documents ?? []}
        keyExtractor={(d) => d.id}
        renderItem={renderItem}
        contentContainerClassName="px-4 pt-3 pb-24"
        refreshControl={<RefreshControl refreshing={docs.isFetching} onRefresh={() => docs.refetch()} />}
        ListEmptyComponent={
          docs.isLoading ? null : (
            <EmptyState
              title={view === 'trash' ? 'Trash is empty' : 'No documents yet'}
              subtitle={view === 'trash' ? undefined : 'Run a tool and your results land here.'}
            />
          )
        }
      />

      <PromptModal
        visible={showFolderPrompt}
        title="New folder"
        placeholder="Folder name"
        onCancel={() => setShowFolderPrompt(false)}
        onConfirm={(name) => {
          setShowFolderPrompt(false);
          mut.addFolder.mutate(name);
        }}
      />
    </Screen>
  );
}
