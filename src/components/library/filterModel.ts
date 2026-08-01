/**
 * UI-facing filter state for the device library, and its mapping onto the
 * store's LibraryQuery. Pure — unit-tested; the SortFilterSheet edits this
 * shape and files.tsx converts it via filtersToQuery.
 */

import type { LibraryQuery, LibrarySort } from '@/lib/library/types';

export type DatePreset = 'any' | 'today' | '7d' | '30d' | 'year';
export type SizeBucket = 'any' | 'lt1m' | '1to10m' | 'gt10m';

export interface LibraryFilters {
  types: string[];
  datePreset: DatePreset;
  sizeBucket: SizeBucket;
  favoriteOnly: boolean;
  /** false (default) hides archived documents; true browses the archive shelf. */
  showArchived: boolean;
  tagIds: string[];
  sort: LibrarySort;
  dir: 'asc' | 'desc';
}

export const DEFAULT_FILTERS: LibraryFilters = {
  types: [],
  datePreset: 'any',
  sizeBucket: 'any',
  favoriteOnly: false,
  showArchived: false,
  tagIds: [],
  sort: 'date',
  dir: 'desc',
};

/** Active filter count for the filter-button badge. Sort/dir don't count. */
export const countActiveFilters = (f: LibraryFilters): number =>
  (f.types.length > 0 ? 1 : 0) +
  (f.datePreset !== 'any' ? 1 : 0) +
  (f.sizeBucket !== 'any' ? 1 : 0) +
  (f.favoriteOnly ? 1 : 0) +
  (f.showArchived ? 1 : 0) +
  (f.tagIds.length > 0 ? 1 : 0);

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

/** now is injectable for tests. */
export const dateFromForPreset = (preset: DatePreset, now: number): number | undefined => {
  switch (preset) {
    case 'today': {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    }
    case '7d':
      return now - 7 * DAY;
    case '30d':
      return now - 30 * DAY;
    case 'year': {
      const d = new Date(now);
      return new Date(d.getFullYear(), 0, 1).getTime();
    }
    default:
      return undefined;
  }
};

export const sizeRangeForBucket = (
  bucket: SizeBucket
): { sizeMin?: number; sizeMax?: number } => {
  switch (bucket) {
    case 'lt1m':
      return { sizeMax: MB };
    case '1to10m':
      return { sizeMin: MB, sizeMax: 10 * MB };
    case 'gt10m':
      return { sizeMin: 10 * MB };
    default:
      return {};
  }
};

/** Maps UI filters + view context onto the store query. */
export const filtersToQuery = (
  f: LibraryFilters,
  base: { q?: string; folderId?: string | 'root'; trashed?: boolean; includeHidden?: boolean },
  now: number = Date.now()
): LibraryQuery => ({
  q: base.q,
  folderId: base.folderId,
  trashed: base.trashed ?? false,
  ...(base.includeHidden ? { includeHidden: true } : {}),
  tagIds: f.tagIds.length > 0 ? f.tagIds : undefined,
  types: f.types.length > 0 ? f.types : undefined,
  dateFrom: dateFromForPreset(f.datePreset, now),
  favorite: f.favoriteOnly || undefined,
  archived: f.showArchived ? true : undefined,
  ...sizeRangeForBucket(f.sizeBucket),
  sort: f.sort,
  dir: f.dir,
  // Pinned-first only makes sense in default date browsing without a search.
  pinnedFirst: f.sort === 'date' && !base.q,
});
