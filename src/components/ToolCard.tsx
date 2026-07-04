import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { ToolDefinition } from '@/types';
import { getNavGroupMeta } from '@/config/navigation';
import { ToolIcon } from '@/components/ToolIcon';

export const ToolCard = ({ tool }: { tool: ToolDefinition }) => {
  const router = useRouter();
  const accent = getNavGroupMeta(tool.navGroup).color;

  return (
    <Pressable
      // scan-to-pdf opens the camera scanner flow instead of the generic
      // pick-a-file tool screen.
      onPress={() => router.push(tool.id === 'scan-to-pdf' ? '/scanner' : `/tool/${tool.id}`)}
      className="mb-3 flex-row items-center rounded-2xl border border-border bg-card p-4 active:opacity-70">
      <View
        className="h-11 w-11 items-center justify-center rounded-xl"
        style={{ backgroundColor: `${accent}1A` }}>
        <ToolIcon name={tool.icon} color={accent} />
      </View>
      <View className="ml-3 flex-1">
        <Text className="text-base font-semibold text-foreground">{tool.navLabel ?? tool.name}</Text>
        <Text numberOfLines={1} className="text-sm text-muted-foreground">
          {tool.description}
        </Text>
      </View>
    </Pressable>
  );
};
