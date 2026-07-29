/// <reference types="jest" />
/**
 * Pure-logic tests for design-system mappings: the type scale mappers and
 * the canonical status → badge table.
 */

import { STATUS_BADGE } from '../Badge';
import { headingClasses, textClasses } from '../Typography';

describe('Typography class mappers', () => {
  it('h1 matches the hand-rolled style existing screens use (no-visual-diff migration)', () => {
    expect(headingClasses('h1')).toBe('text-2xl font-extrabold text-foreground');
    expect(headingClasses('h2')).toBe('text-lg font-bold text-foreground');
  });

  it('composes variant + tone', () => {
    expect(textClasses('caption', 'muted')).toBe('text-xs text-muted-foreground');
    expect(textClasses('body', 'default')).toBe('text-sm leading-5 text-foreground');
  });

  it('never emits a sub-12px size (the floor)', () => {
    const all = [
      ...(['display', 'h1', 'h2', 'h3', 'h4'] as const).map(headingClasses),
      ...(['body-lg', 'body', 'body-sm', 'caption', 'overline'] as const).map((v) =>
        textClasses(v, 'default')
      ),
    ];
    for (const cls of all) {
      expect(cls).not.toMatch(/text-\[1[01]px\]/);
    }
  });
});

describe('STATUS_BADGE mapping', () => {
  it('covers upload, job, and document/export lifecycles', () => {
    expect(STATUS_BADGE.uploading).toEqual({ variant: 'muted', label: 'Uploading' });
    expect(STATUS_BADGE.uploaded.variant).toBe('success');
    expect(STATUS_BADGE.processing.variant).toBe('info');
    expect(STATUS_BADGE.completed.variant).toBe('success');
    expect(STATUS_BADGE.expired.variant).toBe('warning');
    expect(STATUS_BADGE.ready.variant).toBe('success');
    expect(STATUS_BADGE.failed.variant).toBe('destructive');
  });

  it('every entry has a human label', () => {
    for (const entry of Object.values(STATUS_BADGE)) {
      expect(entry.label.length).toBeGreaterThan(2);
      expect(entry.label[0]).toBe(entry.label[0].toUpperCase());
    }
  });
});
