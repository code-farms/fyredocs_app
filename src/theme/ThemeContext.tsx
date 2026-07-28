import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
          setPreferenceState(stored);
          setColorScheme(stored);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally
    // runs once on mount to load the persisted theme. Including the setter in
    // the deps would re-read storage on every change and clobber the user's
    // just-made selection with the stored value.
  }, []);

  const setPreference = (p: ThemePreference) => {
    setPreferenceState(p);
    setColorScheme(p);
    AsyncStorage.setItem(STORAGE_KEY, p).catch(() => {});
  };

  const value = useMemo(
    () => ({ preference, setPreference, active: colorScheme === 'dark' ? 'dark' : ('light' as 'light' | 'dark') }),
    [preference, colorScheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useThemePreference = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemePreference must be used within a ThemeProvider');
  return ctx;
};
