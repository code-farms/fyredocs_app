import '@/global.css';

import { useEffect, useState, type ReactNode } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
/**
 * Root layout. THE PROVIDER NESTING ORDER BELOW IS LOAD-BEARING — each level
 * depends on the ones outside it:
 *
 *   GestureHandlerRootView  must be outermost; gesture handling is broken for
 *                           anything mounted outside it
 *   SafeAreaProvider        insets must resolve before any screen lays out
 *   ThemeProvider           colours are read during the first render below
 *   QueryClientProvider     needed by every data hook, including AuthProvider's
 *   AuthProvider            owns the session; must sit above anything that reads it
 *   ActiveOrgProvider       scopes data to the selected workspace, needs the user
 *   SplashGate              holds the native splash until the session resolves, so
 *                           the app never flashes a signed-out UI to a signed-in
 *                           user
 *   AppLockGate             must be INSIDE auth (it gates an authenticated
 *                           session) but OUTSIDE the Stack, or a locked app would
 *                           still render the screen behind the lock
 *   Stack                   the routes themselves
 *
 * Reordering any pair here produces a bug that looks unrelated to layout: gestures
 * that do nothing, a theme flash, a lock screen with content visible behind it.
 * Guests are first-class — the app does not redirect an unauthenticated visitor
 * away, because every tool works without an account.
 */
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClientProvider } from '@tanstack/react-query';

import { queryClient } from '@/lib/queryClient';
import { AuthProvider, useAuth } from '@/auth/authContext';
import { ActiveOrgProvider } from '@/context/ActiveOrgContext';
import { PreferencesProvider } from '@/context/PreferencesContext';
import { useActivitySession } from '@/hooks/useActivitySession';
import { useActivitySync } from '@/hooks/useActivitySync';
import { useAutoBackup } from '@/hooks/useAutoBackup';
import { useCacheSweep } from '@/hooks/useCacheSweep';
import { loadFlags, refreshRemoteFlags } from '@/lib/flags';
import { AppLockGate } from '@/auth/AppLock';
import { ThemeProvider } from '@/theme/ThemeContext';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { ConfirmHost } from '@/components/ui/ConfirmSheet';
import { PdfOracleHost } from '@/lib/pdf/oracle/PdfOracleHost';
import { UnlockHost } from '@/components/settings/UnlockHost';
import { ToastHost } from '@/components/ui/Toast';
import { initLibrary } from '@/lib/library/init';
import { createBackendProvider } from '@/lib/ai/backendProvider';
import { registerAiProvider } from '@/lib/ai/provider';

// Local library: migrate + retention sweep, off the render path. Module
// scope (not an effect) so it runs exactly once per JS context.
initLibrary();

// AI (Phase 23): the ai-service proxy is the only provider — no key ever
// lives on the device. Registering it is what makes aiAvailable() true.
registerAiProvider(createBackendProvider());

// Keep the native splash up until the JS animated splash takes over.
SplashScreen.preventAutoHideAsync().catch(() => {});

const MIN_SPLASH_MS = 1400;

function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  // Foreground auto-backup (Phase 9) — no-op for guests / when off.
  useAutoBackup();
  // Secure-temp sweep on backgrounding (Phase 16); boot sweep is in initLibrary.
  useCacheSweep();
  // Activity session boundaries (>30s backgrounded → new session id).
  useActivitySession();
  // Server-bound activity outbox flush (foreground-only, signed-in only).
  useActivitySync();

  // Feature flags (Phase 10): hydrate the cache, then refresh from the
  // gateway — both fail-open, deferred a tick off the first render.
  useEffect(() => {
    const t = setTimeout(() => {
      void loadFlags().then(() => refreshRemoteFlags());
    }, 0);
    return () => clearTimeout(t);
  }, []);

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
      <Stack.Screen name="activity" options={{ headerShown: true, title: 'Activity' }} />
      <Stack.Screen name="orgs/index" options={{ headerShown: true, title: 'Workspaces' }} />
      <Stack.Screen name="orgs/[id]" options={{ headerShown: true, title: 'Workspace' }} />
      <Stack.Screen name="exports" options={{ headerShown: true, title: 'Exports' }} />
      <Stack.Screen name="exam-resize" options={{ headerShown: true, title: 'Exam photo & signature' }} />
      <Stack.Screen name="admin/index" options={{ headerShown: true, title: 'Analytics' }} />
      <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
      <Stack.Screen name="delete-account" options={{ headerShown: true, title: 'Delete account' }} />
      <Stack.Screen name="document/[id]" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="library/[id]" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="library/edit-text" options={{ headerShown: true, title: 'Edit text' }} />
      <Stack.Screen name="library/edit-pages" options={{ headerShown: true, title: 'Edit pages' }} />
      <Stack.Screen name="viewer" options={{ headerShown: false }} />
      <Stack.Screen name="ai/flashcards" options={{ headerShown: true, title: 'Flashcards' }} />
      <Stack.Screen name="annotate" options={{ headerShown: false }} />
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
          <PreferencesProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <ActiveOrgProvider>
                <SplashGate>
                  <AppLockGate>
                    <StatusBar style="auto" />
                    <RootNavigator />
                    {/* Feedback hosts live INSIDE AppLockGate on purpose:
                        toasts/confirms must never float over the lock screen. */}
                    <ToastHost />
                    <ConfirmHost />
                    <UnlockHost />
                    {/* pdf.js text oracle (Phases 9/12): renders null until
                        the first request, so the WebView process (30-60 MB)
                        exists only while text work is actually happening. */}
                    <PdfOracleHost />
                  </AppLockGate>
                </SplashGate>
              </ActiveOrgProvider>
            </AuthProvider>
          </QueryClientProvider>
          </PreferencesProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
