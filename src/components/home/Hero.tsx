import { Image, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, ScanLine } from 'lucide-react-native';

import { Button } from '@/components/ui/Button';
import { useColors, withAlpha } from '@/theme/colors';

// asset: Metro resolves require() for images at bundle time.
 
const logo = require('../../../assets/images/fyredocs-logo.png');

/**
 * Marketing hero. `compact` (the workspace Home's guest variant) drops the
 * CTA buttons — the tab bar's scan FAB and the ScanCard own those actions —
 * and tightens spacing/type so documents stay above the fold.
 */
export const Hero = ({ compact = false }: { compact?: boolean }) => {
  const router = useRouter();
  const colors = useColors();

  return (
    <LinearGradient colors={[colors.background, colors.muted]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
      <View className={compact ? 'px-5 pb-5 pt-4' : 'px-5 pb-8 pt-6'}>
        {!compact ? <Image source={logo} style={{ width: 168, height: 47, resizeMode: 'contain' }} /> : null}

        {/* Badge */}
        <View
          className={`flex-row items-center gap-2 self-start rounded-full px-3 py-1.5 ${compact ? '' : 'mt-6'}`}
          style={{ backgroundColor: withAlpha(colors.brand500, 0.12) }}>
          <View className="h-2 w-2 rounded-full" style={{ backgroundColor: colors.primary }} />
          <Text maxFontSizeMultiplier={1.8} className="text-sm font-medium text-primary">Free online PDF tools</Text>
        </View>

        {/* Headline */}
        <Text maxFontSizeMultiplier={1.8}
          className={`mt-4 font-extrabold leading-tight text-foreground ${compact ? 'text-2xl' : 'text-4xl'}`}>
          Your documents,{' '}
          <Text maxFontSizeMultiplier={1.8} style={{ color: colors.primary }}>simplified</Text>
        </Text>
        <Text maxFontSizeMultiplier={1.8} className={`mt-2 leading-relaxed text-muted-foreground ${compact ? 'text-sm' : 'mt-3 text-base'}`}>
          Edit, convert, merge, compress — handle any PDF task in seconds. Nothing to install, and you
          don&apos;t even need an account to start.
        </Text>

        {/* CTAs — full hero only; compact relies on the scan FAB + ScanCard. */}
        {!compact ? (
          <View className="mt-6 gap-3">
            <Button
              title="Explore all tools"
              variant="gradient"
              size="lg"
              icon={<ArrowRight size={18} color={colors.onBrand} />}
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
        ) : null}
      </View>
    </LinearGradient>
  );
};
