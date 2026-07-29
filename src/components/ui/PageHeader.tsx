import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Heading, Text } from '@/components/ui/Typography';

/**
 * Standard screen title row: title (+ optional subtitle) with an optional
 * right-side action slot. Screens use this instead of each hand-rolling its
 * own `text-2xl font-extrabold` heading + trailing button arrangement.
 */

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Trailing slot — typically an IconButton or a small Button. */
  right?: ReactNode;
  className?: string;
}

export const PageHeader = ({ title, subtitle, right, className = '' }: PageHeaderProps) => (
  <View className={`mb-4 ${className}`}>
    <View className="flex-row items-center justify-between gap-3">
      <Heading level="h1" numberOfLines={1} className="flex-1">
        {title}
      </Heading>
      {right}
    </View>
    {subtitle ? (
      <Text variant="body-sm" tone="muted" className="mt-0.5">
        {subtitle}
      </Text>
    ) : null}
  </View>
);
