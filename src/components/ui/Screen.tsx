import { type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const Screen = ({
  children,
  className = '',
  edges = ['top'],
}: {
  children: ReactNode;
  className?: string;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}) => (
  <SafeAreaView edges={edges} className="flex-1 bg-background">
    <View className={`flex-1 ${className}`}>{children}</View>
  </SafeAreaView>
);
