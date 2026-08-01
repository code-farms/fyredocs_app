import { getAllTools, getDocumentTools, getToolById } from '../tools';

describe('tool registry sanity', () => {
  it('every registry key matches its tool id', () => {
    for (const tool of getAllTools()) {
      expect(getToolById(tool.id)).toBe(tool);
    }
  });
});

describe('getDocumentTools', () => {
  it('includes the Phase 4 tools for PDFs, priority names first', () => {
    const ids = getDocumentTools('pdf').map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['compress', 'pdf-metadata', 'flatten-pdf']));
    // Priority prefix in declared order.
    expect(ids.indexOf('compress')).toBeLessThan(ids.indexOf('pdf-metadata'));
    expect(ids.indexOf('pdf-metadata')).toBeLessThan(ids.indexOf('flatten-pdf'));
  });

  it('includes sign-pdf now that Phase 7 un-stubbed it', () => {
    const ids = getDocumentTools('pdf').map((t) => t.id);
    expect(ids).toContain('sign-pdf');
    // edit-pdf stays bespoke (its editing lives in the Annotate flow).
    expect(ids).not.toContain('edit-pdf');
  });

  it('excludes converters, bespoke tools, and scan-to-pdf', () => {
    const ids = getDocumentTools('pdf').map((t) => t.id);
    expect(ids).not.toContain('scan-to-pdf');
    for (const tool of getAllTools()) {
      if (tool.bespoke) expect(ids).not.toContain(tool.id);
      if (['convert-to-pdf', 'convert-from-pdf', 'libreoffice'].includes(tool.navGroup)) {
        expect(ids).not.toContain(tool.id);
      }
    }
  });

  it('only returns tools that accept the extension (case-insensitive)', () => {
    for (const tool of getDocumentTools('PDF')) {
      expect(tool.acceptedFileTypes).toContain('.pdf');
    }
    // A file type nothing transforms in place → empty row, component hides.
    expect(getDocumentTools('zip')).toEqual([]);
  });
});
