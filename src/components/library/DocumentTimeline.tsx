import { View } from 'react-native';
import { History } from 'lucide-react-native';

import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Typography';
import { useDocumentActivity } from '@/hooks/useActivity';
import { describeEvent } from '@/lib/activity/labels';
import { getFlags } from '@/lib/flags';
import { formatRelative } from '@/lib/format';
import { useColors } from '@/theme/colors';

const MAX_VISIBLE = 8;

/**
 * Per-document history card for the detail screen. Renders nothing when the
 * activityTracking flag is off or the document has no recorded events yet —
 * an empty history card is noise, not information.
 */
export const DocumentTimeline = ({ docId }: { docId: string }) => {
  const colors = useColors();
  const { data } = useDocumentActivity(getFlags().activityTracking ? docId : null);

  if (!data || data.length === 0) return null;

  const visible = data.slice(0, MAX_VISIBLE);
  return (
    <Card className="mt-4">
      <View className="mb-2 flex-row items-center">
        <History size={16} color={colors.mutedForeground} />
        <Text className="ml-2 font-semibold text-foreground">History</Text>
      </View>
      {visible.map((entry, index) => (
        <View
          key={entry.id}
          className={`flex-row items-center justify-between py-1.5 ${
            index < visible.length - 1 ? 'border-b border-border/50' : ''
          }`}>
          <Text
            variant="body-sm"
            className={entry.status === 'failed' ? 'text-destructive' : 'text-foreground'}>
            {describeEvent(entry)}
          </Text>
          <Text variant="caption" tone="muted">
            {formatRelative(new Date(entry.occurredAt))}
          </Text>
        </View>
      ))}
      {data.length > MAX_VISIBLE ? (
        <Text variant="caption" tone="muted" className="pt-2">
          {data.length - MAX_VISIBLE} earlier events
        </Text>
      ) : null}
    </Card>
  );
};
