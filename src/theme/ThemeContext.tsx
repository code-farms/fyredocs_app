import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useColorScheme } from 'nativewind';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Theme preference (light | dark | system), persisted and applied through
 * NativeWind's setColorScheme — mirrors the web app's ThemeToggle.
 */

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'fyredocs.themePreference';

interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  /** The actually-active scheme ('light' | 'dark'). */
  active: 'light' | 'dark';
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const { colorScheme, setColorScheme } = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  // The persisted theme must be applied exactly once. The guard ref (not an
  // empty dep array) is what enforces that: setColorScheme can then live in
  // the deps honestly, and a re-run from a changed setter identity no-ops
  // instead of re-reading storage and clobbering a just-made selection.
  const loadedRef = useRef(false);
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (loadedRef.current) return;
        loadedRef.current = true;
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
          setPreferenceState(stored);
          setColorScheme(stored);
        }
      })
      .catch(() => {});
  }, [setColorScheme]);

  const setPreference = useCallback(
    (p: ThemePreference) => {
      // A user choice outranks whatever the storage read might still deliver.
      loadedRef.current = true;
      setPreferenceState(p);
      setColorScheme(p);
      AsyncStorage.setItem(STORAGE_KEY, p).catch(() => {});
    },
    [setColorScheme]
  );

  const value = useMemo(
    () => ({ preference, setPreference, active: colorScheme === 'dark' ? 'dark' : ('light' as 'light' | 'dark') }),
    [preference, setPreference, colorScheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useThemePreference = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemePreference must be used within a ThemeProvider');
  return ctx;
};
