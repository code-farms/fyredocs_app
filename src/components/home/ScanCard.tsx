import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ScanLine } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

/**
 * The gradient scanner banner — the loudest in-content entry to the core
 * loop, shared by Home and the Tools tab (extracted from tools.tsx so the
 * two stay identical).
 */
export const ScanCard = () => {
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      onPress={() => router.push('/scanner')}
      accessibilityRole="button"
      accessibilityLabel="Scan a document"
      className="overflow-hidden rounded-2xl active:opacity-90">
      <LinearGradient
        colors={[colors.brand500, colors.brand700]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-white/20">
          <ScanLine size={22} color={colors.onBrand} />
        </View>
        <View className="ml-3 flex-1">
          <Text variant="body-lg" className="font-semibold text-white">
            Scan a document
          </Text>
          <Text className="text-white/80">Camera scanner with auto edge detection</Text>
        </View>
      </LinearGradient>
    </Pressable>
  );
};
