import { useCallback, useEffect, useRef, useState } from 'react';

import type { Job, ToolOptions } from '@/types';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { useLibraryMutations } from '@/hooks/useLibrary';
import { getDocumentText } from '@/lib/library/store';
import { readBase64File, writeTempCacheFile } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { mergePageText } from '@/lib/ocr/pageText';
import { looksLikeGarbageText } from '@/lib/pdf/oracle/oracleMath';
import { pageTextFor } from '@/lib/pdf/oracle/pageText';
import { extractPageRange, readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { getPreferences } from '@/lib/preferences';

/**
 * Text for ONE page, from the viewer (Phase 5): re-OCRing a 300-page document
 * to read one table is the waste this avoids. The page's real text layer is
 * tried first (pdf.js oracle — instant, offline, exact); only a scanned page
 * costs an OCR job, on a one-page slice of the PDF. The result is merged into
 * the stored text at that page's slot, so search, highlights and read-aloud
 * pick it up without any other page moving.
 */

export type PageOcrOutcome = 'text-layer' | 'ocr' | 'empty' | 'unsupported';

export const usePageOcr = () => {
  const upload = useFileUpload();
  const mut = useLibraryMutations();
  const [running, setRunning] = useState(false);
  const resolver = useRef<{ resolve: (j: Job) => void; reject: (e: Error) => void } | null>(null);
  const job = useJob({
    onComplete: (finished) => resolver.current?.resolve(finished),
    onError: (message) => resolver.current?.reject(new Error(message || 'OCR failed')),
  });
  const { cancelJob } = job;
  const { reset } = upload;

  useEffect(
    () => () => {
      cancelJob();
      reset();
    },
    [cancelJob, reset],
  );

  const run = useCallback(
    async (doc: LocalDocument, pageIndex: number, pageCount: number): Promise<PageOcrOutcome> => {
      if (doc.fileType !== 'pdf' || doc.fileSize > WRITER_MAX_BYTES) return 'unsupported';
      setRunning(true);
      try {
        const base64 = await readBase64File(doc.filePath);
        const info = await readPdfPageInfo(base64);
        if (info.encrypted || pageIndex < 0 || pageIndex >= info.pageCount) return 'unsupported';

        let text = '';
        let via: 'text-layer' | 'ocr' = 'text-layer';
        const layer = await pageTextFor(doc, pageIndex);
        const layerText = layer?.text.trim() ?? '';
        if (layerText && !looksLikeGarbageText(layerText)) {
          text = layer!.text;
        } else {
          via = 'ocr';
          const bytes = await extractPageRange(base64, pageIndex, pageIndex + 1);
          const tempUri = writeTempCacheFile(`extract-chunk-${Date.now()}.pdf`, bytes);
          const ids = await upload.uploadAll([
            { uri: tempUri, name: `${doc.name}-p${pageIndex + 1}.pdf`, size: bytes.byteLength, mimeType: 'application/pdf' },
          ]);
          const finished = await new Promise<Job>((resolve, reject) => {
            resolver.current = { resolve, reject };
            job.createJob('ocr', ids, { language: getPreferences().ocrLanguage } as ToolOptions);
          });
          text = finished.result?.extractedText ?? '';
          upload.reset();
        }
        if (!text.trim()) return 'empty';

        const existing = await getDocumentText(doc.id);
        await mut.setText.mutateAsync({
          docId: doc.id,
          content: mergePageText(existing?.content, pageIndex, Math.max(pageCount, info.pageCount), text),
          // One document, one source: keep the row's (a manual edit stays
          // 'edited'); a first page names how it was obtained.
          source: existing?.source ?? via,
          language: via === 'ocr' ? getPreferences().ocrLanguage : existing?.language,
        });
        return via;
      } finally {
        setRunning(false);
      }
    },
    [job, mut.setText, upload],
  );

  const cancel = useCallback(() => {
    cancelJob();
    reset();
    resolver.current?.reject(new Error('cancelled'));
    setRunning(false);
  }, [cancelJob, reset]);

  return { run, cancel, running };
};
