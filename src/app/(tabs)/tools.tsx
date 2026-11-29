import { useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Search } from 'lucide-react-native';

import { getAllTools, getPopularTools } from '@/config/tools';
import { NAV_GROUPS, getToolsByNavGroup } from '@/config/navigation';
import { ToolCard } from '@/components/ToolCard';
import { ExamResizeCard } from '@/components/home/ExamResizeCard';
import { ScanCard } from '@/components/home/ScanCard';
import { useColors } from '@/theme/colors';

export default function ToolsScreen() {
  const colors = useColors();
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
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      <ScrollView contentContainerClassName="px-4 pb-10 pt-3">
        <Text maxFontSizeMultiplier={1.8} className="mb-3 text-2xl font-extrabold text-foreground">All tools</Text>

        <View className="mb-3 flex-row items-center gap-2">
          <View className="flex-1 flex-row items-center rounded-xl border border-border bg-card px-3">
            <Search size={18} color={colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search tools"
              placeholderTextColor={colors.mutedForeground}
              className="ml-2 h-11 flex-1 text-base text-foreground"
              autoCapitalize="none"
            />
          </View>
        </View>

        <View className="mb-5 gap-3">
          <ScanCard />
          <ExamResizeCard />
        </View>

        {results ? (
          <View>
            <Text maxFontSizeMultiplier={1.8} className="mb-2 text-sm font-medium text-muted-foreground">
              {results.length} result{results.length === 1 ? '' : 's'}
            </Text>
            {results.map((tool) => (
              <ToolCard key={tool.id} tool={tool} />
            ))}
          </View>
        ) : (
          <>
            <Text maxFontSizeMultiplier={1.8} className="mb-2 text-lg font-bold text-foreground">Popular</Text>
            {getPopularTools().map((tool) => (
              <ToolCard key={tool.id} tool={tool} />
            ))}

            {NAV_GROUPS.map((group) => {
              const tools = getToolsByNavGroup(group.id);
              if (tools.length === 0) return null;
              return (
                <View key={group.id} className="mt-4">
                  <View className="mb-2 flex-row items-center gap-2">
                    <View
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: colors.category[group.categoryKey] }}
                    />
                    <Text maxFontSizeMultiplier={1.8} className="text-lg font-bold text-foreground">{group.title}</Text>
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
    </SafeAreaView>
  );
}
