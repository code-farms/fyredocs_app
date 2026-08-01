import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Fingerprint } from 'lucide-react-native';

import { canUseBiometrics, isAppLockEnabled, setAppLockEnabled } from '@/auth/AppLock';
import { useColors } from '@/theme/colors';
import { SettingsSwitchRow } from '@/components/settings/SettingsRow';

/** Biometric app-lock toggle. Guards on device capability before enabling. */
export const AppLockRow = () => {
  const [lockEnabled, setLockEnabled] = useState(false);
  const colors = useColors();

  useEffect(() => {
    isAppLockEnabled().then(setLockEnabled);
  }, []);

  const toggleLock = async (next: boolean) => {
    if (next && !(await canUseBiometrics())) {
      Alert.alert('Biometrics unavailable', 'Set up Face ID / Touch ID or a device passcode first.');
      return;
    }
    await setAppLockEnabled(next);
    setLockEnabled(next);
  };

  return (
    <SettingsSwitchRow
      icon={<Fingerprint size={20} color={colors.primary} />}
      label="App lock (biometric)"
      value={lockEnabled}
      onValueChange={(next) => void toggleLock(next)}
    />
  );
};
