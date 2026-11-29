/** Size of a fake encode: grows with pixel area and quality, like a real JPEG encoder. */
let mockBytesPerPixel = 1;
const mockWrites: { name: string; size: number }[] = [];
const mockCrops: unknown[] = [];

const mockJpeg = (size: number): string => {
  const b = Buffer.alloc(Math.max(size, 6), 0x11);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  return b.toString('base64');
};

jest.mock('expo-image-manipulator', () => {
  const makeRef = (width: number, height: number) => ({
    width,
    height,
    release: jest.fn(),
    saveAsync: async ({ compress }: { compress: number }) => ({
      uri: 'file:///out.jpg',
      base64: mockJpeg(Math.round(width * height * mockBytesPerPixel * (0.1 + 0.9 * compress))),
    }),
  });
  return {
    SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
    ImageManipulator: {
      manipulate: (src: string | { width: number; height: number }) => {
        let w = typeof src === 'string' ? 4000 : src.width;
        let h = typeof src === 'string' ? 3000 : src.height;
        const ctx = {
          crop: (r: { width: number; height: number }) => {
            mockCrops.push(r);
            w = r.width;
            h = r.height;
            return ctx;
          },
          resize: (r: { width: number; height: number }) => {
            w = r.width;
            h = r.height;
            return ctx;
          },
          renderAsync: async () => makeRef(w, h),
        };
        return ctx;
      },
    },
  };
});
jest.mock('@/lib/library/files', () => ({
  writeTempCacheFile: (name: string, bytes: Uint8Array) => {
    mockWrites.push({ name, size: bytes.length });
    return `file:///cache/${name}`;
  },
}));
jest.mock('@/lib/scanner/enhanceEngine', () => ({ skiaAvailable: false }));

import { KB } from '@/lib/exam/targetSearch';
import { ExamImageError, cropRect, parseCustomTarget, resizeForExam, toPixelCrop } from '../examImage';

const jpg = { uri: 'file:///me.jpg', name: 'me.jpg', mimeType: 'image/jpeg' };

beforeEach(() => {
  mockWrites.length = 0;
  mockCrops.length = 0;
  mockBytesPerPixel = 1;
});

describe('cropRect / toPixelCrop', () => {
  it('matches the web maths and stays inside the image', () => {
    expect(cropRect(4000, 3000, 1, 0.5)).toEqual({ sx: 500, sy: 0, sw: 3000, sh: 3000 });
    expect(cropRect(4000, 3000, 1, 1).sx).toBe(1000);
    const c = toPixelCrop(cropRect(1001, 1000, 140 / 60, 1), 1001, 1000);
    expect(c.originY + c.height).toBeLessThanOrEqual(1000);
    expect(c.originX + c.width).toBeLessThanOrEqual(1001);
  });
});

describe('resizeForExam', () => {
  it('crops to the aspect, lands in the KB range and writes the labelled file', async () => {
    mockBytesPerPixel = 2; // 140×60 px ≈ 16 KB at max quality: inside 10–20 KB
    const r = await resizeForExam(jpg, { width: 140, height: 60, minKB: 10, maxKB: 20 }, 0.5, 'ibps-signature');
    expect(mockCrops[0]).toEqual({ originX: 0, originY: 642, width: 4000, height: 1714 });
    expect(r.status).toBe('ok');
    expect(r.width).toBe(140);
    expect(r.height).toBe(60);
    expect(r.bytes).toBeLessThanOrEqual(20 * KB);
    expect(mockWrites).toEqual([{ name: 'fyredocs-ibps-signature.jpg', size: r.bytes }]);
    expect(r.uri).toBe('file:///cache/fyredocs-ibps-signature.jpg');
  });

  it('pads up to the minimum when the encode is too small', async () => {
    mockBytesPerPixel = 0.05;
    const r = await resizeForExam(jpg, { width: 140, height: 60, minKB: 10, maxKB: 20 }, 0.5, 'ibps-signature');
    expect(r.status).toBe('padded');
    expect(r.bytes).toBeGreaterThanOrEqual(10 * KB);
  });

  it('reports too-large without shrinking the fixed pixel size', async () => {
    mockBytesPerPixel = 50;
    const r = await resizeForExam(jpg, { width: 550, height: 550, minKB: 20, maxKB: 30 }, 0.5, 'upsc-photo');
    expect(r.status).toBe('too-large');
    expect(r.width).toBe(550);
  });

  it('rejects HEIC before any work', async () => {
    await expect(resizeForExam({ uri: 'file:///a.heic', name: 'a.heic' }, { width: 1, height: 1, minKB: 0, maxKB: 1 }, 0.5, 'x-image')).rejects.toBeInstanceOf(ExamImageError);
  });
});

describe('parseCustomTarget', () => {
  it('validates like the web page', () => {
    expect(parseCustomTarget({ width: '350', height: '450', minKB: '10', maxKB: '50' })).toEqual({ width: 350, height: 450, minKB: 10, maxKB: 50 });
    expect(parseCustomTarget({ width: '350', height: '450', minKB: '50', maxKB: '10' })).toBe('Max KB must be greater than min KB.');
    expect(parseCustomTarget({ width: '5', height: '450', minKB: '0', maxKB: '10' })).toMatch(/between 10 and/);
  });
});
