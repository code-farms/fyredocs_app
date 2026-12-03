import { Text, View } from 'react-native';
import { RefreshCw, Server, Timer, UserX } from 'lucide-react-native';

import { Card } from '@/components/ui/Card';
import { useColors } from '@/theme/colors';
import { GUEST_RETENTION_MINUTES } from '@/config/planLimits';

const ITEMS = [
  { icon: UserX, title: 'No account needed', body: 'Use every tool as a guest — no sign-up.' },
  {
    icon: Timer,
    title: 'Auto-delete',
    body: `Removed automatically: ${GUEST_RETENTION_MINUTES} minutes after processing for guests, on your plan's schedule when signed in.`,
  },
  { icon: Server, title: 'Encrypted transfer', body: 'Everything is sent over HTTPS.' },
  { icon: RefreshCw, title: 'Fast & reliable', body: 'Convert, merge, compress in seconds.' },
];

export const TrustStrip = () => {
  const colors = useColors();
  return (
    <View className="px-5 py-4">
      <Text maxFontSizeMultiplier={1.8} className="mb-3 text-lg font-bold text-foreground">Private by design</Text>
      <View className="flex-row flex-wrap justify-between">
        {ITEMS.map((item) => (
          <Card key={item.title} className="mb-3 w-[48%]">
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-accent">
              <item.icon size={18} color={colors.primary} />
            </View>
            <Text maxFontSizeMultiplier={1.8} className="mt-2 font-semibold text-foreground">{item.title}</Text>
            <Text maxFontSizeMultiplier={1.8} className="mt-0.5 text-xs text-muted-foreground">{item.body}</Text>
          </Card>
        ))}
      </View>
    </View>
  );
};
