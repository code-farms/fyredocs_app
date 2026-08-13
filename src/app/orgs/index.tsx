import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Building2, Check, ChevronRight, User } from 'lucide-react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { PromptModal } from '@/components/ui/PromptModal';
import { ApiOrg, useOrgMutations, useOrgs } from '@/hooks/useOrgs';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';

export default function OrgsScreen() {
  const router = useRouter();
  const colors = useColors();
  const { data, isFetching, isLoading, isError, refetch } = useOrgs();
  const { create } = useOrgMutations();
  const { activeOrgId, setActiveOrgId } = useActiveOrg();
  const [showPrompt, setShowPrompt] = useState(false);

  const renderItem = ({ item }: { item: ApiOrg }) => {
    const active = item.id === activeOrgId;
    return (
      <View className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
        <Pressable
          onPress={() => setActiveOrgId(active ? null : item.id)}
          accessibilityRole="button"
          accessibilityLabel={active ? `Deactivate ${item.name}` : `Switch to ${item.name}`}
          className="mr-3">
          <View className={`h-6 w-6 items-center justify-center rounded-full border ${active ? 'border-primary bg-primary' : 'border-border'}`}>
            {active ? <Check size={14} color={colors.primaryForeground} /> : null}
          </View>
        </Pressable>
        <Building2 size={18} color={colors.primary} />
        <Pressable
          className="ml-3 flex-1"
          onPress={() => router.push(`/orgs/${item.id}`)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.name}, your role: ${item.role}`}>
          <Text className="font-medium text-foreground">{item.name}</Text>
          <Text className="text-xs capitalize text-muted-foreground">{item.role}</Text>
        </Pressable>
        <ChevronRight size={18} color={colors.mutedForeground} />
      </View>
    );
  };

  return (
    <View className="flex-1 bg-background">
      <View className="px-4 pt-4">
        <Pressable
          onPress={() => setActiveOrgId(null)}
          className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
          <View className={`mr-3 h-6 w-6 items-center justify-center rounded-full border ${!activeOrgId ? 'border-primary bg-primary' : 'border-border'}`}>
            {!activeOrgId ? <Check size={14} color={colors.primaryForeground} /> : null}
          </View>
          <User size={18} color={colors.primary} />
          <Text className="ml-3 flex-1 font-medium text-foreground">Personal</Text>
        </Pressable>
      </View>

      {isError ? (
        <ErrorState
          title="Couldn't load your workspaces"
          message="Check your connection and try again."
          onRetry={() => void refetch()}
        />
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(o) => o.id}
          renderItem={renderItem}
          contentContainerClassName="px-4 pb-28"
          refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => refetch()} />}
          ListEmptyComponent={
            isLoading ? (
              <ListSkeleton rows={4} />
            ) : (
              <EmptyState icon={Building2} title="No workspaces" subtitle="Create a team workspace to share documents." />
            )
          }
        />
      )}

      <View className="absolute inset-x-0 bottom-0 border-t border-border bg-background px-4 pb-8 pt-3">
        <Button title="New workspace" onPress={() => setShowPrompt(true)} />
      </View>

      <PromptModal
        visible={showPrompt}
        title="New workspace"
        placeholder="Workspace name"
        confirmLabel="Create"
        onCancel={() => setShowPrompt(false)}
        onConfirm={(name) => {
          setShowPrompt(false);
          create.mutate(name, {
            onSuccess: () => toast.success('Workspace created'),
            onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't create the workspace"),
          });
        }}
      />
    </View>
  );
}
