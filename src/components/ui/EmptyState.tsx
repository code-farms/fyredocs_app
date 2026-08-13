import { Text, View } from 'react-native';
import { Inbox, type LucideIcon } from 'lucide-react-native';

import { useColors } from '@/theme/colors';

export const EmptyState = ({
  icon: Icon = Inbox,
  title,
  subtitle,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) => {
  const colors = useColors();
  return (
    <View className="items-center justify-center px-8 py-16">
      <View className="h-16 w-16 items-center justify-center rounded-2xl bg-muted">
        <Icon size={28} color={colors.mutedForeground} />
      </View>
      <Text maxFontSizeMultiplier={1.8} className="mt-4 text-center text-lg font-semibold text-foreground">{title}</Text>
      {subtitle ? <Text maxFontSizeMultiplier={1.8} className="mt-1 text-center text-muted-foreground">{subtitle}</Text> : null}
      {action ? <View className="mt-5 w-full max-w-xs">{action}</View> : null}
    </View>
  );
};
