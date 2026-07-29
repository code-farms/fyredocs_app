/// <reference types="jest" />
/**
 * filterModel: UI filter state → store LibraryQuery mapping.
 */

import {
  DEFAULT_FILTERS,
  countActiveFilters,
  dateFromForPreset,
  filtersToQuery,
  sizeRangeForBucket,
} from '../filterModel';

const NOW = new Date('2026-07-30T15:30:00Z').getTime();

describe('countActiveFilters', () => {
  it('counts each dimension once, ignoring sort/dir', () => {
    expect(countActiveFilters(DEFAULT_FILTERS)).toBe(0);
    expect(
      countActiveFilters({
        ...DEFAULT_FILTERS,
        types: ['pdf', 'jpg'],
        datePreset: '7d',
        favoriteOnly: true,
        sort: 'size',
        dir: 'asc',
      })
    ).toBe(3);
  });
});

describe('dateFromForPreset', () => {
  it('maps presets to cutoffs', () => {
    expect(dateFromForPreset('any', NOW)).toBeUndefined();
    expect(dateFromForPreset('7d', NOW)).toBe(NOW - 7 * 24 * 60 * 60 * 1000);
    const today = dateFromForPreset('today', NOW)!;
    expect(NOW - today).toBeLessThan(24 * 60 * 60 * 1000);
    const year = new Date(dateFromForPreset('year', NOW)!);
    expect(year.getMonth()).toBe(0);
    expect(year.getDate()).toBe(1);
  });
});

describe('sizeRangeForBucket', () => {
  it('maps buckets to byte ranges', () => {
    const MB = 1024 * 1024;
    expect(sizeRangeForBucket('any')).toEqual({});
    expect(sizeRangeForBucket('lt1m')).toEqual({ sizeMax: MB });
    expect(sizeRangeForBucket('1to10m')).toEqual({ sizeMin: MB, sizeMax: 10 * MB });
    expect(sizeRangeForBucket('gt10m')).toEqual({ sizeMin: 10 * MB });
  });
});

describe('filtersToQuery', () => {
  it('defaults produce a plain date-desc pinned-first query', () => {
    const q = filtersToQuery(DEFAULT_FILTERS, { folderId: 'root' }, NOW);
    expect(q).toMatchObject({
      folderId: 'root',
      trashed: false,
      sort: 'date',
      dir: 'desc',
      pinnedFirst: true,
    });
    expect(q.tagIds).toBeUndefined();
    expect(q.types).toBeUndefined();
    expect(q.favorite).toBeUndefined();
    expect(q.archived).toBeUndefined();
  });

  it('searching disables pinned-first; archived toggle switches shelf', () => {
    expect(filtersToQuery(DEFAULT_FILTERS, { q: 'tax' }, NOW).pinnedFirst).toBe(false);
    expect(filtersToQuery({ ...DEFAULT_FILTERS, sort: 'name' }, {}, NOW).pinnedFirst).toBe(false);
    expect(filtersToQuery({ ...DEFAULT_FILTERS, showArchived: true }, {}, NOW).archived).toBe(true);
  });

  it('carries every filter dimension through', () => {
    const q = filtersToQuery(
      {
        types: ['pdf'],
        datePreset: '30d',
        sizeBucket: 'gt10m',
        favoriteOnly: true,
        showArchived: false,
        tagIds: ['t1'],
        sort: 'size',
        dir: 'asc',
      },
      { folderId: 'f9' },
      NOW
    );
    expect(q).toMatchObject({
      folderId: 'f9',
      types: ['pdf'],
      tagIds: ['t1'],
      favorite: true,
      sizeMin: 10 * 1024 * 1024,
      sort: 'size',
      dir: 'asc',
    });
    expect(q.dateFrom).toBe(NOW - 30 * 24 * 60 * 60 * 1000);
  });
});
