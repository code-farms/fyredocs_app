import { useState } from 'react';
import { Image, View } from 'react-native';

import type { FixedPageSizeId } from '@/lib/pdf/pagePlan';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';

/**
 * Fit/fill + page-size choices for "Insert image as a page" (Phase 14).
 * Shown after the picker returns; defaults are fit + match-the-neighbour.
 */

export interface InsertImageChoice {
  mode: 'fit' | 'fill';
  pageSize: 'match' | FixedPageSizeId;
}

interface InsertImageSheetProps {
  visible: boolean;
  onClose: () => void;
  imageUri: string | null;
  onInsert: (choice: InsertImageChoice) => void;
}

export const InsertImageSheet = ({ visible, onClose, imageUri, onInsert }: InsertImageSheetProps) => {
  const [mode, setMode] = useState<InsertImageChoice['mode']>('fit');
  const [pageSize, setPageSize] = useState<InsertImageChoice['pageSize']>('match');

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Insert image as page">
      {imageUri ? (
        <View className="mb-3 items-center">
          <Image
            source={{ uri: imageUri }}
            style={{ width: '60%', height: 140, borderRadius: 10 }}
            resizeMode="contain"
          />
        </View>
      ) : null}
      <Text variant="caption" tone="muted" className="mb-1.5 font-medium">
        Image placement
      </Text>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { label: 'Fit (whole image)', value: 'fit' },
          { label: 'Fill (crop to page)', value: 'fill' },
        ]}
      />
      <Text variant="caption" tone="muted" className="mb-1.5 mt-4 font-medium">
        Page size
      </Text>
      <Segmented
        value={pageSize}
        onChange={setPageSize}
        options={[
          { label: 'Match page', value: 'match' },
          { label: 'A4', value: 'a4' },
          { label: 'Letter', value: 'letter' },
          { label: 'Legal', value: 'legal' },
        ]}
      />
      <View className="mt-5 pb-2">
        <Button title="Insert page" variant="gradient" onPress={() => onInsert({ mode, pageSize })} />
      </View>
    </BottomSheet>
  );
};
