import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  BookOpen,
  CloudUpload,
  FileOutput,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Mail,
  PenLine,
  Pin,
  Plus,
  Printer,
  Share2,
  Star,
} from 'lucide-react-native';

import { useAuth } from '@/auth/authContext';
import { useFileUpload } from '@/hooks/useFileUpload';
import { backupDocument } from '@/lib/backup';
import { aiAvailable } from '@/lib/ai/provider';
import { isFlagEnabled } from '@/lib/flags';
import { canOpenInViewer, openDocument } from '@/lib/openDocument';

import {
  useAnnotatedPageCount,
  useDocumentTagIds,
  useLibraryMutations,
  useLocalDocument,
  useLocalFolders,
  useLocalTags,
} from '@/hooks/useLibrary';
import { confirm } from '@/components/ui/ConfirmSheet';
import { getDocPermissions } from '@/lib/library/docPermissions';
import { buildPageSubsetFile, pageExportBlockReason } from '@/lib/library/pageSubset';
import {
  collectAnnotationsForExport,
  exportAnnotationsFile,
  hasAnnotations,
  type AnnotationExportFormat,
} from '@/lib/annotate/exportFile';
import { toAbsoluteUri } from '@/lib/library/files';
import { folderPath } from '@/lib/library/queryBuilder';
import { shareLocalFile } from '@/lib/download';
import { toast } from '@/lib/toast';
import { formatBytes, formatDate, formatRelative } from '@/lib/format';
import { useColors } from '@/theme/colors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { PromptModal } from '@/components/ui/PromptModal';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { Heading, Text } from '@/components/ui/Typography';
import { composeEmail, mailAvailable } from '@/lib/mailer';
import { printAvailable, printFile } from '@/lib/printing';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { AiPanel } from '@/components/ai/AiPanel';
import { DetailsCard } from '@/components/ai/DetailsCard';
import { FlashcardDeckLink } from '@/components/ai/FlashcardDeckLink';
import { DocumentTextPanel } from '@/components/library/DocumentTextPanel';
import { DocumentTimeline } from '@/components/library/DocumentTimeline';
import { DuplicateNotice } from '@/components/library/DuplicateNotice';
import { PdfPreview } from '@/components/library/PdfPreview';
import { DocumentTools } from '@/components/library/DocumentTools';
import { FolderPickerSheet } from '@/components/library/FolderPickerSheet';
import { MetaRow } from '@/components/library/MetaRow';
import { PageRangeSheet } from '@/components/library/PageRangeSheet';
import { ShareLinkSheet } from '@/components/library/ShareLinkSheet';
import { TagsEditorSheet } from '@/components/library/TagsEditorSheet';

/**
 * LOCAL document detail body (Phase 18 extraction — the /library/[id] route
 * used to own all of this). Rendered by BOTH the routed screen and the files
 * tab's expanded two-pane layout, so nothing in here may depend on being a
 * full screen: navigation is by pathname, and leaving-after-trash is the
 * caller's `onTrashed`.
 */

const ToggleChip = ({
  label,
  icon: Icon,
  active,
  onPress,
}: {
  label: string;
  icon: typeof Star;
  active: boolean;
  onPress: () => void;
}) => {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ checked: active }}
      className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 ${
        active ? 'border-primary bg-primary' : 'border-border bg-card'
      }`}>
      <Icon size={15} color={active ? colors.primaryForeground : colors.mutedForeground} />
      <Text variant="body-sm" className={`font-medium ${active ? 'text-primary-foreground' : 'text-foreground'}`}>
        {label}
      </Text>
    </Pressable>
  );
};

export const DocumentDetail = ({
  id,
  initialTab = 'preview',
  onTrashed,
}: {
  id: string;
  initialTab?: 'preview' | 'text' | 'ai';
  /** Called after a successful move-to-trash (route pops; pane clears). */
  onTrashed?: () => void;
}) => {
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const upload = useFileUpload();

  const doc = useLocalDocument(id);
  const tagIds = useDocumentTagIds(id);
  const tags = useLocalTags();
  const folders = useLocalFolders();
  const mut = useLibraryMutations();
  const draftPages = useAnnotatedPageCount(id);

  const [renameOpen, setRenameOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLinkOpen, setShareLinkOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeMode, setRangeMode] = useState<'share' | 'print'>('share');
  const [annotExportOpen, setAnnotExportOpen] = useState(false);
  // AI tab: capability (a real provider registered) AND the kill switch.
  const showAi = aiAvailable() && isFlagEnabled('aiReading');
  const [view, setView] = useState<'preview' | 'text' | 'ai'>(
    initialTab === 'ai' && !showAi ? 'preview' : initialTab
  );

  // Opening counts as "recent" — once per mounted document.
  const touchedRef = useRef(false);
  useEffect(() => {
    if (doc.data && !touchedRef.current) {
      touchedRef.current = true;
      mut.touchLastOpened.mutate(doc.data.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once when the doc loads
  }, [doc.data?.id]);

  if (doc.isLoading) {
    return (
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pt-4">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="mt-4 h-72 w-full rounded-2xl" />
        <Skeleton className="mt-4 h-40 w-full rounded-2xl" />
      </ScrollView>
    );
  }

  if (doc.isError || !doc.data || doc.data.trashedAt !== null) {
    return (
      <View className="flex-1 bg-background">
        <ErrorState
          title="Couldn't find this document"
          message="It may have been deleted from this device."
        />
      </View>
    );
  }

  const document = doc.data;
  const attachedTags = (tags.data ?? []).filter((t) => (tagIds.data ?? []).includes(t.id));
  const path = folderPath(folders.data ?? [], document.folderId);

  const onShare = async () => {
    setSharing(true);
    try {
      await shareLocalFile(toAbsoluteUri(document.filePath));
    } catch {
      toast.error("Couldn't open the share sheet");
    } finally {
      setSharing(false);
    }
  };

  const onPrint = async () => {
    // Phase 16: honour the document's advisory permission bits — with an
    // explanation, never a silently greyed button.
    if ((await getDocPermissions(document))?.print === false) {
      toast.info("Printing is restricted by this document's permissions.");
      return;
    }
    try {
      await printFile(toAbsoluteUri(document.filePath));
    } catch {
      // iOS rejects on dialog cancel too — only worth a toast if truly failed;
      // cancel and failure are indistinguishable, so stay quiet.
    }
  };

  const onEmail = async () => {
    try {
      await composeEmail({ subject: document.name, attachment: toAbsoluteUri(document.filePath) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't open the email composer.");
    }
  };

  // Phase 6: a page range is extracted on-device with pdf-lib (no job round
  // trip) into a cache temp, then handed straight to the share sheet or the
  // print dialog — it is never saved to the library.
  const onRangeConfirmed = async (indices: number[]) => {
    const mode = rangeMode;
    let uri: string;
    // Building and handing off are separate try blocks on purpose: build
    // failures carry user-facing messages worth a toast, while printAsync
    // rejects on dialog-cancel indistinguishably from a real failure (the
    // reason onPrint stays quiet).
    setSharing(true);
    try {
      uri = (await buildPageSubsetFile(document, indices)).uri;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't prepare those pages");
      return;
    } finally {
      setSharing(false);
    }
    try {
      if (mode === 'print') await printFile(uri);
      else await shareLocalFile(uri);
    } catch {
      // Cancelled, or the OS refused the hand-off — nothing honest to say.
    }
  };

  const openRangeSheet = async (mode: 'share' | 'print') => {
    const blocked = await pageExportBlockReason(document, mode);
    if (blocked) {
      toast.info(blocked);
      return;
    }
    setRangeMode(mode);
    setRangeOpen(true);
  };

  const onExportAnnotations = async (format: AnnotationExportFormat) => {
    try {
      const pages = await collectAnnotationsForExport(document);
      if (!hasAnnotations(pages)) {
        toast.info('Nothing to export yet — annotate a page first.');
        return;
      }
      await exportAnnotationsFile(document, pages, format);
    } catch {
      toast.error("Couldn't export the annotations — try again.");
    }
  };

  const isPdf = document.fileType === 'pdf';
  // pdf-lib is pure JS, so onDevicePdfWriter is the whole gate (its capability
  // half is vacuous — see DESIGN.md); printAvailable gates only printing.
  const canBuildRanges = isPdf && isFlagEnabled('onDevicePdfWriter');

  // Share sheet: expo-sharing handles single files; PDFs also export as
  // images via the pdf-to-image tool; print/email are feature-detected (new
  // native modules — appear after the next dev-client rebuild).
  const shareActions = [
    { label: 'Share file', icon: Share2, onPress: () => void onShare() },
    ...(canBuildRanges
      ? [{ label: 'Share pages…', icon: FileOutput, onPress: () => void openRangeSheet('share') }]
      : []),
    ...(document.fileType === 'pdf'
      ? [
          {
            label: 'Share as images (PNG/JPG/TIFF)',
            icon: ImageIcon,
            onPress: () =>
              void (async () => {
                // Phase 16: exporting page images is a copy-extraction.
                if ((await getDocPermissions(document))?.copy === false) {
                  toast.info("Exporting pages as images is restricted by this document's permissions.");
                  return;
                }
                router.push({
                  pathname: '/tool/[toolId]',
                  params: { toolId: 'pdf-to-image', docId: document.id },
                });
              })(),
          },
        ]
      : []),
    ...(mailAvailable ? [{ label: 'Email', icon: Mail, onPress: () => void onEmail() }] : []),
    ...(printAvailable ? [{ label: 'Print', icon: Printer, onPress: () => void onPrint() }] : []),
    ...(canBuildRanges && printAvailable
      ? [{ label: 'Print pages…', icon: Printer, onPress: () => void openRangeSheet('print') }]
      : []),
    ...(isPdf || (draftPages.data ?? 0) > 0
      ? [{ label: 'Export annotations…', icon: PenLine, onPress: () => setAnnotExportOpen(true) }]
      : []),
    ...(isAuthenticated && isFlagEnabled('cloudBackup')
      ? [
          {
            label: document.syncedAt ? 'Back up again' : 'Back up to cloud',
            icon: CloudUpload,
            onPress: () => void onBackup(),
          },
        ]
      : []),
    ...(isFlagEnabled('shareLinks')
      ? [{ label: 'Get share link (QR)', icon: Link2, onPress: () => setShareLinkOpen(true) }]
      : []),
  ];

  const onBackup = async () => {
    try {
      toast.info('Backing up…');
      await backupDocument(document, upload.uploadAll);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      toast.success('Backed up to cloud');
    } catch {
      toast.error("Couldn't back up — check your connection.");
    }
  };

  const onTrash = () => {
    // No confirm: restorable from Files › Trash for 30 days.
    mut.trash.mutate(document.id, {
      onSuccess: () => {
        toast.success('Moved to trash');
        onTrashed?.();
      },
      onError: () => toast.error("Couldn't move the document to trash"),
    });
  };

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
      <View className="mb-4 flex-row items-start justify-between gap-3">
        <Heading level="h1" className="flex-1" numberOfLines={2}>
          {document.name}
        </Heading>
        <View className="mt-1.5 flex-row gap-1.5">
          {document.pinned ? <Badge variant="muted" label="Pinned" /> : null}
          {document.archived ? <Badge variant="muted" label="Archived" /> : null}
        </View>
      </View>

      {/* Preview | Text switcher (Phase 5). Preview stays a placeholder tile
          until an on-device renderer lands. */}
      <View className="mb-3">
        <Segmented
          options={[
            { label: 'Preview', value: 'preview' as const },
            { label: 'Text', value: 'text' as const },
            ...(showAi ? [{ label: 'AI', value: 'ai' as const }] : []),
          ]}
          value={view}
          onChange={setView}
        />
      </View>
      {view === 'preview' ? (
        <>
          <DuplicateNotice docId={document.id} />
          {/* Real render when the on-device raster exists (Phase 9);
              placeholder tile otherwise — PdfPreview degrades internally.
              Tapping the preview opens the reader (Phase 11). */}
          {canOpenInViewer(document) ? (
            <Pressable
              onPress={() => openDocument(router, document)}
              accessibilityRole="button"
              accessibilityLabel={`Read ${document.name}`}
              className="active:opacity-80">
              <PdfPreview key={document.id} doc={document} />
            </Pressable>
          ) : (
            <PdfPreview key={document.id} doc={document} />
          )}
          {canOpenInViewer(document) ? (
            <View className="mt-3">
              <Button
                title="Read"
                variant="gradient"
                icon={<BookOpen size={16} color={colors.onBrand} />}
                onPress={() => openDocument(router, document)}
              />
            </View>
          ) : null}
          <FlashcardDeckLink doc={document} />
          <DetailsCard doc={document} />
          {document.fileType === 'pdf' || ['jpg', 'jpeg', 'png', 'webp'].includes(document.fileType) ? (
            <View className="mt-3">
              <Button
                title="Annotate"
                variant="outline"
                icon={<PenLine size={16} color={colors.primary} />}
                onPress={() =>
                  router.push({ pathname: '/annotate', params: { docId: document.id } })
                }
              />
              {(draftPages.data ?? 0) > 0 ? (
                <View className="mt-1.5 flex-row items-center justify-between px-1">
                  <Text variant="caption" tone="muted">
                    {draftPages.data === 1
                      ? '1 page has unsaved markup'
                      : `${draftPages.data} pages have unsaved markup`}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Discard unsaved markup"
                    onPress={() =>
                      void confirm({
                        title: 'Discard unsaved markup?',
                        message: 'Deletes the annotation drafts on this document. Saved copies are not affected.',
                        confirmLabel: 'Discard',
                        destructive: true,
                      }).then((ok) => ok && mut.discardAnnotations.mutate(document.id))
                    }>
                    <Text variant="caption" className="font-semibold" style={{ color: colors.destructive }}>
                      Discard
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
          {document.fileType === 'pdf' && isFlagEnabled('onDevicePdfWriter') ? (
            <View className="mt-3">
              <Button
                title="Edit pages"
                variant="outline"
                icon={<LayoutGrid size={16} color={colors.primary} />}
                onPress={() =>
                  router.push({ pathname: '/library/edit-pages', params: { docId: document.id } })
                }
              />
            </View>
          ) : null}
        </>
      ) : view === 'ai' ? (
        <AiPanel doc={document} onNeedText={() => setView('text')} />
      ) : (
        <DocumentTextPanel doc={document} />
      )}

      {/* Phase 4: run PDF tools directly on this document */}
      <DocumentTools docId={document.id} fileType={document.fileType} />

      {/* Tags */}
      <Card className="mt-4">
        <View className="flex-row flex-wrap items-center gap-2">
          {attachedTags.map((tag) => (
            <View
              key={tag.id}
              className="flex-row items-center gap-1.5 rounded-full bg-muted px-3 py-1.5">
              <View
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: tag.color ?? colors.mutedForeground }}
              />
              <Text variant="caption" className="font-medium">
                {tag.name}
              </Text>
            </View>
          ))}
          <Pressable
            onPress={() => setTagsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Edit tags"
            className="flex-row items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5">
            <Plus size={12} color={colors.mutedForeground} />
            <Text variant="caption" tone="muted">
              Tag
            </Text>
          </Pressable>
        </View>
      </Card>

      <Card className="mt-4 py-0">
        <MetaRow label="Size" value={formatBytes(document.fileSize)} />
        <MetaRow label="Created" value={formatDate(new Date(document.createdAt))} />
        <MetaRow
          label="Last opened"
          value={document.lastOpenedAt ? formatRelative(new Date(document.lastOpenedAt)) : '—'}
        />
        <MetaRow label="Folder" value={path.length > 0 ? path.join(' / ') : 'None'} />
        <MetaRow
          label="Cloud"
          value={document.syncedAt ? `Backed up ${formatRelative(new Date(document.syncedAt))}` : 'Not backed up'}
        />
        {document.pageCount ? <MetaRow label="Pages" value={String(document.pageCount)} /> : null}
        <MetaRow label="Type" value={document.fileType.toUpperCase()} last />
      </Card>

      <DocumentTimeline docId={document.id} />

      <View className="mt-4 flex-row gap-2">
        <ToggleChip
          label="Favorite"
          icon={Star}
          active={document.favorite}
          onPress={() => mut.update.mutate({ id: document.id, patch: { favorite: !document.favorite } })}
        />
        <ToggleChip
          label="Pin"
          icon={Pin}
          active={document.pinned}
          onPress={() => mut.update.mutate({ id: document.id, patch: { pinned: !document.pinned } })}
        />
        <ToggleChip
          label="Archive"
          icon={Archive}
          active={document.archived}
          onPress={() => mut.update.mutate({ id: document.id, patch: { archived: !document.archived } })}
        />
      </View>

      <View className="mt-5 gap-3">
        <Button
          title={sharing ? 'Preparing…' : 'Share & export'}
          variant="gradient"
          loading={sharing}
          onPress={() => setShareOpen(true)}
        />
        <Button title="Rename" variant="outline" onPress={() => setRenameOpen(true)} />
        <Button title="Move to folder" variant="outline" onPress={() => setMoveOpen(true)} />
        <Button
          title="Duplicate"
          variant="outline"
          onPress={() =>
            mut.duplicate.mutate(document.id, {
              onSuccess: () => toast.success('Duplicated'),
              onError: () => toast.error("Couldn't duplicate the document"),
            })
          }
        />
        <Button title="Move to trash" variant="destructive" onPress={onTrash} />
      </View>

      <PromptModal
        visible={renameOpen}
        title="Rename document"
        initialValue={document.name}
        confirmLabel="Rename"
        onCancel={() => setRenameOpen(false)}
        onConfirm={(name) => {
          setRenameOpen(false);
          if (name && name !== document.name) {
            mut.update.mutate(
              { id: document.id, patch: { name } },
              {
                onSuccess: () => toast.success('Renamed'),
                onError: () => toast.error("Couldn't rename the document"),
              }
            );
          }
        }}
      />

      {moveOpen ? (
        <FolderPickerSheet
          visible
          onClose={() => setMoveOpen(false)}
          currentFolderId={document.folderId}
          onSelect={(target) => {
            setMoveOpen(false);
            if (target !== document.folderId) {
              mut.update.mutate(
                { id: document.id, patch: { folderId: target } },
                { onSuccess: () => toast.success('Moved') }
              );
            }
          }}
        />
      ) : null}

      {tagsOpen ? <TagsEditorSheet visible onClose={() => setTagsOpen(false)} documentId={document.id} /> : null}

      <ActionSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share & export"
        subtitle={
          !mailAvailable || !printAvailable
            ? 'Email and printing arrive with the next app update.'
            : undefined
        }
        actions={shareActions}
      />
      {shareLinkOpen ? (
        <ShareLinkSheet visible onClose={() => setShareLinkOpen(false)} doc={document} />
      ) : null}
      {rangeOpen ? (
        <PageRangeSheet
          visible
          onClose={() => setRangeOpen(false)}
          doc={document}
          title={rangeMode === 'print' ? 'Print pages' : 'Share pages'}
          confirmLabel={rangeMode === 'print' ? 'Print' : 'Share'}
          onConfirm={({ indices }) => void onRangeConfirmed(indices)}
        />
      ) : null}
      <ActionSheet
        visible={annotExportOpen}
        onClose={() => setAnnotExportOpen(false)}
        title="Export annotations"
        subtitle="Unsaved markup, or the annotations already written into this PDF."
        actions={[
          // XFDF is the Acrobat interchange format and needs PDF page geometry;
          // JSON is our own model and round-trips back into the editor.
          ...(isPdf
            ? [
                {
                  label: 'XFDF (Acrobat)',
                  onPress: () => void onExportAnnotations('xfdf'),
                },
              ]
            : []),
          { label: 'JSON', onPress: () => void onExportAnnotations('json') },
        ]}
      />
    </ScrollView>
  );
};
