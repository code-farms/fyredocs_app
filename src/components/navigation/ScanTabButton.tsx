import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ScanLine } from 'lucide-react-native';

import { HUD, useColors } from '@/theme/colors';

/**
 * The raised scan button occupying the tab bar's center slot. Scanning is
 * the product's core loop, so it gets the strongest persistent affordance in
 * the app — always one tap away, from every tab.
 *
 * It fills the slot of a dummy route (src/app/(tabs)/scan.tsx) but never
 * forwards the navigation press: it pushes the /scanner stack directly, so
 * the dummy tab can never become the focused tab.
 */
export const ScanTabButton = () => {
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Scan a document"
      onPress={() => router.push('/scanner')}
      className="flex-1 items-center"
      hitSlop={8}>
      <View
        // Raised above the bar; brand shadow matches Button's gradient variant.
        style={{
          marginTop: -18,
          shadowColor: colors.brand600,
          shadowOpacity: 0.35,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        }}>
        <LinearGradient
          colors={[colors.brand500, colors.brand700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <ScanLine size={24} color={HUD.white} />
        </LinearGradient>
      </View>
    </Pressable>
  );
};
