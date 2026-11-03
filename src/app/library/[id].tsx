import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { DocumentDetail } from '@/components/library/DocumentDetail';

/**
 * LOCAL document detail route — a thin wrapper since Phase 18: the body
 * lives in components/library/DocumentDetail so the files tab's expanded
 * two-pane layout can render the same detail without navigating. Never
 * auth-gated: the bytes live on this device. Deliberately a separate route
 * from /document/[id] (the cloud detail).
 *
 * `?tab=text` (the viewer's Extract-text CTA) lands on the Text tab
 * directly; anything else keeps the preview default, so old links are
 * unaffected.
 */
export default function LibraryDocumentScreen() {
  const router = useRouter();
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <DocumentDetail
        id={id ?? ''}
        initialTab={tab === 'text' || tab === 'ai' ? tab : 'preview'}
        onTrashed={() => router.back()}
      />
    </>
  );
}
