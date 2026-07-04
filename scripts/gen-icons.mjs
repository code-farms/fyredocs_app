// One-off: generate FyreDocs app-icon assets from the brand glyph tile.
// Base icon = gradient logo tile centered on white (opaque, 1024).
// Adaptive foreground = tile scaled into the Android safe zone (transparent, 1024).
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const img = path.join(dir, '..', 'assets', 'images');
const SRC = path.join(img, 'fyredocs-mark.png');
const SIZE = 1024;

const centered = (glyph, size) =>
  sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: glyph }])
    .png();

async function run() {
  // Base icon: tile ~76% of canvas, on white, opaque.
  const baseGlyph = await sharp(SRC)
    .resize({ width: Math.round(SIZE * 0.76), height: Math.round(SIZE * 0.76), fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
    .toBuffer();
  await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#ffffff' } })
    .composite([{ input: baseGlyph, gravity: 'center' }])
    .flatten({ background: '#ffffff' })
    .png()
    .toFile(path.join(img, 'fyredocs-icon.png'));

  // Adaptive foreground: tile ~64% of canvas, transparent padding.
  const fgGlyph = await sharp(SRC)
    .resize({ width: Math.round(SIZE * 0.64), height: Math.round(SIZE * 0.64), fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await (await centered(fgGlyph, SIZE)).toFile(path.join(img, 'fyredocs-adaptive-fg.png'));

  console.log('generated fyredocs-icon.png + fyredocs-adaptive-fg.png');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
