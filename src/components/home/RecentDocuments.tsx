import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText } from 'lucide-react-native';

import { useRecentDocuments } from '@/hooks/useLibrary';
import { openDocument } from '@/lib/openDocument';
import { formatRelative } from '@/lib/format';
import { useColors } from '@/theme/colors';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * Recent documents strip on the workspace Home — reads the LOCAL library
 * (opened-or-created, newest first), so it works for guests and offline.
 * Cloud-only documents live in Files › Cloud; anything saved or downloaded
 * to the device shows up here.
 */
export const RecentDocuments = () => {
  const router = useRouter();
  const colors = useColors();
  const docs = useRecentDocuments(10);

  const documents = docs.data ?? [];

  return (
    <View>
      <View className="mb-2 flex-row items-center justify-between">
        <Heading level="h2">Recent documents</Heading>
        <Pressable onPress={() => router.push('/(tabs)/files')} hitSlop={8} accessibilityRole="button">
          <Text className="font-medium text-primary">See all</Text>
        </Pressable>
      </View>

      {docs.isLoading ? (
        <View className="flex-row gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-32 rounded-2xl" />
          ))}
        </View>
      ) : documents.length === 0 ? (
        <Card>
          <Text tone="muted">Your scans and results land here.</Text>
        </Card>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3">
          {documents.map((doc) => (
            <Pressable
              key={doc.id}
              onPress={() => openDocument(router, doc)}
              accessibilityRole="button"
              accessibilityLabel={
                doc.lastReadPage !== null && doc.lastReadPage > 0
                  ? `${doc.name}, continue reading at page ${doc.lastReadPage + 1}`
                  : doc.name
              }
              className="w-32 rounded-2xl border border-border bg-card p-3 active:opacity-70">
              <View className="h-14 w-14 items-center justify-center rounded-xl bg-muted">
                <FileText size={24} color={colors.primary} />
              </View>
              <Text variant="body-sm" numberOfLines={1} className="mt-2 font-medium">
                {doc.name}
              </Text>
              {doc.lastReadPage !== null && doc.lastReadPage > 0 ? (
                <Text variant="caption" numberOfLines={1} style={{ color: colors.primary }}>
                  Continue · page {doc.lastReadPage + 1}
                </Text>
              ) : (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {formatRelative(new Date(doc.lastOpenedAt ?? doc.createdAt))}
                </Text>
              )}
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
};
