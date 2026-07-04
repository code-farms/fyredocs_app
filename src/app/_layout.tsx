import '@/global.css';

import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClientProvider } from '@tanstack/react-query';

import { queryClient } from '@/lib/queryClient';
import { AuthProvider, useAuth } from '@/auth/authContext';
import { ActiveOrgProvider } from '@/context/ActiveOrgContext';
import { AppLockGate } from '@/auth/AppLock';

function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    const inAuthGroup = segments[0] === '(auth)';
    if (!isAuthenticated && !inAuthGroup) {
      router.replace('/(auth)/sign-in');
    } else if (isAuthenticated && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color="#6366f1" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="tool/[toolId]" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="scanner" options={{ headerShown: false }} />
      <Stack.Screen name="orgs/index" options={{ headerShown: true, title: 'Workspaces' }} />
      <Stack.Screen name="orgs/[id]" options={{ headerShown: true, title: 'Workspace' }} />
      <Stack.Screen name="exports" options={{ headerShown: true, title: 'Exports' }} />
      <Stack.Screen name="admin/index" options={{ headerShown: true, title: 'Analytics' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ActiveOrgProvider>
              <AppLockGate>
                <StatusBar style="auto" />
                <RootNavigator />
              </AppLockGate>
            </ActiveOrgProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
