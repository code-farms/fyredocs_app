import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check, FileDown, RotateCcw, X } from 'lucide-react-native';

import { useLocalDocument } from '@/hooks/useLibrary';
import { answer, currentCard, deckDone, nextRound, roundDone, startDeck, type DeckState } from '@/lib/ai/flashcardDeck';
import { takePendingDeck } from '@/lib/ai/flashcardSession';
import { flashcardsToMarkdown, parseFlashcards, type Flashcard } from '@/lib/ai/parse';
import { readTextFile } from '@/lib/library/files';
import { saveTextToLibrary } from '@/lib/library/importers';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Heading, Text } from '@/components/ui/Typography';

/**
 * Minimal flashcard review (Phase 23 §2): tap to flip, mark Know / Again,
 * then re-review the "again" pile until every card is known. Opens either a
 * just-generated deck (handed over in memory) or a saved one by `docId`.
 * The flip is an instant swap, not a 3D animation: it reads the same with
 * reduced motion and to a screen reader, which announces the new face.
 */
export default function FlashcardsScreen() {
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { docId } = useLocalSearchParams<{ docId?: string }>();
  const saved = useLocalDocument(docId ?? '');

  const [deck, setDeck] = useState<{ title: string; cards: Flashcard[]; fromLibrary: boolean } | null>(() => {
    if (docId) return null;
    const pending = takePendingDeck();
    return pending ? { ...pending, fromLibrary: false } : null;
  });
  const [loadFailed, setLoadFailed] = useState(false);
  const [state, setState] = useState<DeckState | null>(() => (deck ? startDeck(deck.cards) : null));
  const [flipped, setFlipped] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!docId || !saved.data || deck) return;
    let cancelled = false;
    readTextFile(saved.data.filePath)
      .then((md) => {
        if (cancelled) return;
        const cards = parseFlashcards(md);
        setDeck({ title: saved.data!.name, cards, fromLibrary: true });
        setState(startDeck(cards));
      })
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [docId, saved.data, deck]);

  const header = <Stack.Screen options={{ title: 'Flashcards' }} />;

  if (loadFailed || (deck && deck.cards.length === 0) || (!docId && !deck)) {
    return (
      <>
        {header}
        <EmptyState title="No flashcards to review" subtitle="Generate a deck from a document's AI tab." />
      </>
    );
  }
  if (!deck || !state) {
    return (
      <>
        {header}
        <View className="flex-1 bg-background px-4 pt-4">
          <Skeleton className="h-64 w-full rounded-2xl" />
        </View>
      </>
    );
  }

  const idx = currentCard(state);
  const card = idx !== null ? deck.cards[idx] : null;

  const mark = (known: boolean) => {
    setFlipped(false);
    setState((s) => (s ? answer(s, known) : s));
  };

  const saveDeck = async () => {
    setSaving(true);
    try {
      const doc = await saveTextToLibrary(`${deck.title} — Flashcards`, flashcardsToMarkdown(deck.title, deck.cards));
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      setDeck({ ...deck, fromLibrary: true });
      toast.success('Deck saved to your library');
      router.setParams({ docId: doc.id });
    } catch {
      toast.error("Couldn't save the deck.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {header}
      <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
        <Heading level="h2" numberOfLines={2}>
          {deck.title}
        </Heading>
        <Text variant="caption" tone="muted" className="mb-4 mt-1">
          {card
            ? `Card ${state.pos + 1} of ${state.round.length}${state.roundNumber > 1 ? ` · review round ${state.roundNumber}` : ''}`
            : `${state.knownTotal} of ${deck.cards.length} known`}
        </Text>

        {card ? (
          <>
            <Pressable
              onPress={() => setFlipped((f) => !f)}
              accessibilityRole="button"
              accessibilityLabel={flipped ? `Answer: ${card.back}` : `Question: ${card.front}`}
              accessibilityHint={flipped ? 'Shows the question' : 'Shows the answer'}
              className="active:opacity-80">
              <Card className="min-h-64 justify-center">
                <Text variant="overline" tone="muted" className="mb-3 text-center">
                  {flipped ? 'Answer' : 'Question'}
                </Text>
                <Text variant="body-lg" className="text-center">
                  {flipped ? card.back : card.front}
                </Text>
                {!flipped ? (
                  <Text variant="caption" tone="subtle" className="mt-4 text-center">
                    Tap to show the answer
                  </Text>
                ) : null}
              </Card>
            </Pressable>
            <View className="mt-4 flex-row gap-3">
              <View className="flex-1">
                <Button
                  title="Again"
                  variant="outline"
                  icon={<X size={16} color={colors.primary} />}
                  onPress={() => mark(false)}
                />
              </View>
              <View className="flex-1">
                <Button title="Know it" icon={<Check size={16} color={colors.primaryForeground} />} onPress={() => mark(true)} />
              </View>
            </View>
          </>
        ) : (
          <Card>
            <Text className="font-semibold">
              {deckDone(state) ? 'All cards known — nice work.' : `${state.again.length} to review again`}
            </Text>
            <View className="mt-3 gap-2">
              {roundDone(state) && !deckDone(state) ? (
                <Button
                  title={`Review ${state.again.length} again`}
                  icon={<RotateCcw size={16} color={colors.primaryForeground} />}
                  onPress={() => setState((s) => (s ? nextRound(s) : s))}
                />
              ) : (
                <Button title="Start over" variant="outline" onPress={() => setState(startDeck(deck.cards))} />
              )}
            </View>
          </Card>
        )}

        {!deck.fromLibrary ? (
          <View className="mt-4">
            <Button
              title="Save deck to library"
              variant="ghost"
              loading={saving}
              icon={<FileDown size={16} color={colors.primary} />}
              onPress={() => void saveDeck()}
            />
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}
