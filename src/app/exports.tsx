import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { Download, FileDown } from 'lucide-react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { ApiExport, useCreateExport, useExports } from '@/hooks/useExports';
import { exportDownloadUrl } from '@/api/exportsApi';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { downloadAndShare } from '@/lib/download';
import { formatRelative } from '@/lib/format';

export default function ExportsScreen() {
  const { data, isFetching, isLoading, refetch } = useExports();
  const create = useCreateExport();
  const { activeOrgId } = useActiveOrg();
  const [busyId, setBusyId] = useState<string | null>(null);

  const newExport = (format: 'csv' | 'json') =>
    create.mutate(
      { format, organizationId: activeOrgId ?? undefined },
      { onError: (e) => Alert.alert('Export failed', e instanceof Error ? e.message : 'Try again.') }
    );

  const download = async (item: ApiExport) => {
    setBusyId(item.id);
    try {
      await downloadAndShare(exportDownloadUrl(item.id), item.fileName ?? `export.${item.format}`);
    } catch (e) {
      Alert.alert('Download failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const renderItem = ({ item }: { item: ApiExport }) => (
    <View className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <FileDown size={18} color="#6366f1" />
      </View>
      <View className="ml-3 flex-1">
        <Text className="font-medium uppercase text-foreground">{item.format}</Text>
        <Text className="text-xs text-muted-foreground">
          {item.documentCount} docs · {item.status} · {formatRelative(item.createdAt)}
        </Text>
      </View>
      {item.status === 'ready' ? (
        <Pressable onPress={() => download(item)} hitSlop={8} className="p-1" disabled={busyId === item.id}>
          <Download size={20} color="#6366f1" />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row gap-3 px-4 pt-4">
        <View className="flex-1">
          <Button title="Export CSV" variant="outline" onPress={() => newExport('csv')} loading={create.isPending} />
        </View>
        <View className="flex-1">
          <Button title="Export JSON" variant="outline" onPress={() => newExport('json')} loading={create.isPending} />
        </View>
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(e) => e.id}
        renderItem={renderItem}
        contentContainerClassName="px-4 pt-4 pb-10"
        refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => refetch()} />}
        ListEmptyComponent={isLoading ? null : <EmptyState icon={FileDown} title="No exports yet" subtitle="Export your document library to CSV or JSON." />}
      />
    </View>
  );
}
