import { Pressable, View } from 'react-native';
import { ChevronRight, EyeOff, Folder, FolderLock, MoreVertical } from 'lucide-react-native';

import { useColors } from '@/theme/colors';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/** One folder row in the device library — tap drills in, overflow manages it.
 *  locked shows the lock glyph (open prompts for the app credential);
 *  hidden rows only render at all while "show hidden" is on. */
export const FolderRow = ({
  name,
  locked = false,
  hidden = false,
  onPress,
  onOverflow,
}: {
  name: string;
  locked?: boolean;
  hidden?: boolean;
  onPress: () => void;
  onOverflow?: () => void;
}) => {
  const colors = useColors();
  const Icon = locked ? FolderLock : hidden ? EyeOff : Folder;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open folder ${name}${locked ? ' (locked)' : ''}`}
      className="mb-2 flex-row items-center rounded-xl border border-border bg-card p-3 active:opacity-70">
      <View className="h-10 w-10 items-center justify-center rounded-lg bg-accent">
        <Icon size={18} color={colors.accentForeground} />
      </View>
      <Text numberOfLines={1} className="ml-3 flex-1 font-medium">
        {name}
      </Text>
      {onOverflow ? (
        <IconButton icon={MoreVertical} label={`More actions for folder ${name}`} size="sm" onPress={onOverflow} />
      ) : null}
      <ChevronRight size={18} color={colors.mutedForeground} />
    </Pressable>
  );
};
