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
import { readFileSync } from 'fs';
import { join } from 'path';

import { SRC_DIR, scanSource } from '../test/sourceScan';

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

  it('raw react-native Text is capped or on the ratchet list (Phase 21)', () => {
    // Typography's Text/Heading cap font scaling (1.8/1.4); raw RN Text
    // scales unbounded (~3.1× on iOS) and clips in fixed-height containers.
    // Rule: a file importing Text from react-native must set
    // maxFontSizeMultiplier — or hold a slot below. The list is a RATCHET:
    // exact equality, so a migrated file must delete its entry and no new
    // uncapped file can appear. Migrate opportunistically; don't add.
    const KNOWN_OFFENDERS = [
      'app/admin/index.tsx',
      'app/exports.tsx',
      'app/notifications.tsx',
      'app/orgs/[id].tsx',
      'app/orgs/index.tsx',
      'app/scanner/crop.tsx',
      'app/scanner/enhance.tsx',
      'app/scanner/index.tsx',
      'app/tool/[toolId].tsx',
      'components/options/ToolOptionsPanel.tsx',
      'components/scanner/AdjustSliders.tsx',
      'components/scanner/EnhanceEditor.tsx',
      'components/scanner/FilterCarousel.tsx',
      'components/scanner/FlashControl.tsx',
      'components/scanner/PageTray.tsx',
      'components/scanner/SizeGuide.tsx',
      'components/scanner/SteadyMeter.tsx',
      'components/tools/ToolStepper.tsx',
    ];
    // Line scan finds react-native importers; the Text-import check runs on
    // the whole file so multi-line import blocks can't slip past.
    const offenders = [
      ...new Set(
        scanSource(/from 'react-native'/, { stripComments: true }).map((o) =>
          o.slice(0, o.lastIndexOf(':')),
        ),
      ),
    ].filter((rel) => {
      const source = readFileSync(join(SRC_DIR, rel), 'utf8');
      return (
        /import\s*{[^}]*\bText\b[^}]*}\s*from\s*'react-native'/.test(source) &&
        !/maxFontSizeMultiplier/.test(source)
      );
    });
    expect(offenders.sort()).toEqual(KNOWN_OFFENDERS);
  });

  it('every animating file honors reduced motion (Phase 21)', () => {
    // DESIGN.md's motion rule, mechanized: a file that runs reanimated
    // animations (timing/spring/repeat/layout/entering) must consult
    // useReducedMotion or tag the animation ReduceMotion.System.
    // Allowlisted: the enhance editors' shared values follow the finger
    // (drag position, not motion design) — exempt with that rationale.
    const ANIMATION = /withTiming|withSpring|withRepeat|FadeIn|FadeOut|LinearTransition/;
    const ALLOWED = [
      'components/scanner/AdjustSliders.tsx',
      'components/scanner/EnhanceEditor.tsx',
      'components/scanner/EnhancePreview.tsx',
    ];
    const offenders = scanSource(ANIMATION, {
      stripComments: true,
      skipFile: (rel) => ALLOWED.includes(rel),
    }).filter((offender) => {
      const rel = offender.slice(0, offender.lastIndexOf(':'));
      const source = readFileSync(join(SRC_DIR, rel), 'utf8');
      return !/useReducedMotion|ReduceMotion/.test(source);
    });
    expect([...new Set(offenders.map((o) => o.slice(0, o.lastIndexOf(':'))))]).toEqual([]);
  });
});
