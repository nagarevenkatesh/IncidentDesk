export const THEME_STORAGE_KEY = 'incidentdesk-appearance';
const validThemes = new Set(['light', 'dark', 'system']);

export function isThemePreference(value) {
  return validThemes.has(value);
}

export function readThemePreference(storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    const value = target?.getItem(THEME_STORAGE_KEY);
    return validThemes.has(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(preference, systemDark) {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
}
