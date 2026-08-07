/**
 * Nested stack for the scanner flow. Small but load-bearing.
 *
 * ScanSessionProvider wraps the Stack rather than sitting in the root layout, and
 * that placement IS the design: captured pages, their crop quads, and their
 * rotations live in that context, so mounting it here scopes the session to the
 * scanner. State survives every index -> review -> crop navigation because those
 * screens are children of one provider, and it is torn down automatically when the
 * user leaves the scanner — no manual reset, and no stale pages waiting on the next
 * visit.
 *
 * Hoisting this provider to the root layout would leak a previous scan into the
 * next one. Pushing it down into the individual screens would lose the pages on
 * every navigation.
 */
import { Stack } from 'expo-router';

import { ScanSessionProvider } from '@/context/ScanSessionContext';
import { usePortraitLock } from '@/lib/orientation';

export default function ScannerLayout() {
  // The live-quad overlay and framing guides assume the portrait 4:3 camera
  // grid — the whole scanner flow (incl. crop) locks portrait while mounted.
  // No-op pre-rebuild, where app.json's old portrait lock still governs.
  usePortraitLock();
  return (
    <ScanSessionProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="review" options={{ headerShown: true, title: 'Review scan' }} />
        <Stack.Screen name="crop" options={{ headerShown: true, title: 'Adjust crop' }} />
        <Stack.Screen name="enhance" options={{ headerShown: true, title: 'Enhance' }} />
        <Stack.Screen name="pages" options={{ headerShown: true, title: 'Edit pages' }} />
      </Stack>
    </ScanSessionProvider>
  );
}
