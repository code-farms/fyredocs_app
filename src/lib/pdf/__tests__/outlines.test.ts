/**
 * Round-trips the /Outlines parser: pdf-lib runs in Node, so the fixture PDF
 * (3 pages, 2 outline entries) is BUILT here with pdf-lib's low-level
 * context and parsed back — no binary fixtures in the repo.
 */

import { PDFDocument, PDFArray, PDFDict, PDFHexString, PDFName } from 'pdf-lib';

import { parsePdfOutlines } from '../outlines';

const buildPdfWithOutlines = async (): Promise<Uint8Array> => {
  const doc = await PDFDocument.create();
  const pages = [doc.addPage(), doc.addPage(), doc.addPage()];

  const context = doc.context;
  const outlineDict = PDFDict.withContext(context);
  const outlinesRef = context.register(outlineDict);

  const makeItem = (title: string, pageIndex: number) => {
    const item = PDFDict.withContext(context);
    item.set(PDFName.of('Title'), PDFHexString.fromText(title));
    const dest = PDFArray.withContext(context);
    dest.push(pages[pageIndex].ref);
    dest.push(PDFName.of('Fit'));
    item.set(PDFName.of('Dest'), dest);
    item.set(PDFName.of('Parent'), outlinesRef);
    return { item, ref: context.register(item) };
  };

  const first = makeItem('Introduction', 0);
  const second = makeItem('Chapter Two', 2);
  first.item.set(PDFName.of('Next'), second.ref);

  outlineDict.set(PDFName.of('Type'), PDFName.of('Outlines'));
  outlineDict.set(PDFName.of('First'), first.ref);
  outlineDict.set(PDFName.of('Last'), second.ref);
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

  return doc.save();
};

describe('parsePdfOutlines', () => {
  it('round-trips titles and 0-indexed pages in document order', async () => {
    const bytes = await buildPdfWithOutlines();
    const entries = await parsePdfOutlines(bytes);
    expect(entries).toEqual([
      { title: 'Introduction', page: 0, depth: 0 },
      { title: 'Chapter Two', page: 2, depth: 0 },
    ]);
  });

  it('a PDF without outlines yields []', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    expect(await parsePdfOutlines(await doc.save())).toEqual([]);
  });

  it('garbage bytes yield [] instead of throwing', async () => {
    expect(await parsePdfOutlines(new Uint8Array([1, 2, 3, 4]))).toEqual([]);
  });
});
