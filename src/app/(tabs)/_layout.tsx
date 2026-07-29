/**
 * Bottom tab bar. TAB ORDER IS DECLARATION ORDER — the Tabs.Screen sequence below
 * is exactly what the user sees left to right, so reordering these JSX elements
 * moves the tabs. There is no separate order prop.
 *
 * The center slot is the raised Scan button (the product's core loop), backed
 * by a dummy route whose press is fully intercepted — both by the custom
 * tabBarButton (which pushes /scanner itself) and by the tabPress listener
 * (belt-and-suspenders for non-touch activation like screen readers).
 */
import { Tabs, useRouter } from 'expo-router';
import { FolderOpen, Home, LayoutGrid, User } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { ScanTabButton } from '@/components/navigation/ScanTabButton';

export default function TabsLayout() {
  const colors = useColors();
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Home color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="files"
        options={{ title: 'Files', tabBarIcon: ({ color, size }) => <FolderOpen color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="scan"
        options={{ title: 'Scan', tabBarButton: () => <ScanTabButton /> }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/scanner');
          },
        }}
      />
      <Tabs.Screen
        name="tools"
        options={{ title: 'Tools', tabBarIcon: ({ color, size }) => <LayoutGrid color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ color, size }) => <User color={color} size={size} /> }}
      />
    </Tabs>
  );
}
