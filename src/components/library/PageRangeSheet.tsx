import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { formatBytes } from '@/lib/format';
import { readBase64File } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { describeSelection, formatPageRange, parsePageRange } from '@/lib/pdf/pageRange';
import { readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';

/**
 * Page picker shared by Phase 6's share-a-range and print-a-range flows, from
 * BOTH the library detail sheet and the viewer. The asymmetry between them IS
 * the reason it is one component: the viewer knows the page you are on and
 * offers "This page"; the detail screen does not and simply omits that scope.
 *
 * Two things it deliberately owns rather than its callers:
 *
 * - The page-count bound. `documents.page_count` is optional and lazily
 *   backfilled, so validation always uses the probe's `info.pageCount`.
 *   `pageCountHint` only lets the viewer render controls before the probe
 *   lands — confirm stays disabled until the probe says ready.
 * - Refusing the impossible cases (encrypted, oversized, non-PDF) with an
 *   explanation, in edit-pages' voice. Encrypted especially: pdf-lib cannot
 *   re-encrypt, so "build a range" would silently hand back an unprotected
 *   copy of a protected document.
 *
 * `onConfirm` fires from `onDismissed`, not from the press — iOS will not
 * present the share sheet or the print dialog while another Modal is up (the
 * same reason ActionSheet parks its actions). The caller therefore owns any
 * "Preparing…" state, because this sheet is gone by then.
 */

type Scope = 'all' | 'current' | 'custom';
type Status = 'loading' | 'ready' | 'locked' | 'too-large' | 'error';

interface PageRangeSheetProps {
  visible: boolean;
  onClose: () => void;
  doc: Pick<LocalDocument, 'id' | 'name' | 'filePath' | 'fileType' | 'fileSize'>;
  /** 0-based. Omit when unknown — the "This page" scope disappears. */
  currentPage?: number;
  /** A count the caller already trusts (the viewer's), for pre-probe render. */
  pageCountHint?: number;
  title: string;
  confirmLabel: string;
  onConfirm: (selection: { indices: number[]; label: string }) => void;
}

export const PageRangeSheet = ({
  visible,
  onClose,
  doc,
  currentPage,
  pageCountHint,
  title,
  confirmLabel,
  onConfirm,
}: PageRangeSheetProps) => {
  const router = useRouter();

  const [status, setStatus] = useState<Status>('loading');
  const [pageCount, setPageCount] = useState(0);
  const [scope, setScope] = useState<Scope>('all');
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);

  const pendingRef = useRef<{ indices: number[]; label: string } | null>(null);
  const probedRef = useRef(false);

  // One-shot probe per opening, deferred a tick: readBase64File +
  // PDFDocument.load on a 20MB file is hundreds of ms of JS-thread work and
  // would visibly jank the sheet's slide-up (the edit-pages precedent).
  useEffect(() => {
    if (!visible || probedRef.current) return;
    probedRef.current = true;
    const t = setTimeout(() => {
      if (doc.fileType !== 'pdf') {
        setStatus('error');
        return;
      }
      if (doc.fileSize > WRITER_MAX_BYTES) {
        setStatus('too-large');
        return;
      }
      void (async () => {
        try {
          const info = await readPdfPageInfo(await readBase64File(doc.filePath));
          if (info.encrypted) {
            setStatus('locked');
            return;
          }
          setPageCount(info.pageCount);
          setStatus('ready');
        } catch {
          setStatus('error');
        }
      })();
    }, 0);
    return () => clearTimeout(t);
  }, [visible, doc.fileType, doc.fileSize, doc.filePath]);

  // The base64 is deliberately NOT held in state between probe and build: a
  // 25MB file is ~33MB of JS string, on the same devices memoryPressure.ts
  // exists for. buildPageSubsetFile re-reads at confirm.

  const effectiveCount = status === 'ready' ? pageCount : (pageCountHint ?? 0);
  const hasCurrent = currentPage !== undefined && effectiveCount > 1;

  const scopes = useMemo(
    () => [
      { label: 'All pages', value: 'all' as const },
      ...(hasCurrent ? [{ label: 'This page', value: 'current' as const }] : []),
      { label: 'Custom', value: 'custom' as const },
    ],
    [hasCurrent]
  );

  const parse = useMemo(
    () => parsePageRange(text, status === 'ready' ? pageCount : 0),
    [text, status, pageCount]
  );

  const selection = useMemo((): number[] | null => {
    if (status !== 'ready') return null;
    if (scope === 'all') return Array.from({ length: pageCount }, (_, i) => i);
    if (scope === 'current') {
      return currentPage !== undefined && currentPage < pageCount ? [currentPage] : null;
    }
    return parse.ok ? parse.indices : null;
  }, [status, scope, pageCount, currentPage, parse]);

  const reset = () => {
    probedRef.current = false;
    setStatus('loading');
    setPageCount(0);
    setScope('all');
    setText('');
    setTouched(false);
  };

  const confirm = () => {
    if (!selection || selection.length === 0) return;
    pendingRef.current = { indices: selection, label: formatPageRange(selection) };
    onClose();
  };

  const openUnlockTool = () => {
    pendingRef.current = null;
    onClose();
    router.push({ pathname: '/tool/[toolId]', params: { toolId: 'unlock-pdf', docId: doc.id } });
  };

  const openExtractTool = () => {
    pendingRef.current = null;
    onClose();
    router.push({ pathname: '/tool/[toolId]', params: { toolId: 'extract-pages', docId: doc.id } });
  };

  const body = () => {
    if (status === 'loading' && pageCountHint === undefined) {
      return (
        <View className="gap-2 pb-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </View>
      );
    }

    if (status === 'locked') {
      return (
        <View className="gap-3 pb-2">
          <Text tone="muted" variant="body-sm">
            This PDF is password-protected — building a page range would strip its protection.
            Unlock it first, then try again.
          </Text>
          <Button title="Unlock PDF" variant="outline" onPress={openUnlockTool} />
        </View>
      );
    }

    if (status === 'too-large') {
      return (
        <View className="gap-3 pb-2">
          <Text tone="muted" variant="body-sm">
            On-device page selection tops out at {formatBytes(WRITER_MAX_BYTES)}. The Extract pages
            tool handles bigger files.
          </Text>
          <Button title="Extract pages tool" variant="outline" onPress={openExtractTool} />
        </View>
      );
    }

    if (status === 'error') {
      return (
        <View className="pb-2">
          <Text tone="muted" variant="body-sm">
            Couldn&apos;t read this document. It may have been moved, deleted, or is not a PDF.
          </Text>
        </View>
      );
    }

    const count = selection?.length ?? 0;
    // Only judge the input once the probe has supplied the real bound —
    // otherwise a pre-probe keystroke reads "This document has 0 pages."
    const showError =
      status === 'ready' && scope === 'custom' && touched && !parse.ok && parse.code !== 'empty';

    return (
      <View className="gap-3 pb-2">
        {effectiveCount === 1 ? (
          <Text tone="muted" variant="body-sm">
            This document has 1 page.
          </Text>
        ) : (
          <>
            <Segmented options={scopes} value={scope} onChange={setScope} />
            {scope === 'custom' ? (
              <Input
                label="Pages"
                value={text}
                onChangeText={(t) => {
                  setText(t);
                  setTouched(true);
                }}
                placeholder="e.g. 2, 4, 6-8"
                keyboardType="numbers-and-punctuation"
                autoCapitalize="none"
                autoCorrect={false}
                error={showError && !parse.ok ? parse.message : undefined}
              />
            ) : null}
          </>
        )}

        <Text variant="caption" tone="muted">
          {scope === 'custom' && count === 0
            ? `Of ${effectiveCount} pages`
            : describeSelection(count)}
        </Text>

        <Button
          title={confirmLabel}
          variant="gradient"
          disabled={status !== 'ready' || count === 0}
          onPress={confirm}
        />
      </View>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      onDismissed={() => {
        const pending = pendingRef.current;
        pendingRef.current = null;
        reset();
        if (pending) onConfirm(pending);
      }}>
      {body()}
    </BottomSheet>
  );
};
