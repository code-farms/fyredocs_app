import { Image, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, ScanLine } from 'lucide-react-native';

import { Button } from '@/components/ui/Button';
import { useColors, withAlpha } from '@/theme/colors';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- static
// asset: Metro resolves require() for images at bundle time.
const logo = require('../../../assets/images/fyredocs-logo.png');

export const Hero = () => {
  const router = useRouter();
  const colors = useColors();

  return (
    <LinearGradient colors={[colors.background, colors.muted]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
      <View className="px-5 pb-8 pt-6">
        <Image source={logo} style={{ width: 168, height: 47, resizeMode: 'contain' }} />

        {/* Badge */}
        <View
          className="mt-6 flex-row items-center gap-2 self-start rounded-full px-3 py-1.5"
          style={{ backgroundColor: withAlpha(colors.brand500, 0.12) }}>
          <View className="h-2 w-2 rounded-full" style={{ backgroundColor: colors.primary }} />
          <Text className="text-sm font-medium text-primary">Free online PDF tools</Text>
        </View>

        {/* Headline */}
        <Text className="mt-4 text-4xl font-extrabold leading-tight text-foreground">
          Your documents,{'\n'}
          <Text style={{ color: colors.primary }}>simplified</Text>
        </Text>
        <Text className="mt-3 text-base leading-relaxed text-muted-foreground">
          Edit, convert, merge, compress — handle any PDF task in seconds. Nothing to install, and you
          don&apos;t even need an account to start.
        </Text>

        {/* CTAs */}
        <View className="mt-6 gap-3">
          <Button
            title="Explore all tools"
            variant="gradient"
            size="lg"
            icon={<ArrowRight size={18} color="#fff" />}
            onPress={() => router.push('/(tabs)/tools')}
          />
          <Button
            title="Scan a document"
            variant="outline"
            size="lg"
            icon={<ScanLine size={18} color={colors.primary} />}
            onPress={() => router.push('/scanner')}
          />
        </View>
      </View>
    </LinearGradient>
  );
};
