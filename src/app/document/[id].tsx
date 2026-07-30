import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { FileText, FolderLock } from 'lucide-react-native';

import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { documentDownloadUrl } from '@/api/documentsApi';
import { useDocument, useDocumentMutations, useFolders } from '@/hooks/useDocuments';
import { useLibraryMutations } from '@/hooks/useLibrary';
import { downloadAndShare } from '@/lib/download';
import { toast } from '@/lib/toast';
import { formatBytes, formatDate } from '@/lib/format';
import { useColors } from '@/theme/colors';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirm } from '@/components/ui/ConfirmSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { PromptModal } from '@/components/ui/PromptModal';
import { Skeleton } from '@/components/ui/Skeleton';
import { MetaRow } from '@/components/library/MetaRow';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * Document detail — the structural home the library grows into:
 * - Phase 4/5 replace the placeholder preview tile with a real renderer and
 *   a Preview / Text (OCR) tab switch, and add a per-document tools row.
 * - Phase 3 adds folder/tag editing to the metadata rows.
 * - Phase 6's Share & export sheet (images/email/print/share links) lives on
 *   the LOCAL detail only — cloud bytes sit behind an expiring job URL, so
 *   the path is "Download to device" first, then share from the library.
 * Today it ships only live actions: share/download (when the document has
 * bytes), rename, move to trash.
 */

export default function DocumentDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const orgId = activeOrgId ?? undefined;

  const doc = useDocument(id ?? '', orgId, isAuthenticated);
  const folders = useFolders(orgId, isAuthenticated);
  const mut = useDocumentMutations(orgId);
  const libMut = useLibraryMutations();

  const [renameOpen, setRenameOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Deep-link safety: the library is account-only server-side.
  if (!isAuthenticated) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: 'Document' }} />
        <EmptyState
          icon={FolderLock}
          title="Sign in to view your documents"
          subtitle="Your library is tied to your account."
          action={<Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />}
        />
      </View>
    );
  }

  if (doc.isLoading) {
    return (
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pt-4">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="mt-4 h-72 w-full rounded-2xl" />
        <Skeleton className="mt-4 h-40 w-full rounded-2xl" />
      </ScrollView>
    );
  }

  if (doc.isError || !doc.data) {
    return (
      <View className="flex-1 bg-background">
        <ErrorState
          title="Couldn't load this document"
          message="It may have been deleted, or the connection dropped."
          onRetry={() => void doc.refetch()}
        />
      </View>
    );
  }

  const document = doc.data;
  const downloadUrl = documentDownloadUrl(document);
  const folderName = document.folderId
    ? folders.data?.find((f) => f.id === document.folderId)?.name ?? 'Folder'
    : 'None';

  const onShare = async () => {
    if (!downloadUrl) return;
    setDownloading(true);
    try {
      await downloadAndShare(downloadUrl, document.name);
    } catch {
      // Job outputs are cleaned up after a retention window — the document
      // row outlives its bytes (Phase 3/9 close this gap with local/cloud
      // copies). Explain rather than fail cryptically.
      Alert.alert('Download unavailable', 'The processed file has expired. Run the tool again to regenerate it.');
    } finally {
      setDownloading(false);
    }
  };

  const onTrash = async () => {
    const ok = await confirm({
      title: 'Move to trash?',
      message: 'You can restore it from the Trash tab in Files.',
      confirmLabel: 'Move to trash',
      destructive: true,
    });
    if (!ok) return;
    mut.trash.mutate(document.id, {
      onSuccess: () => {
        toast.success('Moved to trash');
        router.back();
      },
      onError: () => toast.error("Couldn't move the document to trash"),
    });
  };

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
      <Stack.Screen options={{ title: '' }} />

      <View className="mb-4 flex-row items-start justify-between gap-3">
        <Heading level="h1" className="flex-1" numberOfLines={2}>
          {document.name}
        </Heading>
        {document.status !== 'ready' ? <StatusBadge status={document.status} className="mt-1.5" /> : null}
      </View>

      {/* Preview placeholder — Phase 4/5 swap this tile for a real renderer
          with Preview / Text (OCR) tabs. */}
      <Card className="items-center justify-center py-16">
        <View className="h-24 w-24 items-center justify-center rounded-2xl bg-muted">
          <FileText size={48} color={colors.primary} />
        </View>
        {document.fileType ? (
          <Text variant="overline" tone="muted" className="mt-3">
            {document.fileType}
          </Text>
        ) : null}
      </Card>

      <Card className="mt-4 py-0">
        <MetaRow label="Size" value={formatBytes(document.fileSize)} />
        <MetaRow label="Created" value={formatDate(document.createdAt)} />
        <MetaRow label="Status" value={document.status} />
        <MetaRow label="Folder" value={folderName} />
        <MetaRow label="Type" value={document.fileType?.toUpperCase() ?? '—'} last />
      </Card>

      <View className="mt-5 gap-3">
        {downloadUrl ? (
          <Button
            title={downloading ? 'Preparing…' : 'Share / Download'}
            variant="gradient"
            loading={downloading}
            onPress={() => void onShare()}
          />
        ) : null}
        {downloadUrl ? (
          <Button
            title={libMut.importCloud.isPending ? 'Downloading…' : 'Download to device'}
            variant="outline"
            loading={libMut.importCloud.isPending}
            onPress={() =>
              libMut.importCloud.mutate(
                { doc: document, downloadUrl, orgId },
                {
                  // Repeat taps upsert on serverId — bytes refresh, no duplicate row.
                  onSuccess: () => toast.success('Saved on this device'),
                  onError: () =>
                    toast.error('Download failed — the processed file may have expired.'),
                }
              )
            }
          />
        ) : null}
        <Button title="Rename" variant="outline" onPress={() => setRenameOpen(true)} />
        <Button title="Move to trash" variant="destructive" onPress={() => void onTrash()} />
      </View>

      <PromptModal
        visible={renameOpen}
        title="Rename document"
        initialValue={document.name}
        confirmLabel="Rename"
        onCancel={() => setRenameOpen(false)}
        onConfirm={(name) => {
          setRenameOpen(false);
          if (!name || name === document.name) return;
          mut.rename.mutate(
            { id: document.id, name },
            {
              onSuccess: () => toast.success('Renamed'),
              onError: () => toast.error("Couldn't rename the document"),
            }
          );
        }}
      />
    </ScrollView>
  );
}
