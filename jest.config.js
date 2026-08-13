/**
 * Pins jest wiring: jest-expo preset + render-test setup (Phase 20).
 *
 * transformIgnorePatterns replaces the preset's array, so the first entry is
 * jest-expo 57's shipped pattern extended with the packages render tests pull
 * in that the preset misses (nativewind, Skia, lucide). Everything starting
 * with `react-native` (reanimated, gesture-handler, svg, webview, worklets,
 * css-interop) is already covered by the preset's `react-native` prefix.
 */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.ts'],
  // Reanimated 4's worklets runtime has no native module under jest; this
  // resolver (shipped by react-native-worklets) swaps in its JS variants.
  resolver: '<rootDir>/node_modules/react-native-worklets/jest/resolver.js',
  modulePathIgnorePatterns: ['<rootDir>/src/lib/pdf/oracle/pdfjsSource.gen.ts'],
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|nativewind|@shopify/react-native-skia|lucide-react-native))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],

  // Coverage (Phase 20): thresholds gate `npm run test:coverage` (run it
  // before finishing a phase). src/app/** is excluded deliberately — route
  // files are Maestro's territory (see E2E.md), and instrumenting them would
  // turn the number into noise nobody owns.
  //
  // Ratchet policy: the floor is the measured number at adoption
  // (2026-08-14: st 37.23 / br 36.18 / fn 25.95 / ln 37.16), rounded down.
  // Raise the floor in the same change that durably raises coverage; never
  // lower it silently — a lowered floor gets a TODO.md note saying why.
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.gen.ts',
    '!src/**/__tests__/**',
    '!src/test/**',
    '!src/app/**',
  ],
  coverageThreshold: {
    global: { statements: 36, branches: 35, functions: 25, lines: 36 },
  },
};
