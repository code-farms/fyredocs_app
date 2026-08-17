import { useState } from 'react';
import { Share, View } from 'react-native';
import { Copy, Link2, Share2 } from 'lucide-react-native';

import { createShareLink, type ShareExpiry, type ShareLink } from '@/api/shareApi';
import { useAuth } from '@/auth/authContext';
import { SERVER_EVENTS } from '@/lib/activity/events';
import { trackActivity } from '@/lib/activity/track';
import { useFileUpload } from '@/hooks/useFileUpload';
import { toAbsoluteUri } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import { ProgressBar } from '@/components/ProgressBar';
import { QrCode } from '@/components/QrCode';

/**
 * "Get share link" flow (Phase 6): uploads the document's bytes through the
 * normal presigned-upload protocol, trades the uploadId for an expiring
 * public URL, then shows it as text + QR with copy/share actions. Works for
 * guests. The URL (with its embedded token) exists only on this screen —
 * dismissing loses it, but creating another link is cheap.
 */
export const ShareLinkSheet = ({
  visible,
  onClose,
  doc,
}: {
  visible: boolean;
  onClose: () => void;
  doc: LocalDocument;
}) => {
  const colors = useColors();
  const upload = useFileUpload();
  const { isAuthenticated } = useAuth();
  const [expiry, setExpiry] = useState<ShareExpiry>('24h');
  const [creating, setCreating] = useState(false);
  const [link, setLink] = useState<ShareLink | null>(null);

  const reset = () => {
    setLink(null);
    setCreating(false);
    upload.reset();
  };

  const create = async () => {
    setCreating(true);
    try {
      const ids = await upload.uploadAll([
        {
          uri: toAbsoluteUri(doc.filePath),
          name: `${doc.name}.${doc.fileType}`,
          size: doc.fileSize,
          mimeType: doc.mimeType ?? 'application/pdf',
        },
      ]);
      const created = await createShareLink(ids[0], expiry);
      trackActivity(
        { eventType: SERVER_EVENTS.shareLinkCreated, docId: doc.id },
        { signedIn: isAuthenticated }
      );
      setLink(created);
    } catch {
      toast.error("Couldn't create the share link — check your connection.");
    } finally {
      setCreating(false);
    }
  };

  const onCopy = async () => {
    if (!link) return;
    try {
      await copyToClipboard(link.url);
      toast.success('Link copied');
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  const onSystemShare = async () => {
    if (!link) return;
    try {
      await Share.share({ message: link.url });
    } catch {
      // User dismissed the sheet — not an error worth surfacing.
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title="Share link"
      onClose={onClose}
      onDismissed={reset}>
      {link ? (
        <View className="items-center pb-2">
          <QrCode value={link.url} size={200} />
          <Text variant="body-sm" selectable className="mt-4 text-center">
            {link.url}
          </Text>
          <Text variant="caption" tone="muted" className="mt-1">
            Anyone with the link can download until {formatDate(new Date(link.expiresAt))}.
          </Text>
          <View className="mt-4 w-full gap-2">
            <Button
              title="Share link"
              variant="gradient"
              icon={<Share2 size={18} color={colors.onBrand} />}
              onPress={() => void onSystemShare()}
            />
            {clipboardAvailable ? (
              <Button
                title="Copy link"
                variant="outline"
                icon={<Copy size={16} color={colors.primary} />}
                onPress={() => void onCopy()}
              />
            ) : null}
          </View>
        </View>
      ) : creating ? (
        <View className="pb-2">
          <Text className="font-medium">Preparing the link…</Text>
          <Text variant="caption" tone="muted" className="mt-1">
            Uploading the document securely.
          </Text>
          <View className="mt-3">
            <ProgressBar value={upload.progress} />
          </View>
        </View>
      ) : (
        <View className="pb-2">
          <Text variant="body-sm" tone="muted">
            Creates a link anyone can use to download “{doc.name}” — no account needed. The link
            expires automatically.
          </Text>
          <Text variant="caption" tone="muted" className="mb-1.5 mt-4 font-medium">
            Link expires after
          </Text>
          <Segmented
            value={expiry}
            onChange={(v) => setExpiry(v as ShareExpiry)}
            options={[
              { label: '1 hour', value: '1h' },
              { label: '24 hours', value: '24h' },
              { label: '7 days', value: '7d' },
            ]}
          />
          <Button
            title="Create share link"
            variant="gradient"
            className="mt-4"
            icon={<Link2 size={18} color={colors.onBrand} />}
            onPress={() => void create()}
          />
        </View>
      )}
    </BottomSheet>
  );
};
