import { Image, View } from 'react-native';

import type { ScanPage } from '@/context/ScanSessionContext';
import { gridColumns, useBreakpoint } from '@/hooks/useBreakpoint';
import { FILTER_LABELS, isNeutralEnhancement } from '@/lib/scanner/filters';
import { Badge } from '@/components/ui/Badge';
import { DraggableGrid, type CellGeometry } from '@/components/ui/DraggableGrid';
import { Text } from '@/components/ui/Typography';

/**
 * The scanner's page grid — a thin ScanPage skin over the generic
 * DraggableGrid (the drag mechanics moved there in Phase 14 so the PDF page
 * editor shares them). Props are unchanged; scanner/pages.tsx is untouched.
 */

interface PageGridProps {
  pages: ScanPage[];
  onReorder: (from: number, to: number) => void;
  onPressPage: (id: string) => void;
}

const thumb = (page: ScanPage, geo: CellGeometry) => (
  <Image
    source={{ uri: page.enhancedUri ?? page.uri }}
    style={{
      width: '100%',
      height: geo.mediaH,
      transform: [{ rotate: `${page.rotation}deg` }, { scaleX: page.enhancement?.flipH ? -1 : 1 }],
    }}
    resizeMode="cover"
  />
);

export const PageGrid = ({ pages, onReorder, onPressPage }: PageGridProps) => (
  <DraggableGrid
    items={pages}
    onReorder={onReorder}
    onPressItem={onPressPage}
    cols={gridColumns(useBreakpoint(), 'pages')}
    renderCell={(page, index, geo) => (
      <>
        {thumb(page, geo)}
        <View className="flex-row items-center justify-between px-1.5 py-1">
          <Text variant="caption" tone="muted">
            {index + 1}
          </Text>
          {page.uploadStatus === 'failed' ? (
            <Badge variant="destructive" label="!" />
          ) : page.enhancement && !isNeutralEnhancement(page.enhancement) ? (
            <Text variant="caption" tone="muted" numberOfLines={1} className="max-w-16">
              {FILTER_LABELS[page.enhancement.filter]}
            </Text>
          ) : null}
        </View>
      </>
    )}
    renderClone={(page, geo) => thumb(page, geo)}
  />
);
