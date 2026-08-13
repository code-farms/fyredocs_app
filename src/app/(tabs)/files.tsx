import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Copy,
  EyeOff,
  FolderInput,
  FolderLock,
  FolderPen,
  FolderPlus,
  Pencil,
  Pin,
  RotateCcw,
  ScanLine,
  Search,
  Share2,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
} from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { ActionSheet, type SheetAction } from '@/components/ui/ActionSheet';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { DocumentDetail } from '@/components/library/DocumentDetail';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { PageHeader } from '@/components/ui/PageHeader';
import { PromptModal } from '@/components/ui/PromptModal';
import { Segmented } from '@/components/ui/Segmented';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { DocumentRow } from '@/components/library/DocumentRow';
import { FolderRow } from '@/components/library/FolderRow';
import { FolderPickerSheet } from '@/components/library/FolderPickerSheet';
import { SortFilterSheet } from '@/components/library/SortFilterSheet';
import { hasAppCredential, requireUnlock } from '@/components/settings/UnlockHost';
import { importPickedFiles } from '@/lib/library/importers';
import { openDocument } from '@/lib/openDocument';
import { TagsEditorSheet } from '@/components/library/TagsEditorSheet';
import {
  DEFAULT_FILTERS,
  countActiveFilters,
  filtersToQuery,
  type LibraryFilters,
} from '@/components/library/filterModel';
import { ApiDocument, useDocumentMutations, useDocuments, useFolders } from '@/hooks/useDocuments';
import {
  useLibraryMutations,
  useLocalFolders,
  useLocalLibrary,
  useLocalTags,
  useTextSearch,
} from '@/hooks/useLibrary';
import { folderPath } from '@/lib/library/queryBuilder';
import type { LocalDocument, LocalFolder } from '@/lib/library/types';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useAuth } from '@/auth/authContext';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { formatBytes, formatRelative } from '@/lib/format';

/**
 * Files — three views:
 * - "On device": the local-first library (source of truth for organization —
 *   folders, tags, favorites, pin, archive, sort, filters). Fully functional
 *   for guests and offline.
 * - "Cloud": the server library (account-gated by the backend; guests see
 *   the sign-in invitation here and ONLY here).
 * - "Trash": local trash, plus a cloud sub-view for signed-in users.
 */

type FilesView = 'device' | 'cloud' | 'trash';

export default function FilesScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();

  const [view, setView] = useState<FilesView>('device');
  const [q, setQ] = useState('');
  // Two-pane library (Phase 18): expanded windows select in place.
  const twoPane = useBreakpoint() === 'expanded';
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // ── Device state ──────────────────────────────────────────────────────────
  const [folderId, setFolderId] = useState<string | 'root'>('root');
  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_FILTERS);
  // Session-only on purpose: hidden folders re-hide on every app launch.
  const [showHidden, setShowHidden] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [docActionsFor, setDocActionsFor] = useState<LocalDocument | null>(null);
  const [folderActionsFor, setFolderActionsFor] = useState<LocalFolder | null>(null);
  const [renameDoc, setRenameDoc] = useState<LocalDocument | null>(null);
  const [moveDoc, setMoveDoc] = useState<LocalDocument | null>(null);
  const [tagsDocId, setTagsDocId] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [renameFolder, setRenameFolder] = useState<LocalFolder | null>(null);

  // ── Cloud state ───────────────────────────────────────────────────────────
  const [cloudFolderId, setCloudFolderId] = useState<string | undefined>(undefined);
  const [cloudFolderPrompt, setCloudFolderPrompt] = useState(false);
  const [cloudTrashActionsFor, setCloudTrashActionsFor] = useState<ApiDocument | null>(null);

  // ── Trash state ───────────────────────────────────────────────────────────
  const [trashScope, setTrashScope] = useState<'device' | 'cloud'>('device');
  const [trashActionsFor, setTrashActionsFor] = useState<LocalDocument | null>(null);

  // Home's search hands off here via ?q= — device view is the search target.
  useEffect(() => {
    if (typeof qParam !== 'string' || qParam.length === 0) return;
    const t = setTimeout(() => {
      setQ(qParam);
      setView('device');
    }, 0);
    return () => clearTimeout(t);
  }, [qParam]);

  const searching = q.trim().length > 0;

  const deviceQuery = useMemo(
    () =>
      filtersToQuery(filters, {
        q: searching ? q.trim() : undefined,
        // Search is library-wide: folder scope drops while a query is active.
        folderId: searching ? undefined : folderId,
        trashed: false,
        ...(showHidden ? { includeHidden: true } : {}),
      }),
    [filters, q, searching, folderId, showHidden]
  );
  const deviceDocs = useLocalLibrary(deviceQuery, view === 'device');
  // Phase 5: FTS over extracted text — surfaces as a "Found in text" section
  // under the name matches while searching.
  const textMatches = useTextSearch(q.trim(), view === 'device' && searching);
  const localFolders = useLocalFolders();
  const localTags = useLocalTags();
  const libMut = useLibraryMutations();
  const queryClient = useQueryClient();

  const localTrash = useLocalLibrary({ trashed: true }, view === 'trash' && trashScope === 'device');

  const orgId = activeOrgId ?? undefined;
  const cloudEnabled = isAuthenticated && ((view === 'cloud') || (view === 'trash' && trashScope === 'cloud'));
  const cloudDocs = useDocuments(
    {
      q: q || undefined,
      trashed: view === 'trash',
      folderId: view === 'cloud' ? cloudFolderId : undefined,
      orgId,
    },
    cloudEnabled
  );
  const cloudFolders = useFolders(orgId, isAuthenticated && view === 'cloud');
  const cloudMut = useDocumentMutations(orgId);

  // ── Device helpers ────────────────────────────────────────────────────────

  const allFolders = useMemo(() => localFolders.data ?? [], [localFolders.data]);
  const currentFolder = folderId === 'root' ? undefined : allFolders.find((f) => f.id === folderId);
  const breadcrumb = folderPath(allFolders, folderId === 'root' ? null : folderId);

  const childFolders = useMemo(() => {
    // Hidden folders exist only while "show hidden" is on (Phase 8) —
    // including in search, which lists folders library-wide.
    const visible = allFolders.filter((f) => showHidden || !f.hidden);
    if (searching) {
      const needle = q.trim().toLowerCase();
      return visible.filter((f) => f.name.toLowerCase().includes(needle));
    }
    return visible
      .filter((f) => f.parentId === (folderId === 'root' ? null : folderId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allFolders, folderId, q, searching, showHidden]);

  const activeFilterCount = countActiveFilters(filters);

  const docSheetActions = (doc: LocalDocument): SheetAction[] => [
    {
      label: doc.favorite ? 'Remove from favorites' : 'Add to favorites',
      icon: Star,
      onPress: () => libMut.update.mutate({ id: doc.id, patch: { favorite: !doc.favorite } }),
    },
    {
      label: doc.pinned ? 'Unpin' : 'Pin to top',
      icon: Pin,
      onPress: () => libMut.update.mutate({ id: doc.id, patch: { pinned: !doc.pinned } }),
    },
    { label: 'Rename', icon: Pencil, onPress: () => setRenameDoc(doc) },
    {
      label: 'Duplicate',
      icon: Copy,
      onPress: () =>
        libMut.duplicate.mutate(doc.id, {
          onSuccess: () => toast.success('Duplicated'),
          onError: () => toast.error("Couldn't duplicate the document"),
        }),
    },
    { label: 'Move to folder', icon: FolderInput, onPress: () => setMoveDoc(doc) },
    { label: 'Tags', icon: Tag, onPress: () => setTagsDocId(doc.id) },
    {
      label: doc.archived ? 'Unarchive' : 'Archive',
      icon: Archive,
      onPress: () => {
        libMut.update.mutate({ id: doc.id, patch: { archived: !doc.archived } });
        toast.success(doc.archived ? 'Unarchived' : 'Archived');
      },
    },
    {
      label: 'Move to trash',
      icon: Trash2,
      destructive: true,
      // No confirm: soft delete is restorable from Trash. Confirm stays purge-only.
      onPress: () =>
        libMut.trash.mutate(doc.id, { onSuccess: () => toast.success('Moved to trash') }),
    },
  ];

  // Import via the system picker (Phase 9): browses every installed file
  // provider — iCloud Drive, Google Drive, Dropbox, OneDrive, Box.
  const onImport = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || result.assets.length === 0) return;
      const created = await importPickedFiles(
        result.assets.map((a) => ({
          uri: a.uri,
          name: a.name ?? 'file',
          size: a.size ?? 0,
          mimeType: a.mimeType,
        }))
      );
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      if (created.length === 0) {
        toast.error("Couldn't import those files.");
      } else {
        toast.success(`Imported ${created.length} file${created.length === 1 ? '' : 's'}`);
        setView('device');
      }
    } catch {
      toast.error("Couldn't open the file picker.");
    }
  };

  // Opening (or managing) a locked folder demands the app credential first.
  const openFolder = (folder: LocalFolder) => {
    if (!folder.locked) {
      setQ('');
      setFolderId(folder.id);
      return;
    }
    void requireUnlock(`Unlock "${folder.name}" to open it.`).then((ok) => {
      if (ok) {
        setQ('');
        setFolderId(folder.id);
      }
    });
  };

  const guardedFolderAction = (folder: LocalFolder, reason: string, action: () => void) => {
    if (!folder.locked && !folder.hidden) {
      action();
      return;
    }
    void requireUnlock(reason).then((ok) => {
      if (ok) action();
    });
  };

  const toggleFolderFlag = async (folder: LocalFolder, flag: 'locked' | 'hidden') => {
    const enabling = flag === 'locked' ? !folder.locked : !folder.hidden;
    if (enabling && !(await hasAppCredential())) {
      toast.error('Set up biometric lock or a PIN in Settings first.');
      return;
    }
    const ok = await requireUnlock(
      flag === 'locked'
        ? enabling
          ? `Lock "${folder.name}"?`
          : `Unlock "${folder.name}" permanently?`
        : enabling
          ? `Hide "${folder.name}" and everything inside it?`
          : `Unhide "${folder.name}"?`
    );
    if (!ok) return;
    libMut.setFolderFlags.mutate(
      { id: folder.id, flags: { [flag]: enabling } },
      {
        onSuccess: () =>
          toast.success(
            flag === 'locked'
              ? enabling
                ? 'Folder locked'
                : 'Folder unlocked'
              : enabling
                ? 'Folder hidden'
                : 'Folder visible again'
          ),
      }
    );
  };

  const folderSheetActions = (folder: LocalFolder): SheetAction[] => [
    {
      label: 'New subfolder',
      icon: FolderPlus,
      onPress: () => {
        setFolderId(folder.id);
        setNewFolderOpen(true);
      },
    },
    {
      label: 'Rename',
      icon: FolderPen,
      onPress: () =>
        guardedFolderAction(folder, `Unlock "${folder.name}" to rename it.`, () =>
          setRenameFolder(folder)
        ),
    },
    {
      label: folder.locked ? 'Remove folder lock' : 'Lock folder',
      icon: FolderLock,
      onPress: () => void toggleFolderFlag(folder, 'locked'),
    },
    {
      label: folder.hidden ? 'Unhide folder' : 'Hide folder',
      icon: EyeOff,
      onPress: () => void toggleFolderFlag(folder, 'hidden'),
    },
    {
      label: 'Delete folder',
      icon: Trash2,
      destructive: true,
      onPress: () =>
        // Deleting moves documents to the parent — for a hidden folder that
        // UNHIDES them, so the delete itself is credential-gated.
        guardedFolderAction(folder, `Unlock "${folder.name}" to delete it.`, () => {
          void confirm({
            title: `Delete "${folder.name}"?`,
            message: folder.hidden
              ? 'Folders inside will also be deleted. Documents move out — and become visible again.'
              : 'Folders inside will also be deleted. Documents move out — nothing is deleted.',
            confirmLabel: 'Delete folder',
            destructive: true,
          }).then((ok) => {
            if (ok) {
              libMut.deleteFolder.mutate(folder.id, {
                onSuccess: () => toast.success('Folder deleted'),
              });
              if (folderId === folder.id) setFolderId(folder.parentId ?? 'root');
            }
          });
        }),
    },
  ];

  const purgeLocal = async (doc: LocalDocument) => {
    const ok = await confirm({
      title: 'Delete permanently?',
      message: 'The file is removed from this device. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) {
      libMut.purge.mutate(doc.id, {
        onSuccess: () => toast.success('Deleted permanently'),
        onError: () => toast.error("Couldn't delete the document"),
      });
    }
  };

  const purgeCloud = async (doc: ApiDocument) => {
    const ok = await confirm({
      title: 'Delete permanently?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) {
      cloudMut.purge.mutate(doc.id, {
        onSuccess: () => toast.success('Deleted permanently'),
        onError: () => toast.error("Couldn't delete the document"),
      });
    }
  };

  // ── Render pieces ─────────────────────────────────────────────────────────

  const renderDeviceList = () => {
    if (deviceDocs.isError) {
      return (
        <ErrorState
          title="Couldn't load your library"
          message="Something went wrong reading this device's storage."
          onRetry={() => void deviceDocs.refetch()}
        />
      );
    }
    const docs = deviceDocs.data ?? [];
    const pinnedDocs = deviceQuery.pinnedFirst ? docs.filter((d) => d.pinned) : [];
    const restDocs = deviceQuery.pinnedFirst ? docs.filter((d) => !d.pinned) : docs;

    type Row =
      | { kind: 'header'; key: string; title: string }
      | { kind: 'folder'; key: string; folder: LocalFolder }
      | { kind: 'doc'; key: string; doc: LocalDocument }
      | { kind: 'textMatch'; key: string; doc: LocalDocument; snippet: string };
    const rows: Row[] = [];
    if (pinnedDocs.length > 0) {
      rows.push({ kind: 'header', key: 'h-pinned', title: 'Pinned' });
      pinnedDocs.forEach((doc) => rows.push({ kind: 'doc', key: doc.id, doc }));
    }
    if (childFolders.length > 0) {
      if (pinnedDocs.length > 0) rows.push({ kind: 'header', key: 'h-folders', title: 'Folders' });
      childFolders.forEach((folder) => rows.push({ kind: 'folder', key: `f-${folder.id}`, folder }));
    }
    restDocs.forEach((doc) => rows.push({ kind: 'doc', key: doc.id, doc }));
    if (searching) {
      // Documents whose CONTENT matches, minus anything already listed by name.
      const listedIds = new Set(docs.map((d) => d.id));
      const contentHits = (textMatches.data ?? []).filter((m) => !listedIds.has(m.doc.id));
      if (contentHits.length > 0) {
        rows.push({ kind: 'header', key: 'h-text', title: 'Found in text' });
        contentHits.forEach((m) =>
          rows.push({ kind: 'textMatch', key: `t-${m.doc.id}`, doc: m.doc, snippet: m.snippet })
        );
      }
    }

    const emptyState = deviceDocs.isLoading ? (
      <ListSkeleton />
    ) : searching || activeFilterCount > 0 ? (
      <EmptyState
        title="No matches"
        subtitle="Try a different search or clear filters."
        action={
          activeFilterCount > 0 ? (
            <Button
              title="Clear filters"
              variant="outline"
              onPress={() => {
                setFilters(DEFAULT_FILTERS);
                setQ('');
              }}
            />
          ) : undefined
        }
      />
    ) : folderId !== 'root' ? (
      <EmptyState title="This folder is empty" subtitle="Move documents here from their ⋯ menu." />
    ) : (
      <EmptyState
        icon={ScanLine}
        title="Nothing on this device yet"
        subtitle="Scan a document and it saves here — no account needed."
        action={<Button title="Scan a document" variant="gradient" onPress={() => router.push('/scanner')} />}
      />
    );

    return (
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={({ item }) => {
          if (item.kind === 'header') {
            return (
              <Text variant="overline" tone="muted" className="mb-1.5 mt-1">
                {item.title}
              </Text>
            );
          }
          if (item.kind === 'folder') {
            return (
              <FolderRow
                name={item.folder.name}
                locked={item.folder.locked}
                hidden={item.folder.hidden}
                onPress={() => openFolder(item.folder)}
                onOverflow={() => setFolderActionsFor(item.folder)}
              />
            );
          }
          const doc = item.doc;
          return (
            <DocumentRow
              name={doc.name}
              meta={
                item.kind === 'textMatch'
                  ? item.snippet
                  : `${formatBytes(doc.fileSize)} · ${formatRelative(new Date(doc.createdAt))}`
              }
              pinned={doc.pinned}
              favorite={doc.favorite}
              archived={doc.archived}
              onPress={() =>
                // Text-search hits are a READING intent — open the viewer
                // (Phase 11); plain rows keep the management detail — shown
                // in the side pane on expanded windows (Phase 18).
                item.kind === 'textMatch'
                  ? openDocument(router, doc)
                  : twoPane
                    ? setSelectedId(doc.id)
                    : router.push({ pathname: '/library/[id]', params: { id: doc.id } })
              }
              onToggleFavorite={() =>
                libMut.update.mutate({ id: doc.id, patch: { favorite: !doc.favorite } })
              }
              onOverflow={() => setDocActionsFor(doc)}
              testID="library-item"
            />
          );
        }}
        contentContainerClassName="px-4 pt-3 pb-24"
        refreshControl={
          <RefreshControl refreshing={deviceDocs.isFetching} onRefresh={() => deviceDocs.refetch()} />
        }
        ListHeaderComponent={
          !searching ? (
            <View className="mb-2 flex-row items-center gap-1">
              {folderId !== 'root' ? (
                <IconButton
                  icon={ChevronLeft}
                  label="Back to parent folder"
                  size="sm"
                  onPress={() => setFolderId(currentFolder?.parentId ?? 'root')}
                />
              ) : null}
              <Text tone="muted" variant="body-sm" className="flex-1" numberOfLines={1}>
                {breadcrumb.length > 0 ? breadcrumb.join(' / ') : 'On device'}
              </Text>
              <IconButton
                icon={FolderPlus}
                label="New folder"
                size="sm"
                color={colors.primary}
                onPress={() => setNewFolderOpen(true)}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={emptyState}
      />
    );
  };

  const renderCloudList = () => {
    if (!isAuthenticated) {
      return (
        <EmptyState
          icon={FolderLock}
          title="Sign in to use your cloud library"
          subtitle="Your device library works without an account — sign in to keep a copy in the cloud and share it across devices."
          action={<Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />}
        />
      );
    }
    if (cloudDocs.isError) {
      return (
        <ErrorState
          title="Couldn't load your files"
          message="Check your connection and try again."
          onRetry={() => void cloudDocs.refetch()}
        />
      );
    }
    return (
      <FlatList
        data={cloudDocs.data?.documents ?? []}
        keyExtractor={(d) => d.id}
        renderItem={({ item }) => (
          <DocumentRow
            name={item.name}
            meta={`${formatBytes(item.fileSize)} · ${formatRelative(item.uploadedAt ?? item.createdAt)}`}
            statusBadge={item.status !== 'ready' ? <StatusBadge status={item.status} /> : undefined}
            onPress={() => router.push({ pathname: '/document/[id]', params: { id: item.id } })}
            right={<ChevronRight size={18} color={colors.mutedForeground} />}
          />
        )}
        contentContainerClassName="px-4 pt-3 pb-24"
        refreshControl={
          <RefreshControl refreshing={cloudDocs.isFetching} onRefresh={() => cloudDocs.refetch()} />
        }
        ListHeaderComponent={
          <View className="mb-2 flex-row flex-wrap items-center gap-2">
            <Pressable
              onPress={() => setCloudFolderId(undefined)}
              accessibilityRole="radio"
              accessibilityLabel="All folders"
              accessibilityState={{ checked: !cloudFolderId, selected: !cloudFolderId }}
              className={`rounded-full border px-3 py-1.5 ${!cloudFolderId ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
              <Text variant="caption" className={`font-medium ${!cloudFolderId ? 'text-primary-foreground' : 'text-foreground'}`}>
                All
              </Text>
            </Pressable>
            {(cloudFolders.data ?? []).map((f) => (
              <Pressable
                key={f.id}
                onPress={() => setCloudFolderId(f.id)}
                accessibilityRole="radio"
                accessibilityLabel={f.name}
                accessibilityState={{ checked: cloudFolderId === f.id, selected: cloudFolderId === f.id }}
                className={`rounded-full border px-3 py-1.5 ${cloudFolderId === f.id ? 'border-primary bg-primary' : 'border-border bg-card'}`}>
                <Text variant="caption" className={`font-medium ${cloudFolderId === f.id ? 'text-primary-foreground' : 'text-foreground'}`}>
                  {f.name}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setCloudFolderPrompt(true)}
              accessibilityRole="button"
              accessibilityLabel="New cloud folder"
              className="flex-row items-center rounded-full border border-dashed border-border px-3 py-1.5">
              <FolderPlus size={13} color={colors.mutedForeground} />
              <Text variant="caption" tone="muted" className="ml-1">
                New
              </Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          cloudDocs.isLoading ? (
            <ListSkeleton />
          ) : (
            <EmptyState title="No documents yet" subtitle="Run a tool and your results land here." />
          )
        }
      />
    );
  };

  const renderTrashList = () => {
    if (trashScope === 'cloud') {
      if (cloudDocs.isError) {
        return <ErrorState title="Couldn't load cloud trash" onRetry={() => void cloudDocs.refetch()} />;
      }
      return (
        <FlatList
          data={cloudDocs.data?.documents ?? []}
          keyExtractor={(d) => d.id}
          renderItem={({ item }) => (
            <DocumentRow
              name={item.name}
              meta={formatBytes(item.fileSize)}
              onPress={() => setCloudTrashActionsFor(item)}
              right={<ChevronRight size={18} color={colors.mutedForeground} />}
            />
          )}
          contentContainerClassName="px-4 pt-3 pb-24"
          refreshControl={
            <RefreshControl refreshing={cloudDocs.isFetching} onRefresh={() => cloudDocs.refetch()} />
          }
          ListEmptyComponent={cloudDocs.isLoading ? <ListSkeleton /> : <EmptyState title="Cloud trash is empty" />}
        />
      );
    }
    return (
      <FlatList
        data={localTrash.data ?? []}
        keyExtractor={(d) => d.id}
        renderItem={({ item }) => (
          <DocumentRow
            name={item.name}
            meta={formatBytes(item.fileSize)}
            onPress={() => setTrashActionsFor(item)}
            right={
              <Text variant="caption" tone="muted">
                Deleted {item.trashedAt ? formatRelative(new Date(item.trashedAt)) : ''}
              </Text>
            }
          />
        )}
        contentContainerClassName="px-4 pt-3 pb-24"
        refreshControl={
          <RefreshControl refreshing={localTrash.isFetching} onRefresh={() => localTrash.refetch()} />
        }
        ListHeaderComponent={
          <Text variant="caption" tone="muted" className="mb-2">
            Items in trash are deleted from this device after 30 days.
          </Text>
        }
        ListEmptyComponent={localTrash.isLoading ? <ListSkeleton /> : <EmptyState title="Trash is empty" />}
      />
    );
  };

  return (
    <Screen edges={['top']}>
      <View className="px-4 pt-3">
        <PageHeader
          title="My files"
          right={
            <View className="flex-row gap-2">
              <IconButton
                icon={FolderInput}
                label="Import files"
                variant="outline"
                color={colors.primary}
                onPress={() => void onImport()}
              />
              <IconButton
                icon={Share2}
                label="Exports"
                variant="outline"
                color={colors.primary}
                onPress={() => router.push('/exports')}
              />
            </View>
          }
          className="mb-3"
        />
        <View className="mb-3 flex-row items-center gap-2">
          <View className="flex-1 flex-row items-center rounded-xl border border-border bg-card px-3">
            <Search size={18} color={colors.mutedForeground} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={view === 'cloud' ? 'Search cloud documents' : 'Search this device'}
              placeholderTextColor={colors.mutedForeground}
              className="ml-2 h-10 flex-1 text-base text-foreground"
              autoCapitalize="none"
            />
          </View>
          {view === 'device' ? (
            <View>
              <IconButton
                icon={SlidersHorizontal}
                label="Sort and filters"
                variant="outline"
                color={activeFilterCount > 0 ? colors.primary : undefined}
                onPress={() => setFilterOpen(true)}
              />
              {activeFilterCount > 0 ? (
                <View className="absolute -right-1 -top-1 h-4 w-4 items-center justify-center rounded-full bg-primary">
                  <Text variant="caption" className="font-bold text-primary-foreground">
                    {activeFilterCount}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <Segmented
          value={view}
          onChange={setView}
          options={[
            { label: 'On device', value: 'device' },
            { label: 'Cloud', value: 'cloud' },
            { label: 'Trash', value: 'trash' },
          ]}
        />

        {view === 'trash' && isAuthenticated ? (
          <View className="mt-3">
            <Segmented
              value={trashScope}
              onChange={setTrashScope}
              options={[
                { label: 'This device', value: 'device' },
                { label: 'Cloud', value: 'cloud' },
              ]}
            />
          </View>
        ) : null}
      </View>

      {view === 'device' ? (
        twoPane ? (
          // Two-pane library (Phase 18): list + detail side by side on
          // expanded windows; row presses select instead of navigating.
          <View className="flex-1 flex-row">
            <View className="border-r" style={{ flex: 2, borderColor: colors.border }}>
              {renderDeviceList()}
            </View>
            <View style={{ flex: 3 }}>
              {selectedId ? (
                <DocumentDetail
                  key={selectedId}
                  id={selectedId}
                  onTrashed={() => setSelectedId(null)}
                />
              ) : (
                <EmptyState title="Select a document" subtitle="Its details appear here." />
              )}
            </View>
          </View>
        ) : (
          renderDeviceList()
        )
      ) : view === 'cloud' ? (
        renderCloudList()
      ) : (
        renderTrashList()
      )}

      {/* ── Sheets & prompts (device) ── */}
      <SortFilterSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        value={filters}
        onApply={setFilters}
        tags={localTags.data ?? []}
        showHidden={showHidden}
        onToggleShowHidden={(next) => {
          if (!next) {
            setShowHidden(false);
            return;
          }
          void requireUnlock('Show hidden folders?').then((ok) => {
            if (ok) setShowHidden(true);
          });
        }}
      />

      <ActionSheet
        visible={docActionsFor !== null}
        onClose={() => setDocActionsFor(null)}
        title={docActionsFor?.name}
        actions={docActionsFor ? docSheetActions(docActionsFor) : []}
      />

      <ActionSheet
        visible={folderActionsFor !== null}
        onClose={() => setFolderActionsFor(null)}
        title={folderActionsFor?.name}
        actions={folderActionsFor ? folderSheetActions(folderActionsFor) : []}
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
                    libMut.restore.mutate(trashActionsFor.id, {
                      onSuccess: () => toast.success('Restored'),
                    }),
                },
                {
                  label: 'Delete permanently',
                  icon: Trash2,
                  destructive: true,
                  onPress: () => void purgeLocal(trashActionsFor),
                },
              ]
            : []
        }
      />

      <ActionSheet
        visible={cloudTrashActionsFor !== null}
        onClose={() => setCloudTrashActionsFor(null)}
        title={cloudTrashActionsFor?.name}
        actions={
          cloudTrashActionsFor
            ? [
                {
                  label: 'Restore',
                  icon: RotateCcw,
                  onPress: () =>
                    cloudMut.restore.mutate(cloudTrashActionsFor.id, {
                      onSuccess: () => toast.success('Restored'),
                      onError: () => toast.error("Couldn't restore the document"),
                    }),
                },
                {
                  label: 'Delete permanently',
                  icon: Trash2,
                  destructive: true,
                  onPress: () => void purgeCloud(cloudTrashActionsFor),
                },
              ]
            : []
        }
      />

      <PromptModal
        visible={newFolderOpen}
        title="New folder"
        placeholder="Folder name"
        onCancel={() => setNewFolderOpen(false)}
        onConfirm={(name) => {
          setNewFolderOpen(false);
          libMut.createFolder.mutate(
            { name, parentId: folderId === 'root' ? null : folderId },
            { onError: () => toast.error("Couldn't create the folder") }
          );
        }}
      />

      <PromptModal
        visible={renameFolder !== null}
        title="Rename folder"
        initialValue={renameFolder?.name}
        confirmLabel="Rename"
        onCancel={() => setRenameFolder(null)}
        onConfirm={(name) => {
          const target = renameFolder;
          setRenameFolder(null);
          if (target && name && name !== target.name) {
            libMut.renameFolder.mutate({ id: target.id, name });
          }
        }}
      />

      <PromptModal
        visible={renameDoc !== null}
        title="Rename document"
        initialValue={renameDoc?.name}
        confirmLabel="Rename"
        onCancel={() => setRenameDoc(null)}
        onConfirm={(name) => {
          const target = renameDoc;
          setRenameDoc(null);
          if (target && name && name !== target.name) {
            libMut.update.mutate({ id: target.id, patch: { name } });
          }
        }}
      />

      <PromptModal
        visible={cloudFolderPrompt}
        title="New folder"
        placeholder="Folder name"
        onCancel={() => setCloudFolderPrompt(false)}
        onConfirm={(name) => {
          setCloudFolderPrompt(false);
          cloudMut.addFolder.mutate(name, {
            onError: () => toast.error("Couldn't create the folder"),
          });
        }}
      />

      {moveDoc ? (
        <FolderPickerSheet
          visible
          onClose={() => setMoveDoc(null)}
          currentFolderId={moveDoc.folderId}
          onSelect={(target) => {
            const doc = moveDoc;
            setMoveDoc(null);
            if (doc && target !== doc.folderId) {
              libMut.update.mutate(
                { id: doc.id, patch: { folderId: target } },
                { onSuccess: () => toast.success('Moved') }
              );
            }
          }}
        />
      ) : null}

      {tagsDocId ? (
        <TagsEditorSheet visible onClose={() => setTagsDocId(null)} documentId={tagsDocId} />
      ) : null}
    </Screen>
  );
}
