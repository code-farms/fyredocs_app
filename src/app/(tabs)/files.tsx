import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ChevronRight,
  FileText,
  FolderLock,
  FolderPlus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
} from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { PageHeader } from '@/components/ui/PageHeader';
import { PromptModal } from '@/components/ui/PromptModal';
import { Segmented } from '@/components/ui/Segmented';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { ApiDocument, useDocumentMutations, useDocuments, useFolders } from '@/hooks/useDocuments';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useAuth } from '@/auth/authContext';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { formatBytes, formatRelative } from '@/lib/format';

export default function FilesScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();
  const [view, setView] = useState<'library' | 'trash'>('library');
  const [q, setQ] = useState('');
  const [folderId, setFolderId] = useState<string | undefined>(undefined);
  const [showFolderPrompt, setShowFolderPrompt] = useState(false);
  const [trashActionsFor, setTrashActionsFor] = useState<ApiDocument | null>(null);

  // Home's search hands off here via ?q=. Deferred a tick: a sync setState
  // inside the effect body would cascade a render.
  useEffect(() => {
    if (typeof qParam !== 'string' || qParam.length === 0) return;
    const t = setTimeout(() => setQ(qParam), 0);
    return () => clearTimeout(t);
  }, [qParam]);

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

  const purgeWithConfirm = async (doc: ApiDocument) => {
    const ok = await confirm({
      title: 'Delete permanently?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) {
      mut.purge.mutate(doc.id, {
        onSuccess: () => toast.success('Deleted permanently'),
        onError: () => toast.error("Couldn't delete the document"),
      });
    }
  };

  const renderItem = ({ item }: { item: ApiDocument }) => (
    <Pressable
      onPress={() =>
        view === 'trash'
          ? setTrashActionsFor(item)
          : router.push({ pathname: '/document/[id]', params: { id: item.id } })
      }
      className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <FileText size={18} color={colors.primary} />
      </View>
      <View className="ml-3 flex-1">
        <Text numberOfLines={1} className="font-medium">
          {item.name}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-1.5">
          <Text variant="caption" tone="muted">
            {formatBytes(item.fileSize)} · {formatRelative(item.uploadedAt ?? item.createdAt)}
          </Text>
          {item.status !== 'ready' ? <StatusBadge status={item.status} /> : null}
        </View>
      </View>
      <ChevronRight size={18} color={colors.mutedForeground} />
    </Pressable>
  );

  return (
    <Screen edges={['top']}>
      <View className="px-4 pt-3">
        <PageHeader
          title="My files"
          right={
            <IconButton
              icon={Share2}
              label="Exports"
              variant="outline"
              color={colors.primary}
              onPress={() => router.push('/exports')}
            />
          }
          className="mb-3"
        />
        <View className="mb-3 flex-row items-center rounded-xl border border-border bg-card px-3">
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
              <Text variant="caption" className={`font-medium ${!folderId ? 'text-primary-foreground' : 'text-foreground'}`}>
                All
              </Text>
            </Pressable>
            {(folders.data ?? []).map((f) => (
              <Pressable
                key={f.id}
                onPress={() => setFolderId(f.id)}
                className={`rounded-full border px-3 py-1.5 ${folderId === f.id ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
                <Text variant="caption" className={`font-medium ${folderId === f.id ? 'text-primary-foreground' : 'text-foreground'}`}>
                  {f.name}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setShowFolderPrompt(true)}
              accessibilityRole="button"
              accessibilityLabel="New folder"
              className="flex-row items-center rounded-full border border-dashed border-border px-3 py-1.5">
              <FolderPlus size={13} color={colors.mutedForeground} />
              <Text variant="caption" tone="muted" className="ml-1">
                New
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {docs.isError ? (
        <ErrorState
          title="Couldn't load your files"
          message="Check your connection and try again."
          onRetry={() => void docs.refetch()}
        />
      ) : (
        <FlatList
          data={docs.data?.documents ?? []}
          keyExtractor={(d) => d.id}
          renderItem={renderItem}
          contentContainerClassName="px-4 pt-3 pb-24"
          refreshControl={<RefreshControl refreshing={docs.isFetching} onRefresh={() => docs.refetch()} />}
          ListEmptyComponent={
            docs.isLoading ? (
              <ListSkeleton />
            ) : (
              <EmptyState
                title={view === 'trash' ? 'Trash is empty' : 'No documents yet'}
                subtitle={view === 'trash' ? undefined : 'Run a tool and your results land here.'}
              />
            )
          }
        />
      )}

      <PromptModal
        visible={showFolderPrompt}
        title="New folder"
        placeholder="Folder name"
        onCancel={() => setShowFolderPrompt(false)}
        onConfirm={(name) => {
          setShowFolderPrompt(false);
          mut.addFolder.mutate(name, {
            onError: () => toast.error("Couldn't create the folder"),
          });
        }}
      />

      <ActionSheet
        visible={trashActionsFor !== null}
        onClose={() => setTrashActionsFor(null)}
        title={trashActionsFor?.name}
        actions={
          trashActionsFor
            ? [
                {
                  label: 'Restore',
                  icon: RotateCcw,
                  onPress: () =>
                    mut.restore.mutate(trashActionsFor.id, {
                      onSuccess: () => toast.success('Restored'),
                      onError: () => toast.error("Couldn't restore the document"),
                    }),
                },
                {
                  label: 'Delete permanently',
                  icon: Trash2,
                  destructive: true,
                  onPress: () => void purgeWithConfirm(trashActionsFor),
                },
              ]
            : []
        }
      />
    </Screen>
  );
}
