/**
 * Opt-in render wrappers for component tests. Most components need NO
 * providers (useColors reads nativewind's useColorScheme directly); only
 * react-query consumers need this wrapper. Keep it minimal — a test that
 * needs more context should say so explicitly at its call site.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react-native';
import type { ReactElement } from 'react';

/** Render inside a fresh QueryClient with retries off (fail fast in tests). */
export function renderWithQueryClient(ui: ReactElement): RenderResult {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
