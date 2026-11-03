import { Pressable, View } from 'react-native';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  Info,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Volume2,
} from 'lucide-react-native';

import { useColors, withAlpha } from '@/theme/colors';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/**
 * The viewer's header chrome row (Phase 11), extracted from viewer.tsx as a
 * presentational component (Phase 20) so it can be render-tested: every
 * control is an IconButton (labeled by construction), and which controls
 * exist is pure props — the screen owns all state and handlers.
 */

export interface ViewerToolbarProps {
  title: string;
  /** 0-based current page; the page pill renders only when pageCount > 1. */
  currentPage: number;
  pageCount: number;
  onBack: () => void;
  onJumpToPage: () => void;
  /** True for library documents — gates search, bookmark, and details. */
  hasDoc: boolean;
  onToggleSearch: () => void;
  readAloudEnabled: boolean;
  /** True while the read-aloud dock is open — tints the control. */
  ttsActive: boolean;
  onToggleReadAloud: () => void;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  /** Long-press on the bookmark control opens the bookmarks sheet. */
  onOpenBookmarks: () => void;
  canShare: boolean;
  onShare: () => void;
  onOpenDetails: () => void;
  onOpenSettings: () => void;
  /** Opens the AI sheet; the control renders only when provided (AI gated
   *  on capability + the aiReading flag by the screen). */
  onOpenAi?: () => void;
}

export const ViewerToolbar = ({
  title,
  currentPage,
  pageCount,
  onBack,
  onJumpToPage,
  hasDoc,
  onToggleSearch,
  readAloudEnabled,
  ttsActive,
  onToggleReadAloud,
  bookmarked,
  onToggleBookmark,
  onOpenBookmarks,
  canShare,
  onShare,
  onOpenDetails,
  onOpenSettings,
  onOpenAi,
}: ViewerToolbarProps) => {
  const colors = useColors();
  return (
    <View className="flex-row items-center gap-2 px-3 pb-2 pt-14">
      <IconButton icon={ChevronLeft} label="Back" size="sm" onPress={onBack} />
      <Text variant="body-sm" numberOfLines={1} className="flex-1 font-semibold">
        {title}
      </Text>
      {pageCount > 1 ? (
        <Pressable
          onPress={onJumpToPage}
          accessibilityRole="button"
          accessibilityLabel="Jump to page"
          className="rounded-full px-2.5 py-1"
          style={{ backgroundColor: withAlpha(colors.primary, 0.12) }}>
          <Text variant="caption" className="font-semibold" style={{ color: colors.primary }}>
            {currentPage + 1} / {pageCount}
          </Text>
        </Pressable>
      ) : null}
      {hasDoc ? (
        <IconButton icon={Search} label="Search in document" size="sm" onPress={onToggleSearch} />
      ) : null}
      {readAloudEnabled ? (
        <IconButton
          icon={Volume2}
          label="Read aloud"
          size="sm"
          color={ttsActive ? colors.primary : undefined}
          onPress={onToggleReadAloud}
        />
      ) : null}
      {hasDoc ? (
        <IconButton
          icon={bookmarked ? BookmarkCheck : Bookmark}
          label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          size="sm"
          color={bookmarked ? colors.primary : undefined}
          onPress={onToggleBookmark}
          onLongPress={onOpenBookmarks}
        />
      ) : null}
      {hasDoc && onOpenAi ? (
        <IconButton icon={Sparkles} label="Ask AI" size="sm" onPress={onOpenAi} />
      ) : null}
      {canShare ? (
        <IconButton icon={Share2} label="Share or print pages" size="sm" onPress={onShare} />
      ) : null}
      {hasDoc ? (
        <IconButton icon={Info} label="Document details" size="sm" onPress={onOpenDetails} />
      ) : null}
      <IconButton icon={Settings2} label="Viewer settings" size="sm" onPress={onOpenSettings} />
    </View>
  );
};
