/**
 * Shared react-query client.
 *
 * The defaults are tuned for mobile rather than left at library values:
 *   staleTime 30s            — avoids refetching on every screen focus during
 *                              normal back-and-forth navigation
 *   retry 1                  — a phone loses connectivity often, and retrying
 *                              several times just delays showing the error
 *   refetchOnWindowFocus off — the web default is actively wrong here: RN fires
 *                              focus events on app foreground, so leaving it on
 *                              refetches every query each time the user returns
 *                              to the app
 *
 * There is no persistence layer — see the offline note in src/api/client.ts.
 */
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});
