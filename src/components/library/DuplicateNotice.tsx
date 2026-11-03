import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Copy, X } from 'lucide-react-native';

import { useDuplicates } from '@/hooks/useDuplicates';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';

/**
 * "You already have this" on the document detail (Phase 23 §3, no AI).
 * Exact = same bytes (MD5); near = different bytes but near-identical text
 * (SimHash) — the usual re-scan. It only informs: nothing is merged or
 * deleted, and dismissing hides it for this visit. Shown right where the
 * scanner and import land after saving.
 */
export const DuplicateNotice = ({ docId }: { docId: string }) => {
  const router = useRouter();
  const colors = useColors();
  const dupes = useDuplicates(docId);
  const [dismissed, setDismissed] = useState(false);

  const exact = dupes.data?.exact ?? [];
  const near = dupes.data?.near ?? [];
  const match = exact[0] ?? near[0];
  if (dismissed || !match) return null;

  const others = exact.length + near.length - 1;
  const lead = exact.length > 0 ? 'Same file as' : 'Looks like a re-scan of';

  return (
    <View
      className="mb-3 flex-row items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5"
      accessibilityLiveRegion="polite">
      <Copy size={16} color={colors.mutedForeground} />
      <View className="flex-1">
        <Text variant="body-sm">
          {lead} <Text variant="body-sm" className="font-semibold">“{match.name}”</Text>
          {others > 0 ? ` and ${others} more` : ''}
        </Text>
      </View>
      <Button
        title="Open"
        size="sm"
        variant="ghost"
        onPress={() => router.push({ pathname: '/library/[id]', params: { id: match.id } })}
      />
      <IconButton icon={X} label="Dismiss duplicate notice" size="sm" onPress={() => setDismissed(true)} />
    </View>
  );
};
