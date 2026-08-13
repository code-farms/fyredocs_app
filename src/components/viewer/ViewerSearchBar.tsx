import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronUp, X } from 'lucide-react-native';

import { useDocumentText } from '@/hooks/useLibrary';
import { searchDocument, type DocSearchResult } from '@/lib/docSearch';
import { useColors, withAlpha } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/**
 * In-document search overlay (Phase 12). Counts and page navigation come
 * from the STORED text (`document_text`, \f page separators). On-page
 * highlight GEOMETRY comes separately, from the pdf.js oracle via the viewer
 * (`onSpecChange` reports the live query upward) — and when the oracle can't
 * serve (no rebuild yet, a scan, flag off) the caption falls back to the
 * honest "Matches are page-level". Documents without stored text get an
 * "Extract text" CTA into the detail screen's Text tab.
 */

export interface SearchSpec {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
}

interface ViewerSearchBarProps {
  docId: string;
  /** Rendered page count — OCR page splits can drift; jump targets clamp. */
  pageCount: number;
  onJump: (page: number) => void;
  onClose: () => void;
  /** Live query for the on-page highlights; null when the query empties. */
  onSpecChange?: (spec: SearchSpec | null) => void;
  /** True when the viewer currently has oracle rects to show — drives the
   *  caption between "highlighted on the page" and "page-level". */
  highlightsLive?: boolean;
}

const EMPTY: DocSearchResult = { total: 0, pages: [] };

export const ViewerSearchBar = ({
  docId,
  pageCount,
  onJump,
  onClose,
  onSpecChange,
  highlightsLive = false,
}: ViewerSearchBarProps) => {
  const colors = useColors();
  const router = useRouter();
  const text = useDocumentText(docId);

  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [result, setResult] = useState<DocSearchResult>(EMPTY);
  /** Index into result.pages of the last-jumped match page. */
  const [cursor, setCursor] = useState(-1);
  const inputRef = useRef<TextInput>(null);

  const content = text.data?.content ?? null;

  // Debounced search, off the keystroke (a full-doc scan is milliseconds in
  // Hermes, but never on the typing interaction).
  useEffect(() => {
    const empty = !content || query.trim().length === 0;
    const t = setTimeout(
      () => {
        setResult(empty ? EMPTY : searchDocument(content ?? '', query, { caseSensitive, wholeWord }));
        setCursor(-1);
        // Same debounce gates the oracle work — one keystroke, one rect pass.
        onSpecChange?.(
          query.trim().length === 0 ? null : { query: query.trim(), caseSensitive, wholeWord }
        );
      },
      empty ? 0 : 250
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSpecChange is a setState, stable
  }, [content, query, caseSensitive, wholeWord]);

  const matchPages = useMemo(
    () => result.pages.map((p) => Math.min(pageCount - 1, p.page)).filter((p) => p >= 0),
    [result, pageCount]
  );

  const step = (dir: 1 | -1) => {
    if (matchPages.length === 0) return;
    const next = (cursor + dir + matchPages.length) % matchPages.length;
    setCursor(next);
    onJump(matchPages[next]);
    // Match navigation is otherwise silent to screen readers (the visual
    // feedback is a border flash) — announce where the jump landed.
    AccessibilityInfo.announceForAccessibility(
      `Match page ${next + 1} of ${matchPages.length}, page ${matchPages[next] + 1}`
    );
  };

  const toggleChip = (active: boolean, label: string, a11y: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={a11y}
      className="rounded-md px-2 py-1"
      style={{ backgroundColor: active ? withAlpha(colors.primary, 0.16) : 'transparent' }}>
      <Text
        variant="caption"
        className="font-semibold"
        style={{ color: active ? colors.primary : colors.mutedForeground }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View
      className="border-b px-3 pb-2 pt-1"
      style={{ backgroundColor: withAlpha(colors.background, 0.96), borderColor: colors.border }}>
      {content ? (
        <>
          <View className="flex-row items-center gap-1.5">
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={setQuery}
              placeholder="Search in document"
              placeholderTextColor={colors.mutedForeground}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => step(1)}
              accessibilityLabel="Search in document"
              className="flex-1 rounded-lg px-3 py-1.5 text-sm"
              style={{ color: colors.foreground, backgroundColor: withAlpha(colors.border, 0.4) }}
            />
            {toggleChip(caseSensitive, 'Aa', 'Match case', () => setCaseSensitive((v) => !v))}
            {toggleChip(wholeWord, 'W', 'Whole word', () => setWholeWord((v) => !v))}
            <IconButton icon={ChevronUp} label="Previous match" size="sm" onPress={() => step(-1)} />
            <IconButton icon={ChevronDown} label="Next match" size="sm" onPress={() => step(1)} />
            <IconButton icon={X} label="Close search" size="sm" onPress={onClose} />
          </View>
          <View className="mt-1 flex-row items-center justify-between px-1">
            <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
              {query.trim().length === 0
                ? 'Search this document'
                : matchPages.length === 0
                  ? 'No matches'
                  : `${result.total} match${result.total === 1 ? '' : 'es'} · ${Math.max(1, cursor + 1)} / ${matchPages.length} pages`}
            </Text>
            {query.trim().length > 0 && matchPages.length > 0 ? (
              <Text variant="caption" tone="muted">
                {highlightsLive ? 'Highlighted on the page' : 'Matches are page-level'}
              </Text>
            ) : null}
          </View>
        </>
      ) : (
        <View className="flex-row items-center gap-2 py-1">
          <Text variant="caption" tone="muted" className="flex-1">
            No text yet — extract it once to search this document.
          </Text>
          <Button
            title="Extract text"
            size="sm"
            variant="outline"
            onPress={() =>
              router.push({ pathname: '/library/[id]', params: { id: docId, tab: 'text' } })
            }
          />
          <IconButton icon={X} label="Close search" size="sm" onPress={onClose} />
        </View>
      )}
    </View>
  );
};
