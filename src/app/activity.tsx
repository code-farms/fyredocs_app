import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, View } from 'react-native';
import {
  Activity as ActivityIcon,
  FileText,
  History,
  LogIn,
  Scan,
  Settings2,
  Share2,
  Signature,
} from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { EmptyState } from '@/components/ui/EmptyState';
import { Text } from '@/components/ui/Typography';
import { useActivityFeed } from '@/hooks/useActivity';
import { groupByDay } from '@/lib/activity/engine';
import { describeEvent, describeTarget } from '@/lib/activity/labels';
import type { ActivityEntry } from '@/lib/library/types';
import { useColors } from '@/theme/colors';

type Category = 'all' | 'documents' | 'scanner' | 'sharing' | 'account';

const CATEGORIES: Array<{ key: Category; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'documents', label: 'Documents' },
  { key: 'scanner', label: 'Scanner' },
  { key: 'sharing', label: 'Sharing' },
  { key: 'account', label: 'Account' },
];

const categoryOf = (eventType: string): Exclude<Category, 'all'> => {
  if (eventType.startsWith('scan.') || eventType.startsWith('ocr.')) return 'scanner';
  if (eventType.startsWith('share.')) return 'sharing';
  if (
    eventType.startsWith('auth.') ||
    eventType.startsWith('settings.') ||
    eventType.startsWith('backup.')
  ) {
    return 'account';
  }
  return 'documents';
};

const iconFor = (eventType: string) => {
  if (eventType.startsWith('auth.')) return LogIn;
  if (eventType.startsWith('share.')) return Share2;
  if (eventType.startsWith('scan.')) return Scan;
  if (eventType.startsWith('signature.')) return Signature;
  if (eventType.startsWith('settings.') || eventType.startsWith('backup.')) return Settings2;
  if (eventType.startsWith('document.') || eventType.startsWith('ocr.')) return FileText;
  return ActivityIcon;
};

const timeLabel = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export default function ActivityScreen() {
  const colors = useColors();
  const { data, isLoading, isFetching, refetch } = useActivityFeed();
  const [category, setCategory] = useState<Category>('all');

  const sections = useMemo(() => {
    const rows = (data ?? []).filter(
      (entry) => category === 'all' || categoryOf(entry.eventType) === category
    );
    return groupByDay(rows).map((group) => ({ title: group.label, data: group.items }));
  }, [data, category]);

  const renderItem = ({ item }: { item: ActivityEntry }) => {
    const Icon = iconFor(item.eventType);
    const target = describeTarget(item);
    const failed = item.status === 'failed';
    return (
      <View
        accessibilityLabel={`${describeEvent(item)}${target ? `, ${target}` : ''}, ${timeLabel(item.occurredAt)}`}
        className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
        <View className="mr-3 h-9 w-9 items-center justify-center rounded-full bg-muted">
          <Icon size={16} color={failed ? colors.destructive : colors.mutedForeground} />
        </View>
        <View className="flex-1">
          <Text className={`font-semibold ${failed ? 'text-destructive' : 'text-foreground'}`}>
            {describeEvent(item)}
          </Text>
          {target ? (
            <Text variant="body-sm" tone="muted" numberOfLines={1}>
              {target}
            </Text>
          ) : null}
        </View>
        <Text variant="caption" tone="muted">
          {timeLabel(item.occurredAt)}
        </Text>
      </View>
    );
  };

  return (
    <Screen edges={[]}>
      <View className="flex-row flex-wrap gap-2 px-4 pt-3">
        {CATEGORIES.map(({ key, label }) => {
          const active = category === key;
          return (
            <Pressable
              key={key}
              onPress={() => setCategory(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`rounded-full border px-3 py-1.5 ${
                active ? 'border-primary bg-primary/10' : 'border-border bg-card'
              }`}>
              <Text
                variant="body-sm"
                className={active ? 'font-semibold text-primary' : 'text-muted-foreground'}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        renderSectionHeader={({ section }) => (
          <Text variant="overline" tone="muted" className="pb-2 pt-4">
            {section.title}
          </Text>
        )}
        contentContainerClassName="px-4 pb-24"
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => refetch()} />}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon={History}
              title="No activity yet"
              subtitle="Open, scan, or edit a document and it will show up here."
            />
          )
        }
      />
    </Screen>
  );
}
