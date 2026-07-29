import { View } from 'react-native';

import { useThemePreference } from '@/theme/ThemeContext';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';

/** Theme preference control (light / dark / system), persisted app-wide. */
export const ThemeRow = () => {
  const { preference, setPreference } = useThemePreference();
  return (
    <View className="py-3.5">
      <Text variant="body-lg" className="mb-2">
        Appearance
      </Text>
      <Segmented
        value={preference}
        onChange={setPreference}
        options={[
          { label: 'Light', value: 'light' },
          { label: 'Dark', value: 'dark' },
          { label: 'System', value: 'system' },
        ]}
      />
    </View>
  );
};
