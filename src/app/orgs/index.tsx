import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Building2, Check, ChevronRight, Plus, User } from 'lucide-react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { PromptModal } from '@/components/ui/PromptModal';
import { ApiOrg, useOrgMutations, useOrgs } from '@/hooks/useOrgs';
import { useActiveOrg } from '@/context/ActiveOrgContext';

export default function OrgsScreen() {
  const router = useRouter();
  const { data, isFetching, isLoading, refetch } = useOrgs();
  const { create } = useOrgMutations();
  const { activeOrgId, setActiveOrgId } = useActiveOrg();
  const [showPrompt, setShowPrompt] = useState(false);

  const renderItem = ({ item }: { item: ApiOrg }) => {
    const active = item.id === activeOrgId;
    return (
      <View className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3">
        <Pressable onPress={() => setActiveOrgId(active ? null : item.id)} className="mr-3">
          <View className={`h-6 w-6 items-center justify-center rounded-full border ${active ? 'border-primary bg-primary' : 'border-border'}`}>
            {active ? <Check size={14} color="#fff" /> : null}
          </View>
        </Pressable>
        <Building2 size={18} color="#C20FBD" />
        <Pressable className="ml-3 flex-1" onPress={() => router.push(`/orgs/${item.id}`)}>
          <Text className="font-medium text-foreground">{item.name}</Text>
          <Text className="text-xs capitalize text-muted-foreground">{item.role}</Text>
        </Pressable>
        <ChevronRight size={18} color="#94a3b8" />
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
            {!activeOrgId ? <Check size={14} color="#fff" /> : null}
          </View>
          <User size={18} color="#C20FBD" />
          <Text className="ml-3 flex-1 font-medium text-foreground">Personal</Text>
        </Pressable>
      </View>

      <FlatList
        data={data ?? []}
        keyExtractor={(o) => o.id}
        renderItem={renderItem}
        contentContainerClassName="px-4 pb-28"
        refreshControl={<RefreshControl refreshing={isFetching} onRefresh={() => refetch()} />}
        ListEmptyComponent={isLoading ? null : <EmptyState icon={Building2} title="No workspaces" subtitle="Create a team workspace to share documents." />}
      />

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
          create.mutate(name, { onError: (e) => Alert.alert('Failed', e instanceof Error ? e.message : 'Try again.') });
        }}
      />
    </View>
  );
}
