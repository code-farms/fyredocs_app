import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { GraduationCap } from 'lucide-react-native';

import { isFlashcardsMarkdown } from '@/lib/ai/parse';
import { readTextFile } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';

/** A saved flashcard deck is a plain .txt library document tagged with the
 *  deck marker; this offers "Review" on its detail screen. Only .txt files
 *  are read (and only their marker line matters), so other documents never
 *  pay for it. Works offline — reviewing needs no AI. */
export const FlashcardDeckLink = ({ doc }: { doc: Pick<LocalDocument, 'id' | 'fileType' | 'filePath'> }) => {
  const router = useRouter();
  const colors = useColors();
  const isTxt = doc.fileType === 'txt';
  const deck = useQuery({
    queryKey: ['library', 'deck', doc.id],
    queryFn: async () => isFlashcardsMarkdown(await readTextFile(doc.filePath)),
    enabled: isTxt,
    staleTime: Infinity,
  });
  if (!isTxt || !deck.data) return null;
  return (
    <View className="mt-3">
      <Button
        title="Review flashcards"
        variant="gradient"
        icon={<GraduationCap size={16} color={colors.onBrand} />}
        onPress={() => router.push({ pathname: '/ai/flashcards', params: { docId: doc.id } })}
      />
    </View>
  );
};
