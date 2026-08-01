import { Stack } from 'expo-router';

import { AnnotateSessionProvider } from '@/context/AnnotateSessionContext';

/**
 * Annotate flow (Phase 7). The provider wraps THIS nested stack rather than
 * the root layout on purpose (the ScanSession precedent): page images and
 * in-progress annotations are ephemeral per-document state, torn down
 * automatically when the user leaves the flow.
 */
export default function AnnotateLayout() {
  return (
    <AnnotateSessionProvider>
      <Stack>
        <Stack.Screen name="index" options={{ title: 'Annotate' }} />
        <Stack.Screen name="page" options={{ title: 'Edit page' }} />
      </Stack>
    </AnnotateSessionProvider>
  );
}
