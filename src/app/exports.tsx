import { useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { Download, FileDown } from 'lucide-react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { ApiExport, useCreateExport, useExports } from '@/hooks/useExports';
import { exportDownloadUrl } from '@/api/exportsApi';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { downloadAndShare } from '@/lib/download';
import { formatRelative } from '@/lib/format';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';

export default function ExportsScreen() {
  const colors = useColors();
  const { data, isFetching, isLoading, refetch } = useExports();
  const create = useCreateExport();
  const { activeOrgId } = useActiveOrg();
  const [busyId, setBusyId] = useState<string | null>(null);

  const newExport = (format: 'csv' | 'json') =>
    create.mutate(
      { format, organizationId: activeOrgId ?? undefined },
      {
        onSuccess: () => toast.success(`${format.toUpperCase()} export started`),
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Export failed'),
      }
    );

  const download = async (item: ApiExport) => {
    setBusyId(item.id);
    try {
      await downloadAndShare(exportDownloadUrl(item.id), item.fileName ?? `export.${item.format}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed');
    } finally {
      setBusyId(null);
    }
  };

  const renderItem = ({ item }: { item: ApiExport }) => (
    <View className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <FileDown size={18} color={colors.primary} />
      </View>
      <View className="ml-3 flex-1">
        <Text className="font-medium uppercase text-foreground">{item.format}</Text>
        <View className="mt-0.5 flex-row items-center gap-1.5">
          <Text className="text-xs text-muted-foreground">
            {item.documentCount} docs · {formatRelative(item.createdAt)}
          </Text>
          {item.status !== 'ready' ? <StatusBadge status={item.status} /> : null}
        </View>
      </View>
      {item.status === 'ready' ? (
        <IconButton
          icon={Download}
          label={`Download ${item.format.toUpperCase()} export`}
          color={colors.primary}
          disabled={busyId === item.id}
          onPress={() => void download(item)}
        />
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
        ListEmptyComponent={
          isLoading ? (
            <ListSkeleton rows={4} />
          ) : (
            <EmptyState icon={FileDown} title="No exports yet" subtitle="Export your document library to CSV or JSON." />
          )
        }
      />
    </View>
  );
}
