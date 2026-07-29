import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';

import { getPopularTools } from '@/config/tools';
import { getNavGroupMeta, toolHref, toolNavName } from '@/config/navigation';
import { ToolIcon } from '@/components/ToolIcon';
import { useColors, withAlpha } from '@/theme/colors';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * 3×2 grid of the most-used tools on the workspace Home — quick access
 * without the full taxonomy (which lives on the Tools tab).
 */
export const QuickToolsGrid = () => {
  const router = useRouter();
  const colors = useColors();
  const tools = getPopularTools().slice(0, 6);

  return (
    <View>
      <View className="mb-2 flex-row items-center justify-between">
        <Heading level="h2">Quick tools</Heading>
        <Pressable onPress={() => router.push('/(tabs)/tools')} hitSlop={8}>
          <Text className="font-medium text-primary">All tools</Text>
        </Pressable>
      </View>
      <View className="flex-row flex-wrap justify-between gap-y-3">
        {tools.map((tool) => {
          const accent = colors.category[getNavGroupMeta(tool.navGroup).categoryKey];
          return (
            <Pressable
              key={tool.id}
              onPress={() => router.push(toolHref(tool) as Href)}
              accessibilityRole="button"
              accessibilityLabel={toolNavName(tool)}
              className="w-[31%] items-center rounded-2xl border border-border bg-card px-2 py-3.5 active:opacity-70">
              <View
                className="h-11 w-11 items-center justify-center rounded-xl"
                style={{ backgroundColor: withAlpha(accent, 0.13) }}>
                <ToolIcon name={tool.icon} color={accent} />
              </View>
              <Text variant="caption" numberOfLines={1} className="mt-2 font-medium">
                {toolNavName(tool)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};
