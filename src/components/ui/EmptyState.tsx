import { Text, View } from 'react-native';
import { Inbox, type LucideIcon } from 'lucide-react-native';

export const EmptyState = ({
  icon: Icon = Inbox,
  title,
  subtitle,
}: {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
}) => (
  <View className="items-center justify-center px-8 py-16">
    <View className="h-14 w-14 items-center justify-center rounded-2xl bg-muted">
      <Icon size={26} color="#94a3b8" />
    </View>
    <Text className="mt-4 text-center text-base font-semibold text-foreground">{title}</Text>
    {subtitle ? <Text className="mt-1 text-center text-muted-foreground">{subtitle}</Text> : null}
  </View>
);
