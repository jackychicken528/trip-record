import messages from './locales/messages.js';

export const LANGUAGE_STORAGE_KEY = 'trip-record-language';
export const DEFAULT_LANGUAGE = 'zh-Hant';
export const LANGUAGES = [
  { value: 'zh-Hant', label: '繁體中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
];

export function normalizeLanguage(value) {
  return LANGUAGES.some(option => option.value === value) ? value : DEFAULT_LANGUAGE;
}

export function readStoredLanguage() {
  try {
    const value = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    return LANGUAGES.some(option => option.value === value) ? value : null;
  } catch {
    return null;
  }
}

let language = readStoredLanguage() || DEFAULT_LANGUAGE;
const listeners = new Set();
export const getLanguage = () => language;
export const getLocale = () => language === 'en' ? 'en-GB' : language === 'ja' ? 'ja-JP' : 'zh-Hant';

export function subscribeLanguage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLanguage(value, { persist = true } = {}) {
  const next = normalizeLanguage(value);
  if (persist) {
    try { globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, next); } catch { /* Private browsing may disable storage. */ }
  }
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  if (language === next) return;
  language = next;
  listeners.forEach(listener => listener());
}

// Source messages double as keys, keeping Traditional Chinese the complete fallback.
// Values are interpolated after lookup so user content never becomes a message key.
/**
 * @param {string} message
 * @param {Record<string, unknown>} [values]
 * @param {string} [targetLanguage]
 * @returns {string}
 */
export function translate(message, values = {}, targetLanguage = language) {
  if (typeof message !== 'string') return message;
  const text = targetLanguage === DEFAULT_LANGUAGE ? message : messages[message]?.[targetLanguage] || message;
  return text.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match);
}

export const t = translate;

// Category names remain stable in storage, imports, filters and route logic.
// Only built-in display labels are translated; renamed and custom types stay verbatim.
const BUILT_IN_TYPES = new Set(['航空', '水上交通', '郵輪', '渡輪', '高速鐵路', '新幹線', 'KTX', '臥鋪高鐵', '鐵路', '特急', '新快速', '急行', '普通', '準急', '特快', '快速', '市域鐵路', '城市軌道', '地鐵', '路面電車', '輕軌', '巴士', '住宿', '觀光', '其他']);
export function categoryLabel(category, isDefault = true) {
  const name = typeof category === 'string' ? category : category?.name;
  const builtIn = typeof category === 'string' ? isDefault : category?.is_default;
  return builtIn && BUILT_IN_TYPES.has(name) ? t(name) : name;
}
