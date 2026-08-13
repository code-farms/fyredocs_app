/**
 * Pins the shared jest environment for render tests: native-seam mocks that
 * must hoist before module load (several capability consts like
 * `pdfRasterAvailable` are computed at import time).
 *
 * Deliberately NOT mocked here: @/lib/library/db, @/lib/library/files,
 * @/lib/pdf/raster — those seams are mocked inline per test file so a test
 * that reaches them unmocked fails loudly instead of silently passing.
 */
import 'react-native-gesture-handler/jestSetup';
import '@shopify/react-native-skia/jestSetup';

require('react-native-reanimated').setUpTests();

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
