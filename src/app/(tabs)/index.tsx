import { useState } from 'react';
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell, Search } from 'lucide-react-native';

import { Hero } from '@/components/home/Hero';
import { QuickToolsGrid } from '@/components/home/QuickToolsGrid';
import { RecentDocuments } from '@/components/home/RecentDocuments';
import { ExamResizeCard } from '@/components/home/ExamResizeCard';
import { ScanCard } from '@/components/home/ScanCard';
import { TrustStrip } from '@/components/home/TrustStrip';
import { Heading } from '@/components/ui/Typography';
import { useAuth } from '@/auth/authContext';
import { useNotifications } from '@/hooks/useNotifications';
import { useColors } from '@/theme/colors';

// asset: Metro resolves require() for images at bundle time.
 
const logo = require('../../../assets/images/fyredocs-logo.png');

/**
 * Workspace Home — document-first: search, scan, recent documents, quick
 * tools. Marketing (compact hero + trust strip) renders for guests only;
 * signed-in users see their work, not the pitch. The full tool taxonomy
 * lives on the Tools tab.
 */
export default function HomeScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated, user } = useAuth();
  const notifications = useNotifications(isAuthenticated);
  const [q, setQ] = useState('');

  const firstName = user?.fullName?.split(' ')[0];
  const unread = (notifications.data?.unreadCount ?? 0) > 0;

  const submitSearch = () => {
    const query = q.trim();
    if (!query) return;
    setQ('');
    // Guests land on Files' sign-in gate, whose copy explains the library.
    router.push({ pathname: '/(tabs)/files', params: { q: query } });
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      {/* Header: greeting (signed-in) / logo (guest) + notification bell */}
      <View className="flex-row items-center justify-between px-5 pt-2">
        {isAuthenticated ? (
          <Heading level="h1" className="flex-1" numberOfLines={1}>
            {firstName ? `Hi, ${firstName}` : 'Welcome back'}
          </Heading>
        ) : (
          <Image source={logo} style={{ width: 132, height: 37, resizeMode: 'contain' }} />
        )}
        <Pressable
          onPress={() => (isAuthenticated ? router.push('/notifications') : router.push('/(auth)/sign-in'))}
          accessibilityRole="button"
          accessibilityLabel={unread ? 'Notifications, unread' : 'Notifications'}
          hitSlop={8}
          className="h-9 w-9 items-center justify-center rounded-full bg-muted active:opacity-70">
          <Bell size={18} color={colors.foreground} />
          {unread ? (
            <View className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-destructive" />
          ) : null}
        </Pressable>
      </View>

      <ScrollView contentContainerClassName="pb-10">
        {/* Search — hands off to Files with the query */}
        <View className="px-5 pt-3">
          <View className="flex-row items-center rounded-xl border border-border bg-card px-3">
            <Search size={18} color={colors.mutedForeground} />
            <TextInput
              value={q}
              onChangeText={setQ}
              onSubmitEditing={submitSearch}
              returnKeyType="search"
              placeholder="Search your files"
              placeholderTextColor={colors.mutedForeground}
              className="ml-2 h-11 flex-1 text-base text-foreground"
              autoCapitalize="none"
            />
          </View>
        </View>

        {!isAuthenticated ? <Hero compact /> : null}

        <View className="gap-5 px-5 pt-4">
          <ScanCard />
          <ExamResizeCard />
          <RecentDocuments />
          <QuickToolsGrid />
        </View>

        {!isAuthenticated ? <TrustStrip /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
