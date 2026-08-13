import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { AlertCircle, Loader } from 'lucide-react-native';

import { ScanPage } from '@/context/ScanSessionContext';
import { HUD } from '@/theme/colors';

/** Bottom thumbnail strip on the capture screen. */
export const PageTray = ({
  pages,
  onPressPage,
}: {
  pages: ScanPage[];
  onPressPage?: (page: ScanPage) => void;
}) => {
  if (pages.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 px-3"
      className="max-h-20">
      {pages.map((page, i) => (
        <Pressable
          key={page.id}
          onPress={() => onPressPage?.(page)}
          accessibilityRole="button"
          // Upload state rides in the label — the overlay icons are pixels.
          accessibilityLabel={`Captured page ${i + 1}${
            page.uploadStatus === 'failed'
              ? ', upload failed'
              : page.uploadStatus === 'uploading' || page.uploadStatus === 'pending'
                ? ', uploading'
                : ''
          }`}
          className="active:opacity-70">
          <View className="h-16 w-12 overflow-hidden rounded-md border border-white/40 bg-black/40">
            <Image source={{ uri: page.uri }} className="h-full w-full" resizeMode="cover" />
            {page.uploadStatus === 'uploading' || page.uploadStatus === 'pending' ? (
              <View className="absolute inset-0 items-center justify-center bg-black/30">
                <Loader size={14} color={HUD.white} />
              </View>
            ) : null}
            {page.uploadStatus === 'failed' ? (
              <View className="absolute inset-0 items-center justify-center bg-black/50">
                <AlertCircle size={14} color={HUD.danger} />
              </View>
            ) : null}
          </View>
          <Text className="mt-0.5 text-center text-xs text-white/80">{i + 1}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
};
