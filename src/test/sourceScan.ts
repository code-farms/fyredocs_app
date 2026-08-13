/**
 * Shared source-scan helpers for guardrail tests (the breakpoint.test.ts
 * idiom, factored out in Phase 20): walk src/, collect offending lines,
 * assert the list is empty so a failure names every violator.
 *
 * Generated files (*.gen.ts) are skipped — the 1.87 MB pdf.js bundle is not
 * app source and floods any regex scan.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/** Absolute path to the app's src/ directory. */
export const SRC_DIR = join(__dirname, '..');

export interface ScanOptions {
  /** Skip a file entirely (relative path from src/, forward slashes). */
  skipFile?: (relPath: string) => boolean;
  /** Skip individual lines (e.g. the shadowColor exemption). */
  skipLine?: (line: string) => boolean;
  /** Blank out comments before matching, so doc-comment prose can't offend. */
  stripComments?: boolean;
}

/**
 * Every line of .ts/.tsx source under src/ (skipping __tests__, src/test,
 * node_modules, *.gen.ts) that matches `pattern`, as `path:line` strings.
 * Assert `toEqual([])` so failures list the offenders.
 */
export function scanSource(
  pattern: RegExp,
  { skipFile, skipLine, stripComments: strip }: ScanOptions = {},
): string[] {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === '__tests__' || name === 'node_modules') continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(name) || name.endsWith('.gen.ts')) continue;
      const rel = full.slice(SRC_DIR.length + 1).replaceAll('\\', '/');
      if (rel.startsWith('test/') || skipFile?.(rel)) continue;
      let source = readFileSync(full, 'utf8');
      if (strip) source = stripComments(source);
      source.split('\n').forEach((line, i) => {
        if (skipLine?.(line)) return;
        if (pattern.test(line)) offenders.push(`${rel}:${i + 1}`);
      });
    }
  };
  walk(SRC_DIR);
  return offenders;
}

/**
 * Blank out // line and slash-star block comments, preserving newlines so
 * reported line numbers stay true. Regex-based and deliberately simple: good
 * enough to keep doc-comment prose (e.g. "'#000' on garbage") out of literal
 * scans; not a JS parser.
 */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ''))
    .replace(/\/\/[^\n]*/g, '');
}
