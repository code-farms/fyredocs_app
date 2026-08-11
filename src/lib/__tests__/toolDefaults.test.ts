/**
 * Pins the prefs → tool-defaults merge: preferences pre-select options for
 * exactly the tools that have matching settings, and never leak keys into
 * unrelated tools.
 */

import { getToolById } from '@/config/tools';
import { DEFAULT_PREFERENCES, type Preferences } from '../preferences';
import { resolveDefaultOptions } from '../toolDefaults';

// jest hoists mock calls above imports; the require inside the factory is
// the official AsyncStorage mock recipe.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const prefs: Preferences = {
  ...DEFAULT_PREFERENCES,
  exportFormat: 'tiff',
  exportDpi: '300',
  compressionQuality: 'extreme',
  ocrLanguage: 'deu',
};

describe('resolveDefaultOptions', () => {
  it('pdf-to-image takes format + dpi from preferences', () => {
    expect(resolveDefaultOptions(getToolById('pdf-to-image')!, prefs)).toEqual({
      format: 'tiff',
      dpi: '300',
    });
  });

  it('compress takes quality from preferences', () => {
    expect(resolveDefaultOptions(getToolById('compress')!, prefs)).toEqual({ quality: 'extreme' });
  });

  it('ocr takes language from preferences', () => {
    expect(resolveDefaultOptions(getToolById('ocr')!, prefs)).toEqual({ language: 'deu' });
  });

  it('unrelated tools keep their registry defaults untouched', () => {
    expect(resolveDefaultOptions(getToolById('sign-pdf')!, prefs)).toEqual({
      position: 'br',
      page: 0,
    });
    expect(resolveDefaultOptions(getToolById('merge')!, prefs)).toEqual({});
  });

  it('password-protect resolves its Phase 16 permission defaults', () => {
    expect(resolveDefaultOptions(getToolById('password-protect')!, prefs)).toEqual({
      permissions: {
        allowPrint: true,
        allowCopy: false,
        allowModify: false,
        allowAnnotate: false,
        allowAssemble: false,
      },
    });
  });

  it('image-to-pdf resolves its Phase 14 registry defaults (on-device only)', () => {
    expect(resolveDefaultOptions(getToolById('image-to-pdf')!, prefs)).toEqual({
      pageSize: 'auto',
      margin: 'none',
      orientation: 'auto',
      quality: 'high',
    });
  });
});
