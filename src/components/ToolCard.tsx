import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';

import type { Href } from 'expo-router';

import { ToolDefinition } from '@/types';
import { getNavGroupMeta, toolHref } from '@/config/navigation';
import { ToolIcon } from '@/components/ToolIcon';
import { useColors, withAlpha } from '@/theme/colors';

export const ToolCard = ({ tool, compact = false }: { tool: ToolDefinition; compact?: boolean }) => {
  const router = useRouter();
  const colors = useColors();
  const accent = colors.category[getNavGroupMeta(tool.navGroup).categoryKey];

  return (
    <Pressable
      onPress={() => router.push(toolHref(tool) as Href)}
      accessibilityRole="button"
      accessibilityLabel={tool.navLabel ?? tool.name}
      testID={`tool-${tool.id}`}
      className="mb-3 flex-row items-center rounded-2xl border border-border bg-card p-4 active:opacity-70">
      <View
        className="h-11 w-11 items-center justify-center rounded-xl"
        style={{ backgroundColor: withAlpha(accent, 0.13) }}>
        <ToolIcon name={tool.icon} color={accent} />
      </View>
      <View className="ml-3 flex-1">
        <View className="flex-row items-center gap-2">
          <Text maxFontSizeMultiplier={1.8} className="text-base font-semibold text-foreground">{tool.navLabel ?? tool.name}</Text>
          {tool.popular ? (
            <View className="rounded-full bg-accent px-2 py-0.5">
              <Text maxFontSizeMultiplier={1.8} className="text-xs font-semibold text-accent-foreground">Popular</Text>
            </View>
          ) : null}
        </View>
        <Text maxFontSizeMultiplier={1.8} numberOfLines={compact ? 1 : 2} className="mt-0.5 text-sm text-muted-foreground">
          {tool.description}
        </Text>
      </View>
      <ArrowRight size={18} color={colors.mutedForeground} />
    </Pressable>
  );
};
