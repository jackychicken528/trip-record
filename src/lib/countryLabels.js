import { normalizeCountryCode } from './countryCodes.js';

const countryNames = new Intl.DisplayNames(['zh-Hant'], { type: 'region', fallback: 'none' });
const shortNames = { HK: '香港', MO: '澳門' };

export function getCountryName(value, fallbackName = '') {
  const code = normalizeCountryCode(value);
  if (!code) return fallbackName || '未知國家或地區';
  return shortNames[code] || countryNames.of(code) || fallbackName || code;
}

export function formatCountryLabel(value, fallbackName = '') {
  const code = normalizeCountryCode(value);
  if (!code) return fallbackName || '未知國家或地區';

  const name = shortNames[code] || countryNames.of(code);
  if (!name || code === 'ZZ') return fallbackName || code;

  const flag = String.fromCodePoint(...[...code].map(letter => 0x1F1E6 + letter.charCodeAt(0) - 65));
  return `${flag} ${name}`;
}
