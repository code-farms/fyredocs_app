/**
 * Share-sheet exports built from AI extractions (Phase 23 §5): a business
 * card as .vcf, every receipt as an expense CSV, a table as CSV. Files are
 * written to the CACHE as `ai-export-<epochMs>-<stem>.<ext>` — they carry
 * contact details and spending, so cachePurge sweeps that pattern like any
 * other content-bearing temp (shape pinned by its test).
 */

import { shareLocalFile } from '@/lib/download';
import { toCsv, safeFileStem } from '@/lib/export/csv';
import { buildVCard, contactFromFields } from '@/lib/export/vcard';
import { writeTempCacheFile } from '@/lib/library/files';
import { listExtractionRowsByType } from '@/lib/library/store';

import { expenseRows, type ReceiptRecord } from './expenses';
import { decodeExtractionBlob, type ExtractedTable, type Extraction } from './extraction';

/** The cache filename every AI export uses — cachePurge's pattern matches it. */
export const aiExportName = (stem: string, ext: 'vcf' | 'csv', now = Date.now()): string =>
  `ai-export-${now}-${safeFileStem(stem)}.${ext}`;

const share = async (name: string, body: string): Promise<void> => {
  await shareLocalFile(writeTempCacheFile(name, body));
};

export const shareContactCard = (e: Extraction, docName: string): Promise<void> => {
  const contact = contactFromFields(e.fields);
  return share(aiExportName(contact.name ?? docName, 'vcf'), buildVCard(contact));
};

export const shareTableCsv = (table: ExtractedTable, docName: string, index: number): Promise<void> =>
  share(aiExportName(`${docName} ${table.title || `table ${index + 1}`}`, 'csv'), toCsv([table.header, ...table.rows]));

/** Every receipt in the library (trash excluded). Returns how many went out. */
export const shareExpenseCsv = async (): Promise<number> => {
  const rows = await listExtractionRowsByType('receipt');
  const receipts: ReceiptRecord[] = rows.flatMap((r) => {
    const extraction = decodeExtractionBlob(r.data);
    return extraction ? [{ name: r.name, extraction }] : [];
  });
  if (receipts.length === 0) return 0;
  await share(aiExportName('expenses', 'csv'), toCsv(expenseRows(receipts)));
  return receipts.length;
};
