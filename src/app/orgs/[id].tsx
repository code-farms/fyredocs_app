import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Users } from 'lucide-react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { PromptModal } from '@/components/ui/PromptModal';
import { ApiMember, OrgRole, useMembers, useOrgMutations, useOrgs } from '@/hooks/useOrgs';
import { canManageMembers } from '@/api/orgsApi';

const ROLES: OrgRole[] = ['owner', 'admin', 'editor', 'viewer'];

export default function OrgDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orgId = String(id);
  const orgs = useOrgs();
  const members = useMembers(orgId);
  const mut = useOrgMutations(orgId);
  const [showAdd, setShowAdd] = useState(false);

  const org = orgs.data?.find((o) => o.id === orgId);
  const manageable = org ? canManageMembers(org.role) : false;

  const cycleRole = (m: ApiMember) => {
    if (!manageable) return;
    const options = ROLES.map((r) => ({
      text: r === m.role ? `${r} ✓` : r,
      onPress: () => mut.updateRole.mutate({ userId: m.userId, role: r }),
    }));
    Alert.alert('Change role', undefined, [
      ...options,
      { text: 'Remove member', style: 'destructive' as const, onPress: () => mut.removeMember.mutate(m.userId) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const renderItem = ({ item }: { item: ApiMember }) => (
    <Pressable
      onPress={() => cycleRole(item)}
      accessibilityRole="button"
      accessibilityLabel={`Change role for ${item.userId}, currently ${item.role}`}
      className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
      <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
        <Text className="font-semibold text-foreground">{item.userId.charAt(0).toUpperCase()}</Text>
      </View>
      <View className="ml-3 flex-1">
        <Text numberOfLines={1} className="font-medium text-foreground">
          {item.userId}
        </Text>
        <Text className="text-xs capitalize text-muted-foreground">{item.role}</Text>
      </View>
    </Pressable>
  );

  return (
    <View className="flex-1 bg-background">
      <View className="px-4 pt-4">
        <Text className="text-xl font-bold text-foreground">{org?.name ?? 'Workspace'}</Text>
        <Text className="text-sm text-muted-foreground">{members.data?.length ?? 0} members</Text>
      </View>

      <FlatList
        data={members.data ?? []}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        contentContainerClassName="px-4 pt-4 pb-28"
        refreshControl={<RefreshControl refreshing={members.isFetching} onRefresh={() => members.refetch()} />}
        ListEmptyComponent={members.isLoading ? null : <EmptyState icon={Users} title="No members yet" />}
      />

      {manageable ? (
        <View className="absolute inset-x-0 bottom-0 border-t border-border bg-background px-4 pb-8 pt-3">
          <Button title="Add member" onPress={() => setShowAdd(true)} />
        </View>
      ) : null}

      <PromptModal
        visible={showAdd}
        title="Add member"
        placeholder="User ID or email"
        confirmLabel="Add as editor"
        onCancel={() => setShowAdd(false)}
        onConfirm={(userId) => {
          setShowAdd(false);
          mut.addMember.mutate(
            { userId, role: 'editor' },
            { onError: (e) => Alert.alert('Failed', e instanceof Error ? e.message : 'Try again.') }
          );
        }}
      />
    </View>
  );
}
