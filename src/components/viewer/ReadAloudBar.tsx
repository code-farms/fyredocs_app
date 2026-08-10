import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { AudioLines, Pause, Play, Square, X } from 'lucide-react-native';

import type { ReadAloudPosition, ReadAloudStatus } from '@/hooks/useReadAloud';
import type { Preferences } from '@/lib/preferences';
import { ttsRateValue } from '@/lib/preferences';
import { speechPauseSupported } from '@/lib/speech';
import { useColors, withAlpha } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import { VoicePickerSheet } from '@/components/settings/VoicePickerSheet';

/**
 * Read-aloud transport dock (Phase 13). Rendered OUTSIDE the viewer's
 * chrome conditional so scrolling never dismisses the controls. Rate and
 * voice here are session-local overrides seeded from prefs (the
 * brightness-tier pattern); the Settings hub owns the defaults. Honest
 * captions carry the platform truth: Android cannot pause the engine, so
 * resume re-speaks the current sentence, and the follow highlight is
 * page-level (no glyph rects until the Phase 12 oracle exists).
 */

type RateTier = Preferences['ttsRate'];

interface ReadAloudBarProps {
  docId: string;
  /** False when the document has no stored text → Extract-text CTA. */
  hasText: boolean;
  status: ReadAloudStatus;
  position: ReadAloudPosition;
  /** Sentence count of the page currently being read. */
  sentenceCount: number;
  rate: RateTier;
  onRateChange: (tier: RateTier) => void;
  voice: string;
  onVoiceChange: (identifier: string) => void;
  /** Start reading from the current viewer page. */
  onPlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onClose: () => void;
}

export const ReadAloudBar = ({
  docId,
  hasText,
  status,
  position,
  sentenceCount,
  rate,
  onRateChange,
  voice,
  onVoiceChange,
  onPlay,
  onPause,
  onResume,
  onStop,
  onClose,
}: ReadAloudBarProps) => {
  const colors = useColors();
  const router = useRouter();
  const [voicesOpen, setVoicesOpen] = useState(false);

  const openVoices = () => {
    // The sample utterance would silently kill an active read-aloud.
    if (status === 'speaking') onPause();
    setVoicesOpen(true);
  };

  return (
    <View
      className="absolute bottom-0 left-0 right-0 border-t px-3 pb-8 pt-2"
      style={{ backgroundColor: withAlpha(colors.background, 0.92), borderColor: colors.border }}>
      {hasText ? (
        <>
          <View className="flex-row items-center gap-1.5">
            {status === 'speaking' ? (
              <IconButton icon={Pause} label="Pause reading" onPress={onPause} color={colors.primary} />
            ) : (
              <IconButton
                icon={Play}
                label={status === 'paused' ? 'Resume reading' : 'Read this page aloud'}
                onPress={status === 'paused' ? onResume : onPlay}
                color={colors.primary}
              />
            )}
            <IconButton icon={Square} label="Stop reading" size="sm" onPress={onStop} disabled={status === 'idle'} />
            <Text variant="caption" tone="muted" className="flex-1" numberOfLines={1}>
              {status === 'idle'
                ? 'Read aloud'
                : `Page ${position.page + 1} · sentence ${Math.min(position.sentence + 1, sentenceCount)} / ${sentenceCount}`}
            </Text>
            <IconButton icon={AudioLines} label="Reading voice" size="sm" onPress={openVoices} />
            <IconButton icon={X} label="Close read aloud" size="sm" onPress={onClose} />
          </View>
          <View className="mt-1.5">
            <Segmented
              value={rate}
              onChange={onRateChange}
              options={[
                { label: '0.75×', value: '0.75' },
                { label: '1×', value: '1.0' },
                { label: '1.25×', value: '1.25' },
                { label: '1.5×', value: '1.5' },
              ]}
            />
          </View>
          <Text variant="caption" tone="muted" className="mt-1.5">
            {!speechPauseSupported && status === 'paused'
              ? 'Resume restarts the current sentence.'
              : 'Tap a page to read from there · Highlight is page-level'}
          </Text>
        </>
      ) : (
        <View className="flex-row items-center gap-2 py-1">
          <Text variant="caption" tone="muted" className="flex-1">
            No text yet — extract it once to read this document aloud.
          </Text>
          <Button
            title="Extract text"
            size="sm"
            variant="outline"
            onPress={() => router.push({ pathname: '/library/[id]', params: { id: docId, tab: 'text' } })}
          />
          <IconButton icon={X} label="Close read aloud" size="sm" onPress={onClose} />
        </View>
      )}

      <VoicePickerSheet
        visible={voicesOpen}
        onClose={() => setVoicesOpen(false)}
        selected={voice}
        onSelect={onVoiceChange}
        sampleRate={ttsRateValue(rate)}
      />
    </View>
  );
};
