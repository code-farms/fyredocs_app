/**
 * Pins the Phase 18 breakpoint system three ways (the tokenSync pattern):
 * the classifier's boundaries, doc↔code parity with DESIGN.md's token
 * table, and the size-driven rule — no device-type API anywhere in src/.
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { BREAKPOINTS, breakpointFor, gridColumns } from '../useBreakpoint';

describe('breakpointFor boundaries', () => {
  it('classifies exactly at the documented thresholds', () => {
    expect(breakpointFor(0)).toBe('compact');
    expect(breakpointFor(599)).toBe('compact');
    expect(breakpointFor(600)).toBe('medium');
    expect(breakpointFor(839)).toBe('medium');
    expect(breakpointFor(840)).toBe('expanded');
    expect(breakpointFor(1366)).toBe('expanded');
  });
});

describe('DESIGN.md token parity', () => {
  it('the documented dp thresholds equal BREAKPOINTS', () => {
    const doc = readFileSync(join(__dirname, '..', '..', '..', 'DESIGN.md'), 'utf8');
    const medium = /\| medium\s*\|\s*(\d+)–(\d+)/.exec(doc);
    const expanded = /\| expanded\s*\|\s*≥\s*(\d+)/.exec(doc);
    expect(medium).not.toBeNull();
    expect(expanded).not.toBeNull();
    expect(Number(medium![1])).toBe(BREAKPOINTS.medium);
    expect(Number(medium![2])).toBe(BREAKPOINTS.expanded - 1);
    expect(Number(expanded![1])).toBe(BREAKPOINTS.expanded);
  });
});

describe('size-driven, never device-driven', () => {
  it('no Platform.isPad / isTablet anywhere under src/', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === '__tests__' || name === 'node_modules') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.tsx?$/.test(name)) {
          const source = readFileSync(full, 'utf8');
          if (/Platform\.isPad|isTablet/.test(source)) offenders.push(full);
        }
      }
    };
    walk(join(__dirname, '..', '..'));
    expect(offenders).toEqual([]);
  });
});

describe('gridColumns', () => {
  it('maps every breakpoint for both grid kinds', () => {
    expect(gridColumns('compact', 'pages')).toBe(3);
    expect(gridColumns('medium', 'pages')).toBe(4);
    expect(gridColumns('expanded', 'pages')).toBe(6);
    expect(gridColumns('compact', 'annotate')).toBe(2);
    expect(gridColumns('medium', 'annotate')).toBe(3);
    expect(gridColumns('expanded', 'annotate')).toBe(4);
  });
});
