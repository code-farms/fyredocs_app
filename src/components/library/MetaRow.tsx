import { View } from 'react-native';

import { Text } from '@/components/ui/Typography';

/** Label/value row for document metadata cards — shared by both detail screens. */
export const MetaRow = ({ label, value, last = false }: { label: string; value: string; last?: boolean }) => (
  <View className={`flex-row items-center justify-between py-3 ${last ? '' : 'border-b border-border'}`}>
    <Text tone="muted">{label}</Text>
    <Text className="ml-4 flex-1 text-right" numberOfLines={1}>
      {value}
    </Text>
  </View>
);
