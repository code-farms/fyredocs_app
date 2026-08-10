import { useEffect, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { getVoices, speak, stopSpeaking, type SpeechVoice } from '@/lib/speech';
import { useColors, withAlpha } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Text } from '@/components/ui/Typography';

/**
 * Voice list for read-aloud (Phase 13) — shared by the viewer's TTS bar and
 * the Settings default. Tapping a voice speaks a short sample, so choosing
 * never requires leaving the sheet. Callers pause any active read-aloud
 * BEFORE opening (the sample would silently kill its utterance otherwise).
 */

interface VoicePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Selected voice identifier; '' = system default. */
  selected: string;
  onSelect: (identifier: string) => void;
  /** Engine rate for the spoken sample. */
  sampleRate: number;
}

export const VoicePickerSheet = ({
  visible,
  onClose,
  selected,
  onSelect,
  sampleRate,
}: VoicePickerSheetProps) => {
  const colors = useColors();
  const [voices, setVoices] = useState<SpeechVoice[] | null>(null);

  useEffect(() => {
    if (!visible || voices !== null) return;
    let cancelled = false;
    void getVoices().then((v) => {
      if (!cancelled) setVoices(v);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, voices]);

  // The sheet closes with speech possibly still sampling — cut it off.
  useEffect(() => {
    if (!visible) stopSpeaking();
  }, [visible]);

  const choose = (identifier: string) => {
    onSelect(identifier);
    stopSpeaking();
    speak('This is how I sound.', { voice: identifier || undefined, rate: sampleRate });
  };

  const row = (identifier: string, name: string, caption: string | undefined, last: boolean) => {
    const active = selected === identifier;
    return (
      <Pressable
        onPress={() => choose(identifier)}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`Voice ${name}`}
        className={`rounded-lg px-3 py-2.5 ${last ? '' : 'mb-1'}`}
        style={{ backgroundColor: active ? withAlpha(colors.primary, 0.12) : 'transparent' }}>
        <Text variant="body-sm" className={active ? 'font-semibold' : undefined}>
          {name}
        </Text>
        {caption ? (
          <Text variant="caption" tone="muted">
            {caption}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Reading voice">
      {voices === null ? (
        <Text variant="caption" tone="muted" className="pb-4">
          Loading voices…
        </Text>
      ) : (
        <FlatList
          data={voices}
          keyExtractor={(v) => v.identifier}
          style={{ maxHeight: 420 }}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={row('', 'System default', undefined, voices.length === 0)}
          ListEmptyComponent={
            <Text variant="caption" tone="muted" className="px-3 pb-4">
              No additional voices on this device.
            </Text>
          }
          renderItem={({ item, index }) =>
            row(item.identifier, item.name, item.language, index === voices.length - 1)
          }
        />
      )}
      <View className="pb-2" />
    </BottomSheet>
  );
};
