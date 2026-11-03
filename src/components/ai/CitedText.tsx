import { parseCitations } from '@/lib/ai/parse';
import { useColors } from '@/theme/colors';
import { Text, type TextVariant } from '@/components/ui/Typography';

/**
 * Model text with `[p.N]` citations rendered as tappable page links
 * (Phase 23). Citations beyond `pageCount` stay plain text — a hallucinated
 * page never becomes a link that jumps nowhere.
 */
export const CitedText = ({
  text,
  pageCount,
  onCite,
  variant = 'body',
}: {
  text: string;
  pageCount?: number;
  /** 0-based page index. Omit to render citations as plain labels. */
  onCite?: (pageIndex: number) => void;
  variant?: TextVariant;
}) => {
  const colors = useColors();
  const { segments } = parseCitations(text, pageCount);
  return (
    <Text variant={variant} selectable>
      {segments.map((seg, i) =>
        seg.type === 'text' ? (
          seg.text
        ) : (
          <Text
            key={i}
            variant={variant}
            className="font-semibold"
            style={{ color: colors.primary }}
            onPress={onCite ? () => onCite(seg.pageIndex) : undefined}
            accessibilityRole={onCite ? 'link' : undefined}
            accessibilityLabel={`Go to page ${seg.pageIndex + 1}`}>
            {` ${seg.label} `}
          </Text>
        ),
      )}
    </Text>
  );
};
