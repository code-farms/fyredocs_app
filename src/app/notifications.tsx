import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BellRing, Lock } from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { ApiNotification, useNotificationMutations, useNotifications } from '@/hooks/useNotifications';
import { useAuth } from '@/auth/authContext';
import { formatRelative } from '@/lib/format';

export default function NotificationsScreen() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { data, isFetching, isLoading, refetch } = useNotifications(isAuthenticated);
  const { markRead, markAllRead } = useNotificationMutations();

  if (!isAuthenticated) {
    return (
      <Screen edges={[]} className="justify-center">
        <EmptyState
          icon={Lock}
          title="Sign in for notifications"
          subtitle="Get notified when your jobs finish and when teammates share documents."
          action={<Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />}
        />
      </Screen>
    );
  }

  const notifications = data?.notifications ?? [];
  const unread = data?.unreadCount ?? 0;

  const renderItem = ({ item }: { item: ApiNotification }) => {
    const isUnread = !item.readAt;
    return (
      <Pressable
        onPress={() => isUnread && markRead.mutate(item.id)}
        accessibilityRole="button"
        // Unread state rides in the label — the dot is a bare View.
        accessibilityLabel={`${isUnread ? 'Unread. ' : ''}${item.title}${item.body ? `. ${item.body}` : ''}`}
        className={`mb-2 rounded-xl border p-3 ${isUnread ? 'border-primary/40 bg-primary/5' : 'border-border bg-card'}`}>
        <View className="flex-row items-center">
          {isUnread ? <View className="mr-2 h-2 w-2 rounded-full bg-primary" /> : null}
          <Text className="flex-1 font-semibold text-foreground">{item.title}</Text>
          <Text className="text-xs text-muted-foreground">{formatRelative(item.createdAt)}</Text>
        </View>
        {item.body ? <Text className="mt-1 text-sm text-muted-foreground">{item.body}</Text> : null}
      </Pressable>
    );
  };

  return (
    <Screen edges={[]}>
      {unread > 0 ? (
        <View className="flex-row items-center justify-between px-4 pt-3">
          <Text className="text-sm text-muted-foreground">{unread} unread</Text>
          <Pressable onPress={() => markAllRead.mutate()} accessibilityRole="button">
            <Text className="text-sm font-semibold text-primary">Mark all read</Text>
          </Pressable>
        </View>
      ) : null}
      <FlatList
        data={notifications}
        keyExtractor={(n) => n.id}
        renderItem={renderItem}
        contentContainerClassName="px-4 pt-3 pb-24"
        refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => refetch()} />}
        ListEmptyComponent={isLoading ? null : <EmptyState icon={BellRing} title="No notifications" subtitle="You're all caught up." />}
      />
    </Screen>
  );
}
