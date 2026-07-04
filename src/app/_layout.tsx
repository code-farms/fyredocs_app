import '@/global.css';

import { useEffect, useState, type ReactNode } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClientProvider } from '@tanstack/react-query';

import { queryClient } from '@/lib/queryClient';
import { AuthProvider, useAuth } from '@/auth/authContext';
import { ActiveOrgProvider } from '@/context/ActiveOrgContext';
import { AppLockGate } from '@/auth/AppLock';
import { ThemeProvider } from '@/theme/ThemeContext';
import { AnimatedSplash } from '@/components/AnimatedSplash';

// Keep the native splash up until the JS animated splash takes over.
SplashScreen.preventAutoHideAsync().catch(() => {});

const MIN_SPLASH_MS = 1400;

function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    // Guest-first: never force sign-in. Only bounce a user OUT of the auth
    // group once they've successfully signed in.
    if (isAuthenticated && segments[0] === '(auth)') {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, segments, router]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="tool/[toolId]" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="scanner" options={{ headerShown: false }} />
      <Stack.Screen name="notifications" options={{ headerShown: true, title: 'Notifications' }} />
      <Stack.Screen name="orgs/index" options={{ headerShown: true, title: 'Workspaces' }} />
      <Stack.Screen name="orgs/[id]" options={{ headerShown: true, title: 'Workspace' }} />
      <Stack.Screen name="exports" options={{ headerShown: true, title: 'Exports' }} />
      <Stack.Screen name="admin/index" options={{ headerShown: true, title: 'Analytics' }} />
    </Stack>
  );
}

/**
 * Renders the app while holding the animated splash overlay on top until the
 * session check has resolved AND a minimum on-screen time has elapsed (so the
 * animation always plays). Then the overlay animates out and unmounts.
 */
function SplashGate({ children }: { children: ReactNode }) {
  const { isLoading } = useAuth();
  const [minElapsed, setMinElapsed] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    // Hand off from the native splash to our JS overlay on the first frame.
    SplashScreen.hideAsync().catch(() => {});
    const t = setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    return () => clearTimeout(t);
  }, []);

  const ready = !isLoading && minElapsed;

  return (
    <>
      {children}
      {showSplash ? <AnimatedSplash finish={ready} onExited={() => setShowSplash(false)} /> : null}
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <ActiveOrgProvider>
                <SplashGate>
                  <AppLockGate>
                    <StatusBar style="auto" />
                    <RootNavigator />
                  </AppLockGate>
                </SplashGate>
              </ActiveOrgProvider>
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
