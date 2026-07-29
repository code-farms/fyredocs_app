import { View } from 'react-native';
import { AlertTriangle, type LucideIcon } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * Failure twin of EmptyState. Screens render this when a query errors —
 * a silent empty list and a failed request must not look identical (the old
 * APIs swallowed errors into []; as call sites migrate they un-swallow and
 * land here with a retry).
 */

interface ErrorStateProps {
  icon?: LucideIcon;
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export const ErrorState = ({
  icon: Icon = AlertTriangle,
  title = 'Something went wrong',
  message,
  onRetry,
}: ErrorStateProps) => {
  const colors = useColors();
  return (
    <View className="flex-1 items-center justify-center px-8 py-16">
      <View className="h-16 w-16 items-center justify-center rounded-2xl bg-destructive-subtle">
        <Icon size={28} color={colors.destructiveSubtleForeground} />
      </View>
      <Heading level="h3" className="mt-4 text-center">
        {title}
      </Heading>
      {message ? (
        <Text tone="muted" className="mt-1 max-w-xs text-center">
          {message}
        </Text>
      ) : null}
      {onRetry ? (
        <View className="mt-5 w-full max-w-xs">
          <Button title="Try again" variant="outline" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
};
