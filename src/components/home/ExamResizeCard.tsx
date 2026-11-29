import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, IdCard } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

/** Entry to the exam photo/signature resizer, shown under ScanCard on Home and Tools. */
export const ExamResizeCard = () => {
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      onPress={() => router.push('/exam-resize')}
      accessibilityRole="button"
      accessibilityLabel="Resize exam photo and signature"
      className="flex-row items-center rounded-2xl border border-border bg-card p-4 active:opacity-90">
      <View className="h-11 w-11 items-center justify-center rounded-xl bg-muted">
        <IdCard size={22} color={colors.primary} />
      </View>
      <View className="ml-3 flex-1">
        <Text variant="body-lg" className="font-semibold">
          Exam photo & signature
        </Text>
        <Text tone="muted">Exact KB for SSC, UPSC, IBPS, NEET, JEE</Text>
      </View>
      <ChevronRight size={18} color={colors.mutedForeground} />
    </Pressable>
  );
};
