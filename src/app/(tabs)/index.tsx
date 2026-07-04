import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScanLine, Search } from 'lucide-react-native';

import { getAllTools, getPopularTools } from '@/config/tools';
import { NAV_GROUPS, getToolsByNavGroup } from '@/config/navigation';
import { ToolCard } from '@/components/ToolCard';

export default function ToolsScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return getAllTools().filter((t) => {
      const haystack = [t.name, t.navLabel, t.description, ...(t.keywords ?? [])].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [query]);

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-10 pt-3">
      <View className="mb-3 flex-row items-center gap-2">
        <View className="flex-1 flex-row items-center rounded-xl border border-border bg-card px-3">
          <Search size={18} color="#94a3b8" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search tools"
            placeholderTextColor="#94a3b8"
            className="ml-2 h-11 flex-1 text-base text-foreground"
            autoCapitalize="none"
          />
        </View>
        <Pressable
          onPress={() => router.push('/scanner')}
          className="h-11 w-11 items-center justify-center rounded-xl bg-primary active:opacity-80">
          <ScanLine size={20} color="#fff" />
        </Pressable>
      </View>

      <Pressable
        onPress={() => router.push('/scanner')}
        className="mb-4 flex-row items-center rounded-2xl bg-primary p-4 active:opacity-90">
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-white/20">
          <ScanLine size={22} color="#fff" />
        </View>
        <View className="ml-3 flex-1">
          <Text className="text-base font-semibold text-primary-foreground">Scan a document</Text>
          <Text className="text-sm text-primary-foreground/80">
            Camera scanner with auto edge detection
          </Text>
        </View>
      </Pressable>

      {results ? (
        <View>
          <Text className="mb-2 text-sm font-medium text-muted-foreground">
            {results.length} result{results.length === 1 ? '' : 's'}
          </Text>
          {results.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </View>
      ) : (
        <>
          <Text className="mb-2 text-lg font-bold text-foreground">Popular</Text>
          {getPopularTools().map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}

          {NAV_GROUPS.map((group) => {
            const tools = getToolsByNavGroup(group.id);
            if (tools.length === 0) return null;
            return (
              <View key={group.id} className="mt-4">
                <View className="mb-2 flex-row items-center gap-2">
                  <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: group.color }} />
                  <Text className="text-lg font-bold text-foreground">{group.title}</Text>
                </View>
                {tools.map((tool) => (
                  <ToolCard key={tool.id} tool={tool} />
                ))}
              </View>
            );
          })}
        </>
      )}
    </ScrollView>
  );
}
