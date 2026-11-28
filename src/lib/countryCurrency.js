// Local currency for an ISO 3166-1 alpha-2 country code. Node-compatible.
const EURO = ['AD', 'AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV',
  'MC', 'ME', 'MT', 'NL', 'PT', 'SI', 'SK', 'SM', 'VA', 'XK', 'BG'];

const CURRENCIES = {
  ...Object.fromEntries(EURO.map(code => [code, 'EUR'])),
  GB: 'GBP', IM: 'GBP', JE: 'GBP', GG: 'GBP', CH: 'CHF', LI: 'CHF', NO: 'NOK', SE: 'SEK', DK: 'DKK',
  IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', RS: 'RSD', BA: 'BAM', MK: 'MKD', AL: 'ALL',
  MD: 'MDL', UA: 'UAH', BY: 'BYN', RU: 'RUB', TR: 'TRY', GE: 'GEL', AM: 'AMD', AZ: 'AZN',
  JP: 'JPY', TW: 'TWD', HK: 'HKD', MO: 'MOP', CN: 'CNY', KR: 'KRW', SG: 'SGD', MY: 'MYR', TH: 'THB',
  VN: 'VND', ID: 'IDR', PH: 'PHP', IN: 'INR', AU: 'AUD', NZ: 'NZD', US: 'USD', CA: 'CAD', MX: 'MXN',
  BR: 'BRL', AR: 'ARS', CL: 'CLP', ZA: 'ZAR', AE: 'AED', IL: 'ILS', EG: 'EGP', MA: 'MAD',
};

export function currencyForCountry(countryCode) {
  return CURRENCIES[String(countryCode || '').trim().toUpperCase()] || '';
}
