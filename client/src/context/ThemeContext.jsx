import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isThemePreference, readThemePreference, resolveTheme, THEME_STORAGE_KEY } from '../services/themePreference.js';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(readThemePreference);
  const [systemDark, setSystemDark] = useState(() => {
    try { return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false; }
    catch { return false; }
  });
  const resolvedTheme = resolveTheme(preference, systemDark);

  useEffect(() => {
    let media;
    try { media = globalThis.matchMedia?.('(prefers-color-scheme: dark)'); } catch { media = undefined; }
    if (!media) return undefined;
    const update = (event) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  const setPreference = useCallback((value) => {
    if (!isThemePreference(value)) return;
    setPreferenceState(value);
    try { globalThis.localStorage?.setItem(THEME_STORAGE_KEY, value); } catch { /* Appearance remains active for this page session. */ }
  }, []);
  const value = useMemo(() => ({ preference, resolvedTheme, setPreference }), [preference, resolvedTheme, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
