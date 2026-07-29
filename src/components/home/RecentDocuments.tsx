import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText } from 'lucide-react-native';

import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useDocuments } from '@/hooks/useDocuments';
import { formatRelative } from '@/lib/format';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * Recent documents strip for the workspace Home. NOTE: Phase 3 re-points
 * this at the local-first library (and adds favorites/pins); guests then see
 * their on-device scans here instead of a sign-in card.
 */
export const RecentDocuments = () => {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const { activeOrgId } = useActiveOrg();

  const docs = useDocuments({ limit: 10, orgId: activeOrgId ?? undefined }, isAuthenticated);

  if (!isAuthenticated) {
    return (
      <Card className="flex-row items-center justify-between gap-3">
        <Text tone="muted" className="flex-1">
          Sign in to keep your scans and results in one place.
        </Text>
        <Button
          title="Sign in"
          size="sm"
          variant="outline"
          fullWidth={false}
          onPress={() => router.push('/(auth)/sign-in')}
        />
      </Card>
    );
  }

  const documents = docs.data?.documents ?? [];

  return (
    <View>
      <View className="mb-2 flex-row items-center justify-between">
        <Heading level="h2">Recent documents</Heading>
        <Pressable onPress={() => router.push('/(tabs)/files')} hitSlop={8}>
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
              onPress={() => router.push({ pathname: '/document/[id]', params: { id: doc.id } })}
              className="w-32 rounded-2xl border border-border bg-card p-3 active:opacity-70">
              <View className="h-14 w-14 items-center justify-center rounded-xl bg-muted">
                <FileText size={24} color={colors.primary} />
              </View>
              <Text variant="body-sm" numberOfLines={1} className="mt-2 font-medium">
                {doc.name}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {formatRelative(doc.uploadedAt ?? doc.createdAt)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
};
