import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Lock } from 'lucide-react-native';

import { useColors } from '@/theme/colors';

/**
 * Biometric/PIN gate in front of the persisted (cookie-jar) session. This does
 * NOT store tokens — it just prevents someone with the unlocked phone from
 * opening the app. The user opts in via Profile → "App lock".
 */

const ENABLED_KEY = 'fyredocs.appLock.enabled';

export const isAppLockEnabled = () =>
  AsyncStorage.getItem(ENABLED_KEY).then((v) => v === 'true');

export const setAppLockEnabled = (enabled: boolean) =>
  AsyncStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');

export const canUseBiometrics = async (): Promise<boolean> => {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  return hasHardware && enrolled;
};

export const AppLockGate = ({ children }: { children: ReactNode }) => {
  const colors = useColors();
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(false);

  const authenticate = useCallback(async () => {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock FyreDocs',
      fallbackLabel: 'Use passcode',
    });
    if (result.success) setLocked(false);
  }, []);

  useEffect(() => {
    isAppLockEnabled().then((on) => {
      setEnabled(on);
      setLocked(on);
      setReady(true);
      if (on) void authenticate();
    });
  }, [authenticate]);

  // Re-lock when the app goes to background (if enabled).
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') setLocked(true);
    });
    return () => sub.remove();
  }, [enabled]);

  if (!ready) return null;

  if (enabled && locked) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <View className="h-16 w-16 items-center justify-center rounded-2xl bg-muted">
          <Lock size={28} color={colors.primary} />
        </View>
        <Text className="mt-6 text-xl font-semibold text-foreground">FyreDocs is locked</Text>
        <Text className="mt-2 text-center text-muted-foreground">
          Authenticate to continue.
        </Text>
        <Pressable
          onPress={authenticate}
          className="mt-8 rounded-xl bg-primary px-6 py-3 active:opacity-80">
          <Text className="font-semibold text-primary-foreground">Unlock</Text>
        </Pressable>
      </View>
    );
  }

  return <>{children}</>;
};
