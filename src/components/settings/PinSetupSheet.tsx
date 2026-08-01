import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { setAppSecret, type AppSecretKind } from '@/lib/appLockStore';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';

/**
 * Set/change the app PIN or passcode (Phase 8): pick the kind, enter twice.
 * Verifying the CURRENT credential before this sheet opens is the caller's
 * job (settings row → requireUnlock) — by the time we're here, the user has
 * proven themselves.
 */
export const PinSetupSheet = ({
  visible,
  onClose,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  onSaved: (kind: AppSecretKind) => void;
}) => {
  const colors = useColors();
  const [kind, setKind] = useState<AppSecretKind>('pin');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState('');

  const valid =
    kind === 'pin' ? /^\d{4,6}$/.test(first) : first.length >= 6 && first.length <= 64;

  const save = async () => {
    if (!valid) {
      setError(kind === 'pin' ? 'PIN must be 4–6 digits.' : 'Passcode must be 6–64 characters.');
      return;
    }
    if (first !== second) {
      setError("Entries don't match.");
      return;
    }
    try {
      await setAppSecret(kind, first);
      toast.success(kind === 'pin' ? 'PIN set' : 'Passcode set');
      onSaved(kind);
    } catch {
      toast.error("Couldn't save — try again.");
    }
  };

  const inputClass =
    'rounded-xl border border-border bg-card px-4 py-3 text-center text-lg text-foreground';

  return (
    <BottomSheet visible={visible} onClose={onClose} title="App PIN / passcode">
      <Segmented
        value={kind}
        onChange={(v) => {
          setKind(v);
          setFirst('');
          setSecond('');
          setError('');
        }}
        options={[
          { label: 'PIN (4–6 digits)', value: 'pin' },
          { label: 'Passcode', value: 'password' },
        ]}
      />
      <View className="mt-4 gap-2">
        <TextInput
          value={first}
          onChangeText={setFirst}
          secureTextEntry
          keyboardType={kind === 'pin' ? 'number-pad' : 'default'}
          autoCapitalize="none"
          placeholder={kind === 'pin' ? 'New PIN' : 'New passcode'}
          placeholderTextColor={colors.mutedForeground}
          className={inputClass}
          accessibilityLabel="New code"
        />
        <TextInput
          value={second}
          onChangeText={setSecond}
          secureTextEntry
          keyboardType={kind === 'pin' ? 'number-pad' : 'default'}
          autoCapitalize="none"
          placeholder="Repeat to confirm"
          placeholderTextColor={colors.mutedForeground}
          className={inputClass}
          accessibilityLabel="Repeat code"
        />
      </View>
      {error ? (
        <Text variant="caption" className="mt-2 text-center" style={{ color: colors.destructive }}>
          {error}
        </Text>
      ) : null}
      <Text variant="caption" tone="muted" className="mt-3">
        Stored in this device&apos;s secure keystore. Unlocking works with this code or biometrics
        — whichever you have enabled.
      </Text>
      <View className="mt-4 pb-1">
        <Button title="Save" variant="gradient" disabled={!first || !second} onPress={() => void save()} />
      </View>
    </BottomSheet>
  );
};
