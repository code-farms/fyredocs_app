import { Pressable, View } from 'react-native';
import { FileType2, Layers } from 'lucide-react-native';

import { useColors, withAlpha } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Text } from '@/components/ui/Typography';

/**
 * Save-mode picker (Phase 15). The captions are load-bearing honesty: the
 * two modes make opposite promises. Annotate keeps the original content
 * stream (text layer, searchability, later editability) by writing real
 * /Annot objects; Flatten bakes pixels and is the ONLY correct choice when
 * blur/redact are present — their entire point is that the original pixels
 * don't survive into the copy.
 */

export type SaveMode = 'annotate' | 'flatten';

interface SaveModeSheetProps {
  visible: boolean;
  onClose: () => void;
  onPick: (mode: SaveMode) => void;
  /** Why annotate-mode is unavailable, or null when it's allowed. */
  annotateBlocked: string | null;
  /** Sticky notes render as tappable comment icons in annotate mode. */
  hasNotes: boolean;
}

export const SaveModeSheet = ({ visible, onClose, onPick, annotateBlocked, hasNotes }: SaveModeSheetProps) => {
  const colors = useColors();

  const card = (opts: {
    title: string;
    caption: string;
    icon: typeof Layers;
    disabled?: boolean;
    disabledReason?: string | null;
    onPress: () => void;
  }) => {
    const Icon = opts.icon;
    const disabled = !!opts.disabled;
    return (
      <Pressable
        onPress={disabled ? undefined : opts.onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={opts.title}
        className={`mb-3 rounded-2xl border p-4 ${disabled ? 'opacity-50' : 'active:opacity-80'}`}
        style={{
          borderColor: disabled ? colors.border : colors.primary,
          backgroundColor: disabled ? 'transparent' : withAlpha(colors.primary, 0.06),
        }}>
        <View className="flex-row items-center gap-2">
          <Icon size={18} color={disabled ? colors.mutedForeground : colors.primary} />
          <Text variant="body-lg" className="font-semibold">
            {opts.title}
          </Text>
        </View>
        <Text variant="caption" tone="muted" className="mt-1.5">
          {opts.caption}
        </Text>
        {disabled && opts.disabledReason ? (
          <Text variant="caption" className="mt-1.5" style={{ color: colors.destructive }}>
            {opts.disabledReason}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="How should this save?">
      {card({
        title: 'Annotate',
        caption: `Keeps the text layer — the copy stays selectable, searchable, and the annotations are editable later.${
          hasNotes ? ' Sticky notes become tappable comment icons.' : ''
        }`,
        icon: FileType2,
        disabled: annotateBlocked !== null,
        disabledReason: annotateBlocked,
        onPress: () => onPick('annotate'),
      })}
      {card({
        title: 'Flatten',
        caption:
          'Bakes everything into a new image-based PDF. Text in the copy is no longer selectable or searchable — run Extract text on it if you need that back. Blurred and redacted areas are permanently removed.',
        icon: Layers,
        onPress: () => onPick('flatten'),
      })}
      <View className="pb-2" />
    </BottomSheet>
  );
};
