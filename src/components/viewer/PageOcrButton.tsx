import { View } from 'react-native';
import { ScanText } from 'lucide-react-native';

import { useLocalDocument } from '@/hooks/useLibrary';
import { usePageOcr } from '@/hooks/usePageOcr';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';

/**
 * "Recognise text on this page" (Phase 5): one page's text, from the viewer,
 * via usePageOcr (text layer first, a one-page OCR job only for scans).
 * Renders nothing for non-PDFs — images and other files extract whole from
 * the Text tab.
 */
export const PageOcrButton = ({
  docId,
  pageIndex,
  pageCount,
  label,
  onDone,
}: {
  docId: string;
  /** 0-based page in view. */
  pageIndex: number;
  pageCount: number;
  label?: string;
  onDone?: () => void;
}) => {
  const colors = useColors();
  const doc = useLocalDocument(docId);
  const ocr = usePageOcr();
  if (doc.data?.fileType !== 'pdf') return null;

  const run = async () => {
    if (!doc.data) return;
    try {
      const outcome = await ocr.run(doc.data, pageIndex, pageCount);
      const n = pageIndex + 1;
      if (outcome === 'unsupported') toast.info('This PDF can’t be read page by page — use Extract text in the Text tab.');
      else if (outcome === 'empty') toast.info(`No text found on page ${n}. If it's handwritten, try Transcribe with AI in the Text tab.`);
      else {
        toast.success(`Page ${n} text ready — search and read aloud include it.`);
        onDone?.();
      }
    } catch (e) {
      if ((e as Error).message !== 'cancelled') toast.error(`Couldn’t recognise page ${pageIndex + 1} — check your connection.`);
    }
  };

  return (
    <View className="flex-row items-center gap-2">
      <View className="flex-1">
        <Button
          title={ocr.running ? `Reading page ${pageIndex + 1}…` : (label ?? `Recognise text on page ${pageIndex + 1}`)}
          variant="outline"
          size="sm"
          loading={ocr.running}
          icon={<ScanText size={14} color={colors.primary} />}
          onPress={() => void run()}
        />
      </View>
      {ocr.running ? <Button title="Cancel" variant="ghost" size="sm" onPress={ocr.cancel} /> : null}
    </View>
  );
};
