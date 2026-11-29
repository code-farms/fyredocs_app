import { EXAM_ASSETS, EXAM_SPECS } from '../specs';

describe('EXAM_SPECS (app copy)', () => {
  it('has unique slugs and https sources', () => {
    const slugs = EXAM_SPECS.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const e of EXAM_SPECS) expect(e.source.url).toMatch(/^https:\/\//);
  });

  it('every asset has positive px and min < max KB; every exam takes an asset or explains why not', () => {
    for (const e of EXAM_SPECS) {
      for (const k of EXAM_ASSETS) {
        const a = e.assets[k];
        expect(Boolean(a || e.notes?.[k])).toBe(true);
        if (!a) continue;
        expect(a.width).toBeGreaterThan(0);
        expect(a.height).toBeGreaterThan(0);
        expect(a.minKB).toBeLessThan(a.maxKB);
      }
    }
  });

  it('labels match the cache-sweep pattern (fyredocs-<exam>-<asset>.jpg)', () => {
    for (const e of EXAM_SPECS) for (const k of EXAM_ASSETS) expect(`fyredocs-${e.slug}-${k}.jpg`).toMatch(/^fyredocs-[a-z]+-(photo|signature|image)\.jpg$/);
  });
});
