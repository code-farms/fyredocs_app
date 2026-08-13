import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, Text, TextInput, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Lock } from 'lucide-react-native';

import { getLockState, verifyAppSecret, type AppSecretKind } from '@/lib/appLockStore';
import { useColors } from '@/theme/colors';

/**
 * Biometric/PIN gate in front of the persisted (cookie-jar) session. This does
 * NOT store tokens — it just prevents someone with the unlocked phone from
 * opening the app. Two independent factors, either unlocks (Phase 8):
 * biometric (opt-in toggle, AsyncStorage flag) and a PIN/passcode (SecureStore
 * via appLockStore, with time-boxed lockout — the lock can never brick the
 * app permanently). The gate engages when EITHER is enabled.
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

/** Biometric prompt as a boolean — shared by the gate and requireUnlock. */
export const biometricPrompt = async (reason: string): Promise<boolean> => {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      fallbackLabel: 'Use passcode',
    });
    return result.success;
  } catch {
    return false;
  }
};

/** The PIN/passcode input half of the lock screen; also reused by
 *  requireUnlock's sheet (locked folders, credential changes). */
export const SecretInput = ({
  kind,
  onVerified,
  autoFocus = true,
}: {
  kind: AppSecretKind;
  onVerified: () => void;
  autoFocus?: boolean;
}) => {
  const colors = useColors();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [lockedUntil, setLockedUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);

  // Lockout countdown (1s) — remaining lives in state so render stays pure.
  useEffect(() => {
    const update = () => setRemaining(Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000)));
    // First tick deferred per the set-state-in-effect rule.
    const t0 = setTimeout(update, 0);
    const t = setInterval(update, 1000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [lockedUntil]);

  const submit = async () => {
    if (!value) return;
    const result = await verifyAppSecret(value);
    setValue('');
    if (result.ok) {
      setError('');
      onVerified();
      return;
    }
    if (result.reason === 'lockout' || (result.reason === 'wrong' && result.lockedUntil > Date.now())) {
      setLockedUntil(result.lockedUntil);
      setError('Too many attempts.');
    } else {
      setError(kind === 'pin' ? 'Wrong PIN.' : 'Wrong passcode.');
    }
  };

  return (
    <View className="w-full max-w-xs">
      <TextInput
        value={value}
        onChangeText={setValue}
        onSubmitEditing={() => void submit()}
        secureTextEntry
        autoFocus={autoFocus}
        editable={remaining === 0}
        keyboardType={kind === 'pin' ? 'number-pad' : 'default'}
        autoCapitalize="none"
        placeholder={kind === 'pin' ? 'Enter PIN' : 'Enter passcode'}
        placeholderTextColor={colors.mutedForeground}
        className="rounded-xl border border-border bg-card px-4 py-3 text-center text-lg text-foreground"
        accessibilityLabel={kind === 'pin' ? 'PIN input' : 'Passcode input'}
      />
      {remaining > 0 ? (
        <Text maxFontSizeMultiplier={1.8} className="mt-2 text-center text-sm text-muted-foreground">
          Try again in {remaining}s
        </Text>
      ) : error ? (
        <Text maxFontSizeMultiplier={1.8} className="mt-2 text-center text-sm" style={{ color: colors.destructive }}>
          {error}
        </Text>
      ) : null}
      <Pressable
        onPress={() => void submit()}
        disabled={remaining > 0 || !value}
        accessibilityRole="button"
        className="mt-3 rounded-xl bg-primary px-6 py-3 active:opacity-80"
        style={{ opacity: remaining > 0 || !value ? 0.5 : 1 }}>
        <Text maxFontSizeMultiplier={1.8} className="text-center font-semibold text-primary-foreground">Unlock</Text>
      </Pressable>
    </View>
  );
};

export const AppLockGate = ({ children }: { children: ReactNode }) => {
  const colors = useColors();
  const [biometricOn, setBiometricOn] = useState(false);
  const [secretKind, setSecretKind] = useState<AppSecretKind | null>(null);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(false);
  const promptedRef = useRef(false);

  const enabled = biometricOn || secretKind !== null;

  const tryBiometric = useCallback(async () => {
    if (await biometricPrompt('Unlock FyreDocs')) setLocked(false);
  }, []);

  useEffect(() => {
    void (async () => {
      const [bio, state] = await Promise.all([isAppLockEnabled(), getLockState()]);
      setBiometricOn(bio);
      setSecretKind(state.kind);
      const shouldLock = bio || state.kind !== null;
      setLocked(shouldLock);
      setReady(true);
      if (shouldLock && bio && !promptedRef.current) {
        promptedRef.current = true;
        void tryBiometric();
      }
    })();
  }, [tryBiometric]);

  // Re-lock when the app goes to background (if enabled). Secret kind is
  // re-read so a PIN set this session engages without a restart.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background') return;
      void (async () => {
        const [bio, lockState] = await Promise.all([isAppLockEnabled(), getLockState()]);
        setBiometricOn(bio);
        setSecretKind(lockState.kind);
        if (bio || lockState.kind !== null) setLocked(true);
      })();
    });
    return () => sub.remove();
  }, []);

  if (!ready) return null;

  if (enabled && locked) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <View className="h-16 w-16 items-center justify-center rounded-2xl bg-muted">
          <Lock size={28} color={colors.primary} />
        </View>
        <Text maxFontSizeMultiplier={1.8} className="mt-6 text-xl font-semibold text-foreground">FyreDocs is locked</Text>
        <Text maxFontSizeMultiplier={1.8} className="mb-6 mt-2 text-center text-muted-foreground">
          {secretKind
            ? biometricOn
              ? 'Use biometrics or enter your code.'
              : 'Enter your code to continue.'
            : 'Authenticate to continue.'}
        </Text>
        {secretKind ? (
          <SecretInput kind={secretKind} onVerified={() => setLocked(false)} autoFocus={!biometricOn} />
        ) : null}
        {biometricOn ? (
          <Pressable
            onPress={() => void tryBiometric()}
            accessibilityRole="button"
            className={`rounded-xl px-6 py-3 active:opacity-80 ${secretKind ? 'mt-3' : 'bg-primary'}`}>
            <Text maxFontSizeMultiplier={1.8}
              className={
                secretKind ? 'font-semibold text-primary' : 'font-semibold text-primary-foreground'
              }>
              {secretKind ? 'Use biometrics' : 'Unlock'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return <>{children}</>;
};
