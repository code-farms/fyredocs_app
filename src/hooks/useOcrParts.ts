import { useCallback, useRef, useState } from 'react';

import type { Job, ToolOptions } from '@/types';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJob } from '@/hooks/useJob';
import { downloadToCache } from '@/lib/download';
import { readBase64Uri, writeTempCacheFile } from '@/lib/library/files';
import { saveJobResultToLibrary, savePdfToLibrary } from '@/lib/library/importers';
import * as store from '@/lib/library/store';
import type { LocalDocument } from '@/lib/library/types';
import { extractPageRange, mergePdfBytes } from '@/lib/pdf/writer';
import type { PageRange } from '@/lib/uploadLimits';

/**
 * OCR for a scan longer than the plan's OCR page limit (the mobile side of
 * the web's OcrPageLimitDialog): the scan is cut into parts that each fit
 * (pdf-lib, on device), every part runs its own `ocr` job ONE AT A TIME (the
 * server allows one active job per user), and the OCR'd parts are either
 * merged back into one searchable PDF or saved as separate documents.
 *
 * A failed part leaves the finished ones in place; `resume()` continues from
 * the failed part instead of starting over.
 */

export interface OcrPartsPlan {
  /** The picked PDF as base64 (≤ WRITER_MAX_BYTES — the caller checks). */
  base64: string;
  /** Name without extension, e.g. "Rent Agreement". */
  stem: string;
  parts: PageRange[];
  merge: boolean;
  options: ToolOptions;
}

export interface OcrPartsStatus {
  running: boolean;
  /** 0-based index of the part in flight (or that failed). */
  index: number;
  total: number;
  /** 'Part 2 of 3 — pages 10–18'. */
  label: string;
  percentage: number;
}

interface PartDone {
  /** Merge mode: the OCR'd part, downloaded to the cache. */
  uri?: string;
  /** Separate mode: the saved library document. */
  doc?: LocalDocument;
  text: string;
}

const IDLE: OcrPartsStatus = { running: false, index: 0, total: 0, label: '', percentage: 0 };

const ocrLanguageOf = (options: ToolOptions): string | undefined =>
  (options as { language?: string }).language || undefined;

export const partFileName = (stem: string, i: number, total: number) => `${stem} (part ${i + 1} of ${total}).pdf`;

export const useOcrParts = () => {
  const upload = useFileUpload();
  const [status, setStatus] = useState<OcrPartsStatus>(IDLE);
  const cancelledRef = useRef(false);
  const doneRef = useRef<PartDone[]>([]);
  const planRef = useRef<OcrPartsPlan | null>(null);

  // Promise bridge over the callback-shaped useJob (DocumentTextPanel's
  // chunked extraction uses the same shape).
  const resolverRef = useRef<{ resolve: (j: Job) => void; reject: (e: Error) => void } | null>(null);
  const job = useJob({
    onComplete: (finished) => resolverRef.current?.resolve(finished),
    onError: (message) => resolverRef.current?.reject(new Error(message || 'OCR failed')),
  });
  const runJob = (ids: string[], options: ToolOptions): Promise<Job> =>
    new Promise((resolve, reject) => {
      resolverRef.current = { resolve, reject };
      job.createJob('ocr', ids, options);
    });

  /** Runs parts from where the last run stopped. Resolves with the saved
   *  documents ([merged] or one per part), or null when cancelled. Throws
   *  with the failing part's message; call resume() to continue. */
  const runFrom = useCallback(
    async (start: number): Promise<LocalDocument[] | null> => {
      const plan = planRef.current;
      if (!plan) return null;
      const total = plan.parts.length;
      cancelledRef.current = false;
      for (let i = start; i < total; i++) {
        if (cancelledRef.current) return null;
        const part = plan.parts[i];
        setStatus({
          running: true,
          index: i,
          total,
          label: `Part ${i + 1} of ${total} — pages ${part.from}–${part.to}`,
          percentage: Math.round((i / total) * 100),
        });
        try {
          const bytes = await extractPageRange(plan.base64, part.from - 1, part.to);
          const name = partFileName(plan.stem, i, total);
          const tempUri = writeTempCacheFile(`ocr-part-${Date.now()}.pdf`, bytes);
          const ids = await upload.uploadAll([
            { uri: tempUri, name, size: bytes.byteLength, mimeType: 'application/pdf' },
          ]);
          upload.reset();
          if (cancelledRef.current) return null;
          const finished = await runJob(ids, plan.options);
          const result = finished.result;
          if (!result) throw new Error('The OCR job finished without a file.');
          const text = result.extractedText ?? '';
          doneRef.current[i] = plan.merge
            ? { uri: await downloadToCache(result.downloadUrl, name), text }
            : {
                doc: await saveJobResultToLibrary(result, name.replace(/\.pdf$/, ''), {
                  source: 'tool',
                  jobId: finished.id,
                }),
                text,
              };
          if (!plan.merge && text) {
            await store.setDocumentText(doneRef.current[i].doc!.id, text, 'ocr', ocrLanguageOf(plan.options));
          }
        } catch (err) {
          if (cancelledRef.current) return null;
          setStatus((s) => ({ ...s, running: false }));
          const reason = err instanceof Error ? err.message : 'OCR failed.';
          throw new Error(`Part ${i + 1} of ${total} failed: ${reason}`);
        }
      }

      setStatus((s) => ({ ...s, label: 'Joining the parts', percentage: 100 }));
      const done = doneRef.current;
      let docs: LocalDocument[];
      if (plan.merge) {
        const parts = await Promise.all(done.map((d) => readBase64Uri(d.uri!)));
        const merged = await mergePdfBytes(parts);
        const pageCount = plan.parts[plan.parts.length - 1].to;
        const doc = await savePdfToLibrary(`${plan.stem} (OCR)`, merged, { pageCount });
        // Each part's text is \f-separated per page, so joining with \f keeps
        // page alignment for search and read-aloud.
        const text = done.map((d) => d.text).join('\f');
        if (text.replace(/\f/g, '').trim()) {
          await store.setDocumentText(doc.id, text, 'ocr', ocrLanguageOf(plan.options));
        }
        docs = [doc];
      } else {
        docs = done.map((d) => d.doc!);
      }
      setStatus(IDLE);
      doneRef.current = [];
      planRef.current = null;
      return docs;
    },
    // runJob/upload are stable enough per render; the loop reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [upload, job.createJob]
  );

  const start = useCallback(
    (plan: OcrPartsPlan) => {
      planRef.current = plan;
      doneRef.current = [];
      return runFrom(0);
    },
    [runFrom]
  );

  /** Continues after a failure, from the part that failed. */
  const resume = useCallback(() => runFrom(doneRef.current.filter(Boolean).length), [runFrom]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    job.cancelJob();
    upload.reset();
    resolverRef.current?.reject(new Error('Cancelled'));
    planRef.current = null;
    doneRef.current = [];
    setStatus(IDLE);
  }, [job, upload]);

  return { status, start, resume, cancel };
};
