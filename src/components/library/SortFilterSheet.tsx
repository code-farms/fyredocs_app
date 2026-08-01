import { useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';

import type { LocalTag } from '@/lib/library/types';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import {
  DEFAULT_FILTERS,
  type DatePreset,
  type LibraryFilters,
  type SizeBucket,
} from './filterModel';

/**
 * Sort + filter editor for the device library. Edits a DRAFT and only
 * commits on Apply — which is parked and fired via the sheet's onDismissed
 * (the parent may react by re-querying; no state change mid-dismiss).
 */

const TYPE_OPTIONS = ['pdf', 'jpg', 'png'];

interface SortFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  value: LibraryFilters;
  onApply: (next: LibraryFilters) => void;
  tags: LocalTag[];
  /** Phase 8 hidden-folders reveal. Applies IMMEDIATELY (not draft-parked):
   *  the parent gates the ON transition behind requireUnlock, and the state
   *  is session-only by design. Omitted = row not rendered (trash/cloud). */
  showHidden?: boolean;
  onToggleShowHidden?: (next: boolean) => void;
}

const Chip = ({
  label,
  active,
  onPress,
  colorDot,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  colorDot?: string;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: active }}
    className={`flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 ${
      active ? 'border-primary bg-primary' : 'border-border bg-card'
    }`}>
    {colorDot ? <View className="h-2 w-2 rounded-full" style={{ backgroundColor: colorDot }} /> : null}
    <Text variant="caption" className={`font-medium ${active ? 'text-primary-foreground' : 'text-foreground'}`}>
      {label}
    </Text>
  </Pressable>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <View className="mb-4">
    <Text variant="overline" tone="muted" className="mb-2">
      {title}
    </Text>
    {children}
  </View>
);

/** Inner form mounts fresh per open so the draft seeds from `value` naturally. */
const FilterForm = ({
  value,
  tags,
  onRequestApply,
  onClose,
}: {
  value: LibraryFilters;
  tags: LocalTag[];
  onRequestApply: (next: LibraryFilters) => void;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState<LibraryFilters>(value);
  const patch = (p: Partial<LibraryFilters>) => setDraft((d) => ({ ...d, ...p }));
  const toggleIn = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  return (
    <ScrollView className="max-h-full">
      <Section title="Sort by">
        <Segmented
          value={draft.sort}
          onChange={(sort) => patch({ sort, dir: sort === 'name' ? 'asc' : 'desc' })}
          options={[
            { label: 'Date', value: 'date' },
            { label: 'Name', value: 'name' },
            { label: 'Size', value: 'size' },
          ]}
        />
        <View className="mt-2">
          <Segmented
            value={draft.dir}
            onChange={(dir) => patch({ dir })}
            options={[
              { label: draft.sort === 'name' ? 'A → Z' : 'Newest / largest first', value: draft.sort === 'name' ? 'asc' : 'desc' },
              { label: draft.sort === 'name' ? 'Z → A' : 'Oldest / smallest first', value: draft.sort === 'name' ? 'desc' : 'asc' },
            ]}
          />
        </View>
      </Section>

      <Section title="Type">
        <View className="flex-row flex-wrap gap-2">
          {TYPE_OPTIONS.map((t) => (
            <Chip
              key={t}
              label={t.toUpperCase()}
              active={draft.types.includes(t)}
              onPress={() => patch({ types: toggleIn(draft.types, t) })}
            />
          ))}
        </View>
      </Section>

      <Section title="Date added">
        <Segmented
          value={draft.datePreset}
          onChange={(datePreset: DatePreset) => patch({ datePreset })}
          options={[
            { label: 'Any', value: 'any' },
            { label: 'Today', value: 'today' },
            { label: '7 days', value: '7d' },
            { label: '30 days', value: '30d' },
            { label: 'This year', value: 'year' },
          ]}
        />
      </Section>

      <Section title="Size">
        <Segmented
          value={draft.sizeBucket}
          onChange={(sizeBucket: SizeBucket) => patch({ sizeBucket })}
          options={[
            { label: 'Any', value: 'any' },
            { label: '< 1 MB', value: 'lt1m' },
            { label: '1–10 MB', value: '1to10m' },
            { label: '> 10 MB', value: 'gt10m' },
          ]}
        />
      </Section>

      {tags.length > 0 ? (
        <Section title="Tags">
          <View className="flex-row flex-wrap gap-2">
            {tags.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                colorDot={t.color}
                active={draft.tagIds.includes(t.id)}
                onPress={() => patch({ tagIds: toggleIn(draft.tagIds, t.id) })}
              />
            ))}
          </View>
        </Section>
      ) : null}

      <View className="mb-1 flex-row items-center justify-between py-1.5">
        <Text>Favorites only</Text>
        <Switch value={draft.favoriteOnly} onValueChange={(favoriteOnly) => patch({ favoriteOnly })} />
      </View>
      <View className="mb-3 flex-row items-center justify-between py-1.5">
        <Text>Show archived</Text>
        <Switch value={draft.showArchived} onValueChange={(showArchived) => patch({ showArchived })} />
      </View>

      <View className="flex-row gap-3 pb-1">
        <View className="flex-1">
          <Button title="Reset" variant="outline" onPress={() => setDraft(DEFAULT_FILTERS)} />
        </View>
        <View className="flex-1">
          <Button
            title="Apply"
            variant="gradient"
            onPress={() => {
              onRequestApply(draft);
              onClose();
            }}
          />
        </View>
      </View>
    </ScrollView>
  );
};

export const SortFilterSheet = ({
  visible,
  onClose,
  value,
  onApply,
  tags,
  showHidden,
  onToggleShowHidden,
}: SortFilterSheetProps) => {
  // Parked until the sheet fully dismisses so the parent's re-render/query
  // never races the closing animation.
  const pendingRef = useRef<LibraryFilters | null>(null);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Sort & filter"
      onDismissed={() => {
        const next = pendingRef.current;
        pendingRef.current = null;
        if (next) onApply(next);
      }}>
      {visible ? (
        <>
          {onToggleShowHidden ? (
            <View className="mb-1 flex-row items-center justify-between rounded-xl bg-muted px-3 py-2.5">
              <Text variant="body-sm" className="font-medium">
                Show hidden folders
              </Text>
              <Switch value={showHidden ?? false} onValueChange={onToggleShowHidden} />
            </View>
          ) : null}
          <FilterForm
            value={value}
            tags={tags}
            onClose={onClose}
            onRequestApply={(next) => {
              pendingRef.current = next;
            }}
          />
        </>
      ) : null}
    </BottomSheet>
  );
};
