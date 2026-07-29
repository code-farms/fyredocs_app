import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import { Fingerprint } from 'lucide-react-native';

import { canUseBiometrics, isAppLockEnabled, setAppLockEnabled } from '@/auth/AppLock';
import { useColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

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
    <View className="flex-row items-center py-3.5">
      <Fingerprint size={20} color={colors.primary} />
      <Text variant="body-lg" className="ml-3 flex-1">
        App lock (biometric)
      </Text>
      <Switch value={lockEnabled} onValueChange={toggleLock} />
    </View>
  );
};
