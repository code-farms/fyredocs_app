import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell } from 'lucide-react-native';

import { getPopularTools } from '@/config/tools';
import { NAV_GROUPS, getToolsByNavGroup } from '@/config/navigation';
import { ToolCard } from '@/components/ToolCard';
import { Hero } from '@/components/home/Hero';
import { TrustStrip } from '@/components/home/TrustStrip';
import { useAuth } from '@/auth/authContext';
import { useColors } from '@/theme/colors';

export default function HomeScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      {/* Top bar: notifications bell (sign-in gated) */}
      <View className="flex-row items-center justify-end px-5 pt-2">
        <Pressable
          onPress={() => (isAuthenticated ? router.push('/notifications') : router.push('/(auth)/sign-in'))}
          hitSlop={8}
          className="h-9 w-9 items-center justify-center rounded-full bg-muted active:opacity-70">
          <Bell size={18} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView contentContainerClassName="pb-10">
        <Hero />

        {/* Popular tools */}
        <View className="px-5 pt-4">
          <Text className="mb-2 text-lg font-bold text-foreground">Popular tools</Text>
          {getPopularTools().map((tool) => (
            <ToolCard key={tool.id} tool={tool} compact />
          ))}
        </View>

        {/* Category sections */}
        {NAV_GROUPS.map((group) => {
          const tools = getToolsByNavGroup(group.id).slice(0, 4);
          if (tools.length === 0) return null;
          return (
            <View key={group.id} className="px-5 pt-4">
              <View className="mb-2 flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <View
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: colors.category[group.categoryKey] }}
                  />
                  <Text className="text-lg font-bold text-foreground">{group.title}</Text>
                </View>
                <Pressable onPress={() => router.push('/(tabs)/tools')}>
                  <Text className="text-sm font-medium text-primary">See all</Text>
                </Pressable>
              </View>
              {tools.map((tool) => (
                <ToolCard key={tool.id} tool={tool} compact />
              ))}
            </View>
          );
        })}

        <TrustStrip />
      </ScrollView>
    </SafeAreaView>
  );
}
