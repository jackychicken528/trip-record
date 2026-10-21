import { getLocale, getLanguage, t } from './i18n.js';
import { normalizeCountryCode } from './countryCodes.js';

const nameFormatters = new Map();
function countryNames() {
  const locale = getLocale();
  if (!nameFormatters.has(locale)) nameFormatters.set(locale, new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }));
  return nameFormatters.get(locale);
}
function countryName(code) {
  return (getLanguage() === 'zh-Hant' && shortNames[code]) || countryNames().of(code);
}
const shortNames = { HK: '香港', MO: '澳門' };

export function getCountryName(value, fallbackName = '') {
  const code = normalizeCountryCode(value);
  if (!code) return fallbackName || t('未知國家或地區');
  return countryName(code) || fallbackName || code;
}

export function formatCountryLabel(value, fallbackName = '') {
  const code = normalizeCountryCode(value);
  if (!code) return fallbackName || t('未知國家或地區');

  const name = countryName(code);
  if (!name || code === 'ZZ') return fallbackName || code;

  const flag = String.fromCodePoint(...[...code].map(letter => 0x1F1E6 + letter.charCodeAt(0) - 65));
  return `${flag} ${name}`;
}
