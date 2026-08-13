import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { FileText, MoreVertical, Pin, Star } from 'lucide-react-native';

import { useColors, withAlpha } from '@/theme/colors';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/**
 * One document row, shared by the device library, cloud library, and trash.
 * Deliberately primitive-props (not doc-typed) so all three sources render
 * through the same component.
 */

interface DocumentRowProps {
  name: string;
  /** Preformatted meta line, e.g. "1.2 MB · 2h ago". */
  meta: string;
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  /** Extra badge slot (cloud rows pass a StatusBadge). */
  statusBadge?: ReactNode;
  onPress: () => void;
  /** Renders the star toggle when provided (device rows). */
  onToggleFavorite?: () => void;
  /** Renders the overflow menu button when provided. */
  onOverflow?: () => void;
  /** Trailing slot override (trash rows show the deleted-at caption). */
  right?: ReactNode;
  /** Stable e2e selector, e.g. `library-item-0` (Maestro flows). */
  testID?: string;
}

export const DocumentRow = ({
  name,
  meta,
  pinned = false,
  favorite = false,
  archived = false,
  statusBadge,
  onPress,
  onToggleFavorite,
  onOverflow,
  right,
  testID,
}: DocumentRowProps) => {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      testID={testID}
      className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3 active:opacity-70">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <FileText size={18} color={colors.primary} />
      </View>
      <View className="ml-3 flex-1">
        <View className="flex-row items-center gap-1.5">
          {pinned ? <Pin size={12} color={colors.primary} fill={withAlpha(colors.primary, 0.3)} /> : null}
          <Text numberOfLines={2} className="flex-1 font-medium">
            {name}
          </Text>
        </View>
        <View className="mt-0.5 flex-row flex-wrap items-center gap-1.5">
          <Text variant="caption" tone="muted">
            {meta}
          </Text>
          {archived ? <Badge variant="muted" label="Archived" /> : null}
          {statusBadge}
        </View>
      </View>
      {right ?? (
        <View className="flex-row items-center">
          {onToggleFavorite ? (
            <IconButton
              icon={Star}
              label={favorite ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
              size="sm"
              color={favorite ? colors.warning : colors.mutedForeground}
              accessibilityState={{ checked: favorite }}
              onPress={onToggleFavorite}
            />
          ) : null}
          {onOverflow ? (
            <IconButton icon={MoreVertical} label={`More actions for ${name}`} size="sm" onPress={onOverflow} />
          ) : null}
        </View>
      )}
    </Pressable>
  );
};
