/**
 * Generates the large-document perf fixture (PERF.md): a text PDF with
 * varied page content so renders/OCR aren't trivially cacheable. Uses the
 * app's own pdf-lib — no extra dependencies.
 *
 *   node scripts/make-big-pdf.mjs [pages] [outfile]
 */

import { writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const pages = Number.parseInt(process.argv[2] ?? '1000', 10);
const outfile = process.argv[3] ?? `big-${pages}.pdf`;

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);

for (let i = 0; i < pages; i += 1) {
  const page = doc.addPage([595.28, 841.89]); // A4
  page.drawText(`Page ${i + 1} of ${pages}`, { x: 50, y: 780, size: 24, font });
  for (let line = 0; line < 40; line += 1) {
    page.drawText(
      `Line ${line + 1} — lorem ipsum performa ${i * 40 + line} dolor sit amet, ` +
        `consectetur adipiscing elit, sed do eiusmod tempor incididunt.`,
      { x: 50, y: 740 - line * 17, size: 10, font }
    );
  }
  if ((i + 1) % 100 === 0) console.log(`  ${i + 1}/${pages} pages`);
}

const bytes = await doc.save();
writeFileSync(outfile, bytes);
console.log(`Wrote ${outfile} (${pages} pages, ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB)`);
