/**
 * Pure QR-matrix generation (Phase 6 share links). qrcode-generator is
 * JS-only — no native module, so QR rendering needs no dev-client rebuild.
 * Kept separate from the SVG component so the matrix logic is Node-testable.
 */

import makeQr from 'qrcode-generator';

/** Boolean module matrix for a payload; true = dark module. Type number 0
 *  auto-sizes to the payload; error correction M survives partial occlusion
 *  (logo overlays, glare) without bloating module count. */
export const qrMatrix = (payload: string): boolean[][] => {
  const qr = makeQr(0, 'M');
  qr.addData(payload);
  qr.make();
  const size = qr.getModuleCount();
  const rows: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      row.push(qr.isDark(r, c));
    }
    rows.push(row);
  }
  return rows;
};
