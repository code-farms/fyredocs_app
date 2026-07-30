import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { getDocumentTools } from '@/config/tools';
import { getNavGroupMeta, toolNavName } from '@/config/navigation';
import { ToolIcon } from '@/components/ToolIcon';
import { Heading, Text } from '@/components/ui/Typography';
import { useColors, withAlpha } from '@/theme/colors';

/**
 * "Tools" chip row on the local document detail: every registry tool that
 * can run on this file type, opened with the document preloaded (?docId=).
 * Derived from the registry (getDocumentTools) — a new PDF tool appears
 * here without touching this file.
 */
export const DocumentTools = ({ docId, fileType }: { docId: string; fileType: string }) => {
  const router = useRouter();
  const colors = useColors();
  const tools = getDocumentTools(fileType);

  if (tools.length === 0) return null;

  return (
    <View className="mt-4">
      <Heading level="h2" className="mb-2">
        Tools
      </Heading>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {tools.map((tool) => {
          const accent = colors.category[getNavGroupMeta(tool.navGroup).categoryKey];
          return (
            <Pressable
              key={tool.id}
              onPress={() =>
                router.push({ pathname: '/tool/[toolId]', params: { toolId: tool.id, docId } })
              }
              accessibilityRole="button"
              accessibilityLabel={`Run ${toolNavName(tool)} on this document`}
              className="items-center rounded-2xl border border-border bg-card px-3 py-2.5 active:opacity-70"
              style={{ minWidth: 84 }}>
              <View
                className="h-9 w-9 items-center justify-center rounded-xl"
                style={{ backgroundColor: withAlpha(accent, 0.13) }}>
                <ToolIcon name={tool.icon} color={accent} size={18} />
              </View>
              <Text variant="caption" numberOfLines={1} className="mt-1.5 font-medium">
                {toolNavName(tool)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};
