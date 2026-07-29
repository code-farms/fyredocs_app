/// <reference types="jest" />
/// <reference types="node" />
/**
 * Mechanizes the THREE-WAY token sync (global.css ↔ tailwind.config.js ↔
 * theme/colors.ts). tailwind.config.js consumes the CSS variables directly,
 * so the drift risk is between global.css and the hand-mirrored colors.ts —
 * this test parses the CSS source of truth and asserts colors.ts matches
 * value-for-value for BOTH schemes. Add a token in one place and this test
 * names exactly what's missing in the other.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

import { darkColors, lightColors, type ThemeColors } from '../colors';

const css = readFileSync(join(__dirname, '..', '..', 'global.css'), 'utf8');

/** Extracts `--name: H S% L%;` pairs from a CSS block. */
const parseVars = (block: string): Record<string, string> => {
  const vars: Record<string, string> = {};
  const re = /--([\w-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    vars[m[1]] = `hsl(${Number(m[2])}, ${Number(m[3])}%, ${Number(m[4])}%)`;
  }
  return vars;
};

const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
expect(darkStart).toBeGreaterThan(0);
const lightVars = parseVars(css.slice(0, darkStart));
const darkVars = parseVars(css.slice(darkStart));
// The dark block only overrides scheme-dependent tokens; static ones (brand
// ramp, radius) fall through from the light block.
const darkResolved = { ...lightVars, ...darkVars };

const kebabToCamel = (s: string) => s.replace(/-([a-z\d])/g, (_, c: string) => c.toUpperCase());

/** Maps a CSS var name to its location in the ThemeColors object. */
const lookup = (theme: ThemeColors, cssName: string): string | undefined => {
  if (cssName.startsWith('cat-')) {
    const rest = cssName.slice(4);
    if (rest.endsWith('-subtle')) {
      return theme.categorySubtle[rest.slice(0, -7) as keyof ThemeColors['categorySubtle']];
    }
    return theme.category[rest as keyof ThemeColors['category']];
  }
  return (theme as unknown as Record<string, string>)[kebabToCamel(cssName)];
};

const COLOR_VARS = Object.keys(lightVars).filter((name) => name !== 'radius');

describe('token sync: global.css ↔ theme/colors.ts', () => {
  it('found a plausible number of tokens in global.css', () => {
    expect(COLOR_VARS.length).toBeGreaterThan(40);
  });

  it.each(COLOR_VARS)('light --%s matches colors.ts', (name) => {
    expect(lookup(lightColors, name)).toBe(lightVars[name]);
  });

  it.each(COLOR_VARS)('dark --%s matches colors.ts', (name) => {
    expect(lookup(darkColors, name)).toBe(darkResolved[name]);
  });
});
