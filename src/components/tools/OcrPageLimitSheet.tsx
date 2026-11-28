import { useState } from 'react';
import { Switch, View } from 'react-native';

import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';
import { rangeLabel, type PageRange } from '@/lib/uploadLimits';

export interface OcrPageLimitState {
  pages: number;
  limit: number;
  parts: PageRange[];
}

interface Props {
  state: OcrPageLimitState | null;
  /** Guests are offered a free account (more pages per run); signed-in users are not. */
  showCreateAccount: boolean;
  onClose: () => void;
  onSplit: (merge: boolean) => void;
  onFirstPages: () => void;
  onCreateAccount: () => void;
}

const joinRanges = (parts: PageRange[]) => {
  const labels = parts.map(rangeLabel);
  return labels.length <= 2
    ? labels.join(' and ')
    : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
};

/**
 * Shown when one scan is longer than the plan's OCR page limit — the mobile
 * counterpart of the web's OcrPageLimitDialog. Instead of a dead end it
 * offers to split the scan into parts that fit (OCR'd one after another,
 * optionally merged back into one PDF) or to OCR just the first pages.
 */
export const OcrPageLimitSheet = ({
  state,
  showCreateAccount,
  onClose,
  onSplit,
  onFirstPages,
  onCreateAccount,
}: Props) => {
  const [merge, setMerge] = useState(true);

  return (
    <BottomSheet visible={state !== null} onClose={onClose} title="Too many pages for one OCR run">
      {state ? (
        <View className="pb-2">
          <Text tone="muted">
            This scan has {state.pages} pages. Your plan does up to {state.limit} pages per OCR run, so it can’t go in
            one run. Choose how you want to continue:
          </Text>

          <View className="mt-4 rounded-xl border border-border p-3">
            <Button
              title={`Split into ${state.parts.length} parts and OCR all`}
              variant="gradient"
              onPress={() => onSplit(merge)}
            />
            <Text variant="caption" tone="muted" className="mt-2">
              Pages {joinRanges(state.parts)} — each part fits your plan. Recommended.
            </Text>
            <View className="mt-3 flex-row items-center justify-between">
              <Text className="flex-1 pr-3">Merge the results back into one PDF</Text>
              <Switch
                value={merge}
                onValueChange={setMerge}
                accessibilityLabel="Merge the results back into one PDF"
              />
            </View>
          </View>

          <View className="mt-3 gap-2">
            <Button title={`OCR only the first ${state.limit} pages`} variant="outline" onPress={onFirstPages} />
            {showCreateAccount ? (
              <Button title="Create a free account for more pages per run" variant="ghost" onPress={onCreateAccount} />
            ) : null}
          </View>

          <Text variant="caption" tone="muted" className="mt-3 text-center">
            Splitting happens on your device — the parts upload one at a time.
          </Text>
        </View>
      ) : null}
    </BottomSheet>
  );
};
