import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { RotateCcw, Send, Square } from 'lucide-react-native';

import { useAiOp } from '@/hooks/useAiOp';
import type { AiPage, AiTurn } from '@/lib/ai/provider';
import { AiRequestError, buildAiRequest, trimHistory } from '@/lib/ai/request';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';
import { CitedText } from '@/components/ai/CitedText';

/**
 * Multi-turn "Ask about this document" (Phase 23 §2). History lives in
 * memory only — a conversation is a reading aid, not a record, so nothing
 * about it is persisted on the device. Each turn sends the prior turns
 * trimmed to the server's limits; the backend adapter swaps the pages for
 * the cached docRef after the first turn, so follow-ups don't re-upload the
 * document. Only completed exchanges join the history: a failed or stopped
 * answer never becomes context for the next question.
 */
export const AskChat = ({
  pages,
  pageCount,
  onCite,
}: {
  pages: AiPage[];
  pageCount: number;
  onCite?: (pageIndex: number) => void;
}) => {
  const colors = useColors();
  const ai = useAiOp();
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);

  const running = ai.state.status === 'running';

  const ask = async (question: string) => {
    let request;
    try {
      request = buildAiRequest('ask', pages, { question, history: trimHistory(turns) });
    } catch (err) {
      toast.error(err instanceof AiRequestError ? err.message : "Couldn't ask that.");
      return;
    }
    setPending(question);
    setDraft('');
    const result = await ai.run(request);
    if (result.status === 'done' && result.text.trim()) {
      setTurns((prev) => [...prev, { role: 'user', text: question }, { role: 'assistant', text: result.text }]);
      setPending(null);
      ai.reset();
    }
  };

  const send = () => {
    const q = draft.trim();
    if (q && !running) void ask(q);
  };

  return (
    <View>
      {turns.length === 0 && !pending ? (
        <Text variant="body-sm" tone="muted">
          Ask anything about this document — answers cite the pages they come from.
        </Text>
      ) : null}

      {turns.map((t, i) =>
        t.role === 'user' ? (
          <View key={i} className="mt-3 self-end rounded-2xl bg-primary px-3 py-2" style={{ maxWidth: '85%' }}>
            <Text className="text-primary-foreground">{t.text}</Text>
          </View>
        ) : (
          <View key={i} className="mt-2 rounded-2xl bg-muted px-3 py-2">
            <CitedText text={t.text} pageCount={pageCount} onCite={onCite} />
          </View>
        ),
      )}

      {pending ? (
        <>
          <View className="mt-3 self-end rounded-2xl bg-primary px-3 py-2" style={{ maxWidth: '85%' }}>
            <Text className="text-primary-foreground">{pending}</Text>
          </View>
          <View className="mt-2 rounded-2xl bg-muted px-3 py-2" accessibilityLiveRegion="polite">
            {ai.state.text ? (
              <CitedText text={ai.state.text} pageCount={pageCount} />
            ) : running ? (
              <Text tone="muted">Thinking…</Text>
            ) : null}
            {ai.state.status === 'error' ? (
              <Text className="mt-1" style={{ color: colors.destructive }}>
                {ai.state.error}
              </Text>
            ) : null}
          </View>
          {!running ? (
            <View className="mt-2 flex-row gap-2">
              <Button
                title="Try again"
                variant="outline"
                size="sm"
                icon={<RotateCcw size={14} color={colors.primary} />}
                onPress={() => void ask(pending)}
              />
              <Button
                title="Discard"
                variant="ghost"
                size="sm"
                onPress={() => {
                  setPending(null);
                  ai.reset();
                }}
              />
            </View>
          ) : null}
        </>
      ) : null}

      <View className="mt-3 flex-row items-end gap-2">
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Ask a question…"
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel="Question about this document"
          multiline
          maxLength={2000}
          editable={!running}
          onSubmitEditing={send}
          className="max-h-32 min-h-11 flex-1 rounded-xl border border-input bg-card px-3 py-2.5 text-base text-foreground"
          maxFontSizeMultiplier={1.8}
        />
        {running ? (
          <IconButton icon={Square} label="Stop answering" onPress={ai.stop} />
        ) : (
          <IconButton icon={Send} label="Send question" color={colors.primary} onPress={send} disabled={!draft.trim()} />
        )}
      </View>
      {turns.length > 0 && !running ? (
        <View className="mt-2 items-start">
          <Button
            title="New conversation"
            variant="ghost"
            size="sm"
            onPress={() => {
              setTurns([]);
              setPending(null);
              ai.reset();
            }}
          />
        </View>
      ) : null}
    </View>
  );
};
