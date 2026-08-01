import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  THEME_CHANGE_EVENT,
  applyResolvedTheme,
  getTheme,
  normalizeThemePreference,
  resolveThemePreference,
  setTheme,
} from './theme';

const ThemeContext = createContext(null);

function getSystemDark() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(getTheme);
  const [systemDark, setSystemDark] = useState(getSystemDark);
  const resolvedTheme = resolveThemePreference(preference, systemDark);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const handleChange = event => setSystemDark(event.matches);
    media.addEventListener?.('change', handleChange);
    return () => media.removeEventListener?.('change', handleChange);
  }, []);

  useEffect(() => {
    applyResolvedTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    const handleThemeChange = event => {
      setPreferenceState(normalizeThemePreference(event.detail));
    };
    const handleStorage = event => {
      if (event.key === 'theme') setPreferenceState(normalizeThemePreference(event.newValue));
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setPreference = useCallback(value => {
    const normalized = setTheme(value);
    setPreferenceState(normalized);
  }, []);

  const value = useMemo(() => ({
    preference,
    resolvedTheme,
    isDark: resolvedTheme === 'dark',
    setPreference,
  }), [preference, resolvedTheme, setPreference]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
