import { useEffect, useSyncExternalStore } from 'react';
import db from '@/api/localDb';
import { useAuth } from './AuthContext';
import { DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, getLanguage, getLocale, readStoredLanguage, setLanguage, subscribeLanguage, t } from './i18n.js';

export function useLanguage() {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage, () => DEFAULT_LANGUAGE);
  return { language, locale: getLocale(), setLanguage, t };
}

export function LanguageProvider({ children }) {
  const { user } = useAuth();
  const { language } = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const handleStorage = event => {
      if (event.key === LANGUAGE_STORAGE_KEY) setLanguage(event.newValue, { persist: false });
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!user || readStoredLanguage()) return undefined;
    let cancelled = false;
    db.entities.TripSettings.list('-created_date', 1).then(records => {
      if (!cancelled && !readStoredLanguage() && records[0]?.language) setLanguage(records[0].language);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id]);

  return children;
}
