import { View, type ViewProps } from 'react-native';

export const Card = ({ className = '', ...props }: ViewProps & { className?: string }) => (
  <View className={`rounded-2xl border border-border bg-card p-4 ${className}`} {...props} />
);
