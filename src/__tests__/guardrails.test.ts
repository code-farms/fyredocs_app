/**
 * Pins DESIGN.md's guardrail greps as jest assertions (Phase 20) so CI
 * catches violations instead of a human remembering to grep. The allowlists
 * here are the law; DESIGN.md's "Guardrail greps" section documents the same
 * lists and must be updated in the same change.
 *
 * Icon-only-controls-are-labeled has NO grep on purpose: IconButton's
 * required `label` prop enforces it structurally (TypeScript), and the
 * component render tests assert the labels land — a regex over JSX would
 * only produce false confidence.
 */
import { scanSource } from '../test/sourceScan';

describe('DESIGN.md guardrails', () => {
  it('no hex colour literals outside the documented allowlist', () => {
    // Files allowed to carry literal colours, with their reasons:
    //   theme/colors.ts        — the token source of truth
    //   config/tools.ts        — watermark default: document content, not UI
    //   AnimatedSplash.tsx     — scheme-independent brand splash
    //   library/tagColors.ts   — persisted tag palette: document content
    //   annotate/inkColors.ts  — ink palette baked into exported pixels
    //   annotate/pdfAnnotsRead.ts, annotate/xfdf.ts — PDF-format parsing
    //     fallbacks/regexes ('#000000' wire values), not UI colours
    // Line-level: `shadowColor: '#000'` is the platform shadow convention.
    // Comments are stripped first, so prose mentions of hex can't offend.
    const ALLOWED_FILES = [
      'theme/colors.ts',
      'config/tools.ts',
      'components/AnimatedSplash.tsx',
      'lib/library/tagColors.ts',
      'lib/annotate/inkColors.ts',
      'lib/annotate/pdfAnnotsRead.ts',
      'lib/annotate/xfdf.ts',
    ];
    const offenders = scanSource(/#[0-9a-fA-F]{3,8}\b/, {
      stripComments: true,
      skipFile: (rel) => ALLOWED_FILES.includes(rel),
      skipLine: (line) => line.includes('shadowColor'),
    });
    expect(offenders).toEqual([]);
  });

  it('no sub-12px type anywhere (the Typography floor)', () => {
    const offenders = scanSource(/text-\[1[01]px\]/, {
      stripComments: true,
      skipFile: (rel) => rel === 'components/ui/Typography.tsx',
    });
    expect(offenders).toEqual([]);
  });

  it('font scaling is never disabled (and never needs re-enabling)', () => {
    // The baseline is maxFontSizeMultiplier caps (Typography), never
    // allowFontScaling — banning the prop outright keeps it that way.
    const offenders = scanSource(/allowFontScaling/, { stripComments: true });
    expect(offenders).toEqual([]);
  });
});
