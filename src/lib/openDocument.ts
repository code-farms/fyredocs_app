/**
 * Reader-first navigation (Phase 11): the surfaces whose intent is READING
 * (recents strip, text-search hits, the detail's preview) route into the
 * viewer when it can actually open the document; everything else keeps the
 * management detail. One helper so the openability rule lives in one place.
 */

import type { useRouter } from 'expo-router';

import { isFlagEnabled } from '@/lib/flags';
import type { LocalDocument } from '@/lib/library/types';
import { pdfRasterAvailable } from '@/lib/pdf/raster';

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);

export const canOpenInViewer = (doc: Pick<LocalDocument, 'fileType'>): boolean => {
  if (IMAGE_TYPES.has(doc.fileType)) return true;
  return doc.fileType === 'pdf' && pdfRasterAvailable && isFlagEnabled('onDevicePdfRenderer');
};

/** Viewer when openable, detail otherwise. */
export const openDocument = (
  router: ReturnType<typeof useRouter>,
  doc: Pick<LocalDocument, 'id' | 'fileType'>
): void => {
  if (canOpenInViewer(doc)) {
    router.push({ pathname: '/viewer', params: { docId: doc.id } });
  } else {
    router.push({ pathname: '/library/[id]', params: { id: doc.id } });
  }
};
