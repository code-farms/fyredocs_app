import { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText, Lock } from 'lucide-react-native';

import { isFlagEnabled } from '@/lib/flags';
import { setPageCount, setThumbnail } from '@/lib/library/store';
import { toAbsoluteUri, writeBase64File } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import {
  closePdf,
  openPdf,
  pdfRasterAvailable,
  PdfRasterError,
  renderPdfPage,
} from '@/lib/pdf/raster';
import {
  downscaleImage,
  getSkiaModule,
  loadImage,
  skiaAvailable,
  THUMB_EDGE,
} from '@/lib/scanner/enhanceEngine';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';

/**
 * Real document preview (Phase 9): PDFs render page 1 on-device via the
 * raster module; image documents show their own bytes. Falls back to the
 * icon tile when the renderer is absent (pre-rebuild) or the render fails.
 * Locked PDFs get an unlock-tool hint instead of a dead tile.
 *
 * Side effects on a successful first render (one-shot, silent): populate
 * page_count and a THUMB_EDGE thumbnail into documents.thumbnail_path —
 * the column existed unused since Phase 3; sweep/purge already handle it.
 */

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);

type State =
  | { kind: 'loading' }
  | { kind: 'image'; uri: string }
  | { kind: 'pdf'; uri: string; width: number; height: number; pageCount: number }
  | { kind: 'locked' }
  | { kind: 'placeholder' };

/** Encodes a Skia-downscaled thumbnail and records it; failures are silent —
 *  thumbnails are cosmetic. */
const generateThumbnail = async (doc: LocalDocument, pageUri: string): Promise<void> => {
  if (!skiaAvailable) return;
  let full = null;
  let thumb = null;
  try {
    const { ImageFormat } = getSkiaModule();
    full = await loadImage(pageUri);
    if (!full) return;
    thumb = downscaleImage(full, THUMB_EDGE);
    if (!thumb) return;
    const base64 = thumb.encodeToBase64(ImageFormat.JPEG, 80);
    if (!base64) return;
    // Reuse the base64 writer; thumbs live beside the doc in docs/ so the
    // orphan sweep's referenced-set logic (file_path + thumbnail_path) holds.
    const relPath = `docs/${doc.id}.thumb.jpg`;
    await writeBase64File(relPath, base64);
    await setThumbnail(doc.id, relPath);
  } catch {
    // Cosmetic — never surface.
  } finally {
    thumb?.dispose();
    full?.dispose();
  }
};

export const PdfPreview = ({ doc }: { doc: LocalDocument }) => {
  const router = useRouter();
  const colors = useColors();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const t = setTimeout(() => {
      void (async () => {
        if (IMAGE_TYPES.has(doc.fileType)) {
          setState({ kind: 'image', uri: toAbsoluteUri(doc.filePath) });
          return;
        }
        // Flag + capability (Phase 10): the flag is the renderer kill switch.
        if (doc.fileType !== 'pdf' || !pdfRasterAvailable || !isFlagEnabled('onDevicePdfRenderer')) {
          setState({ kind: 'placeholder' });
          return;
        }
        const abs = toAbsoluteUri(doc.filePath);
        try {
          const { pageCount } = await openPdf(abs);
          const page = await renderPdfPage(abs, 0);
          await closePdf(abs);
          setState({ kind: 'pdf', uri: page.uri, width: page.width, height: page.height, pageCount });
          if (doc.pageCount == null) void setPageCount(doc.id, pageCount);
          if (!doc.thumbnailPath) void generateThumbnail(doc, page.uri);
        } catch (e) {
          await closePdf(abs);
          setState(
            e instanceof PdfRasterError && e.cause2 === 'locked' ? { kind: 'locked' } : { kind: 'placeholder' }
          );
        }
      })();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot per mount
  }, []);

  if (state.kind === 'loading') {
    return <Skeleton className="h-72 w-full rounded-2xl" />;
  }

  if (state.kind === 'image') {
    return (
      <Card className="items-center overflow-hidden p-2">
        <Image
          source={{ uri: state.uri }}
          className="aspect-[3/4] w-full rounded-xl bg-muted"
          resizeMode="contain"
          accessibilityLabel={`Preview of ${doc.name}`}
        />
      </Card>
    );
  }

  if (state.kind === 'pdf') {
    return (
      <Card className="items-center overflow-hidden p-2">
        <Image
          source={{ uri: state.uri }}
          style={{ width: '100%', aspectRatio: state.width / Math.max(1, state.height) }}
          className="rounded-xl bg-muted"
          resizeMode="contain"
          accessibilityLabel={`Preview of ${doc.name}, page 1`}
        />
        <Text variant="caption" tone="muted" className="mt-2">
          Page 1 of {state.pageCount}
        </Text>
      </Card>
    );
  }

  if (state.kind === 'locked') {
    return (
      <Card className="items-center justify-center py-12">
        <View className="h-24 w-24 items-center justify-center rounded-2xl bg-muted">
          <Lock size={48} color={colors.primary} />
        </View>
        <Text variant="caption" tone="muted" className="mt-3 text-center">
          This PDF is password-protected.
        </Text>
        <View className="mt-4 w-full max-w-xs">
          <Button
            title="Unlock PDF"
            variant="outline"
            onPress={() =>
              router.push({ pathname: '/tool/[toolId]', params: { toolId: 'unlock-pdf', docId: doc.id } })
            }
          />
        </View>
      </Card>
    );
  }

  return (
    <Card className="items-center justify-center py-12">
      <View className="h-24 w-24 items-center justify-center rounded-2xl bg-muted">
        <FileText size={48} color={colors.primary} />
      </View>
      <Text variant="overline" tone="muted" className="mt-3">
        {doc.fileType}
      </Text>
    </Card>
  );
};
