import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { Copy, Wand2 } from 'lucide-react-native';

import { useAiOp } from '@/hooks/useAiOp';
import { buildAiRequest } from '@/lib/ai/request';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';

/**
 * Rewrite / simplify a passage (Phase 23 §2). The passage is pasted (or
 * prefilled from a page): text selection doesn't exist yet, so this is the
 * honest way to point at "this bit". Sent WITHOUT the document — a passage
 * stands alone, and sending the whole document as context would cost far
 * more than the rewrite.
 */
export const RewriteSheet = ({
  visible,
  onClose,
  initialText = '',
}: {
  visible: boolean;
  onClose: () => void;
  initialText?: string;
}) => {
  const colors = useColors();
  const ai = useAiOp();
  const [passage, setPassage] = useState(initialText);
  const running = ai.state.status === 'running';

  const close = () => {
    ai.reset();
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={close} title="Simplify text" maxHeightFraction={0.9}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <TextInput
            value={passage}
            onChangeText={setPassage}
            placeholder="Paste a passage to rewrite in plain language…"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Passage to simplify"
            multiline
            maxLength={20000}
            editable={!running}
            className="max-h-48 min-h-24 rounded-xl border border-input bg-card px-3 py-2.5 text-base text-foreground"
            style={{ textAlignVertical: 'top' }}
            maxFontSizeMultiplier={1.8}
          />
          <View className="mt-3">
            <Button
              title={running ? 'Simplifying…' : 'Simplify'}
              loading={running}
              disabled={!passage.trim()}
              icon={<Wand2 size={16} color={colors.primaryForeground} />}
              onPress={() => void ai.run(buildAiRequest('rewrite', [], { passage }))}
            />
          </View>
          {ai.state.text ? (
            <View className="mt-3 rounded-2xl bg-muted px-3 py-2" accessibilityLiveRegion="polite">
              <Text selectable>{ai.state.text}</Text>
            </View>
          ) : null}
          {ai.state.status === 'error' ? (
            <Text className="mt-3" style={{ color: colors.destructive }}>
              {ai.state.error}
            </Text>
          ) : null}
          {ai.state.status === 'done' && ai.state.text && clipboardAvailable ? (
            <View className="mt-3 items-start pb-2">
              <Button
                title="Copy"
                variant="outline"
                size="sm"
                icon={<Copy size={14} color={colors.primary} />}
                onPress={() =>
                  void copyToClipboard(ai.state.text).then(
                    () => toast.success('Copied to clipboard'),
                    () => toast.error("Couldn't copy the text."),
                  )
                }
              />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </BottomSheet>
  );
};
