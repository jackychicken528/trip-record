export const THEME_PREFERENCES = ['system', 'light', 'dark'];
export const THEME_STORAGE_KEY = 'theme';
export const THEME_CHANGE_EVENT = 'trip-record-theme-change';

export function normalizeThemePreference(value, fallback = 'system') {
  return THEME_PREFERENCES.includes(value) ? value : fallback;
}

export function resolveThemePreference(preference, systemDark = false) {
  const normalized = normalizeThemePreference(preference);
  if (normalized === 'system') return systemDark ? 'dark' : 'light';
  return normalized;
}

export function getMapStyleForTheme(resolvedTheme) {
  return resolvedTheme === 'dark' ? 'dark' : 'plain';
}

function systemPrefersDark() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function getTheme() {
  if (typeof window === 'undefined') return 'system';
  return normalizeThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
}

export function applyResolvedTheme(resolvedTheme) {
  if (typeof document === 'undefined') return;
  const theme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('theme-light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

export function applyThemePreference(preference) {
  const normalized = normalizeThemePreference(preference);
  applyResolvedTheme(resolveThemePreference(normalized, systemPrefersDark()));
  return normalized;
}

export function setTheme(preference) {
  const normalized = normalizeThemePreference(preference);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
  }
  applyThemePreference(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function toggleTheme() {
  const current = resolveThemePreference(getTheme(), systemPrefersDark());
  return setTheme(current === 'dark' ? 'light' : 'dark');
}
